defmodule Awards.Rerank do
  @moduledoc "Reorders message search results by meaning with Cohere's rerank model, through OpenRouter."

  @url "https://openrouter.ai/api/v1/rerank"
  @default_model "cohere/rerank-5-pro"
  @max_docs 50
  @max_chars 2000

  def config(key), do: Application.get_env(:awards, :rerank, [])[key]
  def enabled?, do: config(:api_key) not in [nil, ""]

  @doc """
  Orders `messages` (search result snapshots) by how well they answer `query`. Returns every id
  with its relevance score, best first.
  """
  def messages(query, messages) when is_binary(query) and is_list(messages) do
    query = query |> String.trim() |> String.slice(0, 1024)

    docs =
      messages
      |> Enum.filter(&(is_map(&1) and is_binary(&1["id"])))
      |> Enum.uniq_by(& &1["id"])
      |> Enum.take(@max_docs)
      |> Enum.map(&{&1["id"], document(&1)})

    cond do
      query == "" or docs == [] -> {:ok, Enum.map(docs, fn {id, _} -> %{id: id, score: nil} end)}
      not enabled?() -> {:error, :unavailable, "Reranking isn't set up yet."}
      true -> call(query, docs)
    end
  end

  def messages(_query, _messages), do: {:error, :invalid, "Send a query and messages."}

  defp call(query, docs) do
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
      model: config(:model) || @default_model,
      query: query,
      documents: Enum.map(docs, &elem(&1, 1)),
      top_n: length(docs),
      provider: %{data_collection: "deny", sort: "latency"}
    }

    ids = docs |> Enum.map(&elem(&1, 0)) |> List.to_tuple()

    case Req.post(req, json: body) do
      {:ok, %{status: 200, body: %{"results" => results}}} when is_list(results) ->
        {:ok,
         results
         |> Enum.filter(&(is_integer(&1["index"]) and &1["index"] < tuple_size(ids)))
         |> Enum.map(&%{id: elem(ids, &1["index"]), score: &1["relevance_score"]})}

      {:ok, %{status: 429}} ->
        {:error, :rate_limited, "Reranking is busy right now."}

      {:ok, %{status: status}} ->
        {:error, :unavailable, "Reranking failed (#{status})."}

      {:error, reason} ->
        {:error, :unavailable, "Reranking failed: #{inspect(reason)}"}
    end
  end

  @doc "A message as the text the reranker ranks: who, where, what it says and what it carries."
  def document(m) do
    author = get_in(m, ["author", "display_name"]) || get_in(m, ["author", "username"])
    where = m["parent_name"] || m["channel_name"]

    [
      author && "From: #{author}",
      where && "In: ##{where}",
      reply(m["reply"]),
      context(m["context"]) || text(m["content"]),
      for(f <- list(m["forwarded"]), do: text(f["content"])),
      for(a <- list(m["attachments"]), do: "Attachment: #{a["filename"]}"),
      for(e <- list(m["embeds"]), do: embed(e)),
      for(s <- list(m["stickers"]), do: "Sticker: #{s["name"]}"),
      poll(m["poll"])
    ]
    |> List.flatten()
    |> Enum.reject(&(&1 in [nil, ""]))
    |> Enum.join("\n")
    |> String.slice(0, @max_chars)
  end

  defp reply(%{"author" => a, "content" => c}) when is_binary(c) and c != "",
    do: "Replying to #{a || "someone"}: #{String.slice(c, 0, 200)}"

  defp reply(_), do: nil

  defp embed(e) when is_map(e) do
    [e["provider"], e["title"], e["description"]]
    |> Enum.reject(&(&1 in [nil, ""]))
    |> case do
      [] -> nil
      parts -> "Embed: " <> Enum.join(parts, " · ")
    end
  end

  defp embed(_), do: nil

  defp poll(%{"question" => q} = p),
    do: "Poll: #{q} (#{Enum.join(list(p["answers"]), ", ")})"

  defp poll(_), do: nil

  # The archive's text with the messages around it, the message itself marked with >>.
  defp context(s) when is_binary(s) and s != "", do: String.trim(s)
  defp context(_), do: nil

  defp text(s) when is_binary(s), do: String.trim(s)
  defp text(_), do: nil

  defp list(l) when is_list(l), do: l
  defp list(_), do: []
end
