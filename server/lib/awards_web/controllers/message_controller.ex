defmodule AwardsWeb.MessageController do
  use AwardsWeb, :controller

  alias Awards.{Analytics, Messages, Rerank}

  action_fallback AwardsWeb.FallbackController

  @doc "Searches the server's messages in the channels the member can read."
  def search(conn, params) do
    user_id = conn.assigns.user.id

    with {:ok, result} <- Messages.search(user_id, params) do
      Analytics.track_server("messages_searched", user_id, %{
        has_text: (params["content"] || "") != "",
        filters:
          params
          |> Map.drop(["content", "offset"])
          |> Enum.count(fn {_, v} -> v not in [nil, ""] end),
        results: result.total
      })

      json(conn, Map.put(result, :rerank, Rerank.enabled?()))
    end
  end

  @doc "Reorders a page of search results by how well each message answers the query."
  def rerank(conn, params) do
    user_id = conn.assigns.user.id
    started = System.monotonic_time(:millisecond)

    with {:ok, order} <- Rerank.messages(params["query"], params["messages"]) do
      Analytics.track_server("messages_reranked", user_id, %{
        results: length(order),
        ms: System.monotonic_time(:millisecond) - started
      })

      json(conn, %{order: order})
    end
  end

  @doc "The text channels the member can read, for the channel filter."
  def channels(conn, _params) do
    json(conn, %{channels: Messages.readable_channels(conn.assigns.user.id)})
  end
end
