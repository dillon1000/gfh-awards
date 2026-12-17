defmodule AwardsWeb.Plugs.Session do
  @moduledoc "Loads the logged-in user and member, decides admin, and keeps an analytics session id."

  import Plug.Conn

  alias Awards.{Accounts, Members}

  def init(opts), do: opts

  def call(conn, _opts) do
    conn = ensure_sid(conn)
    user = Accounts.get_user(get_session(conn, :user_id))
    member = user && Members.get(user.id)

    conn
    |> assign(:user, user)
    |> assign(:member, member)
    |> assign(:is_member, member != nil and member.in_guild and not member.is_bot)
    |> assign(:is_admin, user != nil and Accounts.admin?(user.id, member))
  end

  defp ensure_sid(conn) do
    if get_session(conn, :sid),
      do: conn,
      else: put_session(conn, :sid, Base.url_encode64(:crypto.strong_rand_bytes(12), padding: false))
  end

  def meta(conn) do
    %{
      actor_id: conn.assigns[:user] && conn.assigns.user.id,
      session_id: get_session(conn, :sid),
      user_agent: conn |> get_req_header("user-agent") |> List.first() |> slice(300),
      referrer: conn |> get_req_header("referer") |> List.first() |> slice(500),
      ip_hash: Awards.Analytics.ip_hash(client_ip(conn))
    }
  end

  defp client_ip(conn) do
    case get_req_header(conn, "x-forwarded-for") do
      [h | _] -> h |> String.split(",") |> hd() |> String.trim()
      _ -> conn.remote_ip |> :inet.ntoa() |> to_string()
    end
  end

  defp slice(nil, _), do: nil
  defp slice(s, n), do: String.slice(s, 0, n)
end
