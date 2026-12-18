defmodule AwardsWeb.ServerHeadersTest do
  use AwardsWeb.ConnCase, async: true

  test "responses say what served them and how long it took", %{conn: conn} do
    now = DateTime.utc_now()

    Awards.Repo.insert!(%Awards.Accounts.User{
      id: "1",
      username: "alice",
      first_login_at: now,
      last_login_at: now
    })

    Awards.Repo.insert!(%Awards.Members.Member{
      id: "1",
      username: "alice",
      joined_at: now,
      first_seen_at: now,
      last_synced_at: now
    })

    conn = conn |> Plug.Test.init_test_session(%{user_id: "1"}) |> get("/api/seasons")
    assert json_response(conn, 200)

    header = &(conn |> get_resp_header(&1) |> List.first())
    assert header.("x-powered-by") =~ ~r{^Phoenix/\d.+ Elixir/\d}
    assert header.("x-runtime") =~ "Erlang/OTP"
    assert header.("x-http-server") =~ "Bandit/"
    assert header.("x-route") == "SeasonController#index"
    assert header.("x-viewer") == "member"
    assert String.to_integer(header.("x-db-queries")) >= 1
    assert header.("x-response-time") =~ ~r/^\d+(\.\d+)?ms$/

    assert header.("server-timing") =~
             ~r/^db;dur=[\d.]+;desc="\d+ queries", app;dur=[\d.]+, total;dur=[\d.]+$/

    assert header.("x-content-type-options") == "nosniff"
  end

  test "unknown API routes are a 404 with the headers", %{conn: conn} do
    conn = get(conn, "/api/nope")
    assert json_response(conn, 404)["error"]["code"] == "not_found"
    assert get_resp_header(conn, "x-route") != []
    assert get_resp_header(conn, "x-powered-by") != []
  end
end
