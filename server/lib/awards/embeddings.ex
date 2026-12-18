defmodule Awards.Embeddings do
  @moduledoc """
  Turns search phrases into vectors with the model the message archive was embedded with
  (qwen3-embedding-8b at 1024 dimensions, through OpenRouter). Queries carry the instruction the
  archive expects; recent ones are cached.
  """

  @url "https://openrouter.ai/api/v1/embeddings"
  @model "qwen/qwen3-embedding-8b"
  @dimensions 1024
  @instruction "Instruct: Given a search query, retrieve Discord chat messages or conversations that match it\nQuery: "
  @cache __MODULE__
  @cache_size 2000

  def config(key), do: Application.get_env(:awards, :embeddings, [])[key]
  def enabled?, do: config(:api_key) not in [nil, ""]
  def dimensions, do: @dimensions

  @doc "Creates the query cache. Called once at startup."
  def init do
    if :ets.whereis(@cache) == :undefined,
      do: :ets.new(@cache, [:named_table, :public, :set, read_concurrency: true])

    :ok
  end

  @doc "The vector for a search phrase, as a list of 1024 floats."
  def query(phrase) when is_binary(phrase) do
    with {:ok, [vector]} <- many([phrase], :query), do: {:ok, vector}
  end

  @doc """
  Vectors for several texts in one call, in order. `:query` texts get the search instruction;
  `:document` texts are embedded as-is, like the archive's messages, so a made-up example message
  lands near real ones.
  """
  def many(texts, kind) when is_list(texts) and kind in [:query, :document] do
    inputs =
      texts
      |> Enum.map(&(&1 |> to_string() |> String.trim() |> String.slice(0, 2000)))
      |> Enum.map(&if(kind == :query, do: @instruction <> &1, else: &1))

    cond do
      inputs == [] or Enum.any?(texts, &(String.trim(to_string(&1)) == "")) ->
        {:error, :invalid, "Search for something."}

      not enabled?() ->
        {:error, :unavailable, "Semantic search isn't set up yet."}

      true ->
        missing = inputs |> Enum.reject(&cached/1) |> Enum.uniq()

        with {:ok, fetched} <- fill(missing) do
          {:ok, Enum.map(inputs, &(fetched[&1] || cached(&1)))}
        end
    end
  end

  defp fill([]), do: {:ok, %{}}

  defp fill(inputs) do
    with {:ok, vectors} <- fetch(inputs) do
      Enum.zip(inputs, vectors) |> Enum.each(fn {i, v} -> remember(i, v) end)
      {:ok, Map.new(Enum.zip(inputs, vectors))}
    end
  end

  defp cached(input) do
    case :ets.whereis(@cache) != :undefined && :ets.lookup(@cache, input) do
      [{_, vector}] -> vector
      _ -> nil
    end
  end

  defp remember(input, vector) do
    if :ets.whereis(@cache) != :undefined do
      if :ets.info(@cache, :size) >= @cache_size, do: :ets.delete_all_objects(@cache)
      :ets.insert(@cache, {input, vector})
    end
  end

  defp fetch(inputs) do
    req =
      Req.new(
        [
          url: @url,
          headers: [authorization: "Bearer #{config(:api_key)}"],
          retry: :transient,
          max_retries: 1,
          receive_timeout: 30_000
        ] ++ (config(:http_options) || [])
      )

    body = %{
      model: @model,
      input: inputs,
      dimensions: @dimensions,
      provider: %{data_collection: "deny", sort: "latency"}
    }

    case Req.post(req, json: body) do
      {:ok, %{status: 200, body: %{"data" => data}}} when length(data) == length(inputs) ->
        vectors = data |> Enum.sort_by(&(&1["index"] || 0)) |> Enum.map(& &1["embedding"])

        if Enum.all?(vectors, &(is_list(&1) and length(&1) == @dimensions)),
          do: {:ok, vectors},
          else: {:error, :unavailable, "Couldn't understand the search."}

      {:ok, %{status: 429}} ->
        {:error, :rate_limited, "Search is busy right now."}

      {:ok, %{status: status}} ->
        {:error, :unavailable, "Couldn't understand the search (#{status})."}

      {:error, reason} ->
        {:error, :unavailable, "Couldn't understand the search: #{inspect(reason)}"}
    end
  end

  @doc "A vector as pgvector's text form."
  def literal(vector), do: "[" <> Enum.map_join(vector, ",", &Float.to_string(&1 * 1.0)) <> "]"
end
