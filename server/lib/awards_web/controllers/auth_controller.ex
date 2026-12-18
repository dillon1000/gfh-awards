defmodule AwardsWeb.AuthController do
  use AwardsWeb, :controller

  require Logger
  alias Awards.{Accounts, Analytics, Discord, Members}

  def login(conn, params) do
    state = Base.url_encode64(:crypto.strong_rand_bytes(18), padding: false)

    conn
    |> put_session(:oauth_state, state)
    |> put_session(:return_to, safe_path(params["return_to"]))
    |> redirect(external: Discord.authorize_url(redirect_uri(conn), state))
  end

  def callback(conn, %{"code" => code, "state" => state}) do
    with ^state <- get_session(conn, :oauth_state),
         {:ok, token} <- Discord.exchange_code(code, redirect_uri(conn)),
         {:ok, discord_user} <- Discord.current_user(token) do
      user = Accounts.upsert_login(discord_user)

      case Discord.member(user.id) do
        {:ok, payload} -> Members.upsert_from_payload(payload)
        _ -> :ok
      end

      Analytics.track_server(
        "login",
        user.id,
        %{login_count: user.login_count},
        AwardsWeb.Plugs.Session.meta(conn)
      )

      return_to = get_session(conn, :return_to) || "/"

      conn
      |> configure_session(renew: true)
      |> delete_session(:oauth_state)
      |> delete_session(:return_to)
      |> put_session(:user_id, user.id)
      |> redirect(to: return_to)
    else
      other ->
        Logger.warning("Discord login failed: #{inspect(other)} on #{conn.host}")

        if get_session(conn, :user_id),
          do: redirect(conn, to: get_session(conn, :return_to) || "/"),
          else: redirect(conn, to: "/?login=failed")
    end
  end

  def callback(conn, _params), do: redirect(conn, to: "/?login=cancelled")

  def logout(conn, _params) do
    if user = conn.assigns.user, do: Analytics.track_server("logout", user.id)
    conn |> configure_session(drop: true) |> send_resp(204, "")
  end

  @doc "The callback on whichever domain the visitor is using, so the state cookie survives the round trip."
  def redirect_uri(conn) do
    configured = Application.get_env(:awards, :public_url) || AwardsWeb.Endpoint.url()

    base =
      if URI.parse(configured).host == conn.host do
        configured
      else
        proto =
          conn |> get_req_header("x-forwarded-proto") |> List.first() ||
            Atom.to_string(conn.scheme)

        port =
          if conn.port in [80, 443] or get_req_header(conn, "x-forwarded-proto") != [],
            do: "",
            else: ":#{conn.port}"

        "#{proto}://#{conn.host}#{port}"
      end

    String.trim_trailing(base, "/") <> "/auth/discord/callback"
  end

  defp safe_path("/" <> rest = path) do
    if String.starts_with?(rest, "/") or String.contains?(path, "\\"), do: "/", else: path
  end

  defp safe_path(_), do: "/"
end
