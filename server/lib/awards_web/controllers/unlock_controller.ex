defmodule AwardsWeb.UnlockController do
  use AwardsWeb, :controller

  @doc "How close I am to opening Wrapped and Who said it."
  def show(conn, _params) do
    progress = Awards.Unlock.progress(conn.assigns.user.id)
    json(conn, Map.put(progress, :unlocked, progress.unlocked or conn.assigns.is_admin))
  end
end
