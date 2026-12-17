defmodule AwardsWeb.MessageController do
  use AwardsWeb, :controller

  alias Awards.{Analytics, Messages}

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

      json(conn, result)
    end
  end

  @doc "The text channels the member can read, for the channel filter."
  def channels(conn, _params) do
    json(conn, %{channels: Messages.readable_channels(conn.assigns.user.id)})
  end
end
