defmodule AwardsWeb.AuthTest do
  use AwardsWeb.ConnCase, async: true

  test "login redirects back to the domain the visitor used", %{conn: conn} do
    conn =
      %{conn | host: "awards.example.com"}
      |> put_req_header("x-forwarded-proto", "https")
      |> get("/auth/discord")

    assert redirected_to(conn, 302) =~
             URI.encode_www_form("https://awards.example.com/auth/discord/callback")
  end

  test "seasons accept an empty description" do
    assert {:ok, season} =
             Awards.Seasons.create_season(%{"title" => "S", "description" => ""}, "1")

    assert season.description == ""

    assert {:ok, award} =
             Awards.Seasons.create_award(season, %{"title" => "A", "description" => ""})

    assert award.description == ""

    assert {:ok, award} =
             Awards.Seasons.create_award(season, %{
               "title" => "B",
               "emoji" => nil,
               "method" => nil,
               "tiers" => nil
             })

    assert {award.emoji, award.method} == {"🏅", "plurality"}

    assert {:ok, _} =
             Awards.Seasons.create_rule(%{
               "season_id" => season.id,
               "kind" => "voter",
               "name" => "R",
               "expression" => "true",
               "message" => nil,
               "enabled" => nil
             })
  end
end
