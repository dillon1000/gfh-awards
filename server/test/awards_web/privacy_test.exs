defmodule AwardsWeb.PrivacyTest do
  use AwardsWeb.ConnCase, async: true

  alias Awards.{Repo, Seasons}
  alias Awards.Members.Member

  setup do
    now = DateTime.utc_now()
    Repo.insert!(%Member{id: "1", username: "alice", joined_at: now, first_seen_at: now, last_synced_at: now})
    {:ok, season} = Seasons.create_season(%{"title" => "S", "status" => "voting"}, "1")
    {:ok, award} = Seasons.create_award(season, %{"title" => "A", "nominee_source" => "any_member"})
    %{award: award}
  end

  test "member directory, roles and insights need a logged-in member", %{conn: conn} do
    for path <- ["/api/members", "/api/members/1", "/api/roles", "/api/insights"] do
      assert %{"error" => %{"code" => "unauthorized"}} = conn |> get(path) |> json_response(401)
    end
  end

  test "anonymous award pages don't list every member", %{conn: conn, award: award} do
    assert %{"nominees" => []} = conn |> get("/api/awards/#{award.id}") |> json_response(200)
  end
end
