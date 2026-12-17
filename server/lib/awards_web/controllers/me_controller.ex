defmodule AwardsWeb.MeController do
  use AwardsWeb, :controller

  alias AwardsWeb.Serial

  def show(conn, _params) do
    user =
      if u = conn.assigns.user do
        u
        |> Serial.user(conn.assigns.member, Awards.Members.roles_by_id())
        |> Map.merge(%{is_admin: conn.assigns.is_admin, is_member: conn.assigns.is_member})
      end

    json(conn, %{user: user, csrf_token: get_csrf_token(), guild: AwardsWeb.GuildInfo.get()})
  end
end
