defmodule AwardsWeb.HealthController do
  use AwardsWeb, :controller

  def show(conn, _params) do
    Awards.Repo.query!("SELECT 1")
    json(conn, %{ok: true})
  end
end
