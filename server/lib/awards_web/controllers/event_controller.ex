defmodule AwardsWeb.EventController do
  use AwardsWeb, :controller

  def create(conn, params) do
    events =
      case params do
        %{"events" => list} when is_list(list) -> list
        %{"_json" => list} when is_list(list) -> list
        _ -> []
      end

    Awards.Analytics.ingest(events, AwardsWeb.Plugs.Session.meta(conn))
    send_resp(conn, 202, "")
  end
end
