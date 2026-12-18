defmodule AwardsWeb.Plugs.Require do
  import Plug.Conn

  def init(level), do: level

  def call(conn, :user) do
    if conn.assigns[:user], do: conn, else: halt_with(conn, 401, "unauthorized", "Log in first.")
  end

  def call(conn, :guild_member) do
    cond do
      is_nil(conn.assigns[:user]) -> halt_with(conn, 401, "unauthorized", "Log in first.")
      conn.assigns[:is_member] or conn.assigns[:is_admin] -> conn
      true -> halt_with(conn, 403, "forbidden", "Only server members can see this.")
    end
  end

  def call(conn, :voted) do
    cond do
      is_nil(conn.assigns[:user]) ->
        halt_with(conn, 401, "unauthorized", "Log in first.")

      conn.assigns[:is_admin] ->
        conn

      not conn.assigns[:is_member] ->
        halt_with(conn, 403, "forbidden", "Only server members can see this.")

      Awards.Unlock.unlocked?(conn.assigns.user.id) ->
        conn

      true ->
        halt_with(conn, 403, "vote_first", "Vote on most of this season's awards to open this.")
    end
  end

  def call(conn, :admin) do
    cond do
      is_nil(conn.assigns[:user]) -> halt_with(conn, 401, "unauthorized", "Log in first.")
      conn.assigns[:is_admin] -> conn
      true -> halt_with(conn, 403, "forbidden", "Admins only.")
    end
  end

  defp halt_with(conn, status, code, message) do
    conn
    |> put_status(status)
    |> Phoenix.Controller.json(%{error: %{code: code, message: message}})
    |> halt()
  end
end
