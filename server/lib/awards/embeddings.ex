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
    phrase = phrase |> String.trim() |> String.slice(0, 2000)

    cond do
      phrase == "" -> {:error, :invalid, "Search for something."}
      not enabled?() -> {:error, :unavailable, "Semantic search isn't set up yet."}
      hit = cached(phrase) -> {:ok, hit}
      true -> phrase |> fetch() |> remember(phrase)
    end
  end

  defp cached(phrase) do
    case :ets.whereis(@cache) != :undefined && :ets.lookup(@cache, phrase) do
      [{_, vector}] -> vector
      _ -> nil
    end
  end

  defp remember({:ok, vector} = ok, phrase) do
    if :ets.whereis(@cache) != :undefined do
      if :ets.info(@cache, :size) >= @cache_size, do: :ets.delete_all_objects(@cache)
      :ets.insert(@cache, {phrase, vector})
    end

    ok
  end

  defp remember(error, _phrase), do: error

  defp fetch(phrase) do
    req =
      Req.new(
        [
          url: @url,
          headers: [authorization: "Bearer #{config(:api_key)}"],
          retry: :transient,
          max_retries: 1,
          receive_timeout: 15_000
        ] ++ (config(:http_options) || [])
      )

    body = %{
      model: @model,
      input: @instruction <> phrase,
      dimensions: @dimensions,
      provider: %{data_collection: "deny"}
    }

    case Req.post(req, json: body) do
      {:ok, %{status: 200, body: %{"data" => [%{"embedding" => v} | _]}}}
      when length(v) == @dimensions ->
        {:ok, v}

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
