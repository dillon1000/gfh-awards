defmodule AwardsWeb.VoteGateTest do
  use AwardsWeb.ConnCase, async: false

  alias Awards.{Repo, Seasons, Unlock, Voting}
  alias Awards.Accounts.User
  alias Awards.Members.Member

  setup %{conn: conn} do
    Unlock.init()
    :persistent_term.erase({Awards.Messages, :channels})

    Req.Test.stub(Awards.Discord, fn conn ->
      Req.Test.json(conn, [
        %{
          "id" => "10",
          "type" => 0,
          "name" => "general",
          "position" => 0,
          "permission_overwrites" => []
        }
      ])
    end)

    :ets.delete_all_objects(Unlock)
    now = DateTime.utc_now()

    for id <- ["1", "2"] do
      Repo.insert!(%User{id: id, username: "u#{id}", first_login_at: now, last_login_at: now})

      Repo.insert!(%Member{
        id: id,
        username: "u#{id}",
        joined_at: now,
        first_seen_at: now,
        last_synced_at: now,
        role_ids: ["50"]
      })
    end

    Repo.insert!(%Awards.Members.Role{id: "50", name: "Manage Server", permissions: "40"})

    {:ok, season} = Seasons.create_season(%{"title" => "S", "status" => "voting"}, "1")

    {:ok, award} =
      Seasons.create_award(season, %{"title" => "A", "nominee_source" => "any_member"})

    %{conn: Plug.Test.init_test_session(conn, %{user_id: "1"}), award: award}
  end

  test "a Discord role with Administrator or Manage Server doesn't make an admin", %{conn: conn} do
    assert %{"user" => %{"is_admin" => false}} = conn |> get("/api/me") |> json_response(200)

    assert %{"error" => %{"code" => "forbidden"}} =
             conn |> get("/api/admin/users") |> json_response(403)
  end

  test "wrapped and the game stay shut until I've voted", %{conn: conn, award: award} do
    for path <- ["/api/wrapped", "/api/who-said-it"] do
      assert %{"error" => %{"code" => "vote_first"}} = conn |> get(path) |> json_response(403)
    end

    assert %{"unlocked" => false, "needed" => 1, "voted" => 0} =
             conn |> get("/api/unlock") |> json_response(200)

    {:ok, _} = Voting.cast("1", award, [%{"nominee_id" => "2"}])

    assert %{"unlocked" => true} = conn |> get("/api/unlock") |> json_response(200)
    assert %{"round" => nil} = conn |> get("/api/who-said-it") |> json_response(200)
  end
end
