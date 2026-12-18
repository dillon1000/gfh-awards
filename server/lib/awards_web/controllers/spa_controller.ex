defmodule AwardsWeb.SpaController do
  use AwardsWeb, :controller

  def index(conn, _params) do
    path = Application.app_dir(:awards, "priv/static/index.html")

    if File.exists?(path) do
      conn
      |> put_resp_content_type("text/html")
      |> put_resp_header("cache-control", "no-cache")
      |> send_file(200, path)
    else
      conn
      |> put_resp_content_type("text/plain")
      |> send_resp(200, "GFH Awards API is running. Frontend not built.")
    end
  end
end
