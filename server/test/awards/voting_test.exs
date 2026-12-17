defmodule Awards.VotingTest do
  use Awards.DataCase, async: true

  alias Awards.{Repo, Seasons, Tally, Voting}
  alias Awards.Members.Member

  setup do
    now = DateTime.utc_now()
    old = DateTime.add(now, -90 * 86_400)

    for {id, name, joined} <- [{"1", "alice", old}, {"2", "bob", old}, {"3", "cara", now}, {"4", "dan", old}] do
      Repo.insert!(%Member{id: id, username: name, joined_at: joined, first_seen_at: now, last_synced_at: now})
    end

    {:ok, season} = Seasons.create_season(%{"title" => "GFH 2026", "status" => "voting"}, "1")
    %{season: season}
  end

  defp award(season, attrs) do
    {:ok, award} = Seasons.create_award(season, Map.merge(%{"title" => "Award #{System.unique_integer([:positive])}"}, attrs))
    award
  end

  test "tier list ballots are validated and tallied", %{season: season} do
    a = award(season, %{"method" => "tier", "nominee_source" => "any_member"})
    assert length(a.tiers) == 6

    assert {:ok, _} = Voting.cast("1", a, [%{"nominee_id" => "2", "tier" => "S"}, %{"nominee_id" => "3", "tier" => "C"}])
    assert {:ok, _} = Voting.cast("4", a, [%{"nominee_id" => "2", "tier" => "A"}])
    assert {:error, :invalid, _} = Voting.cast("4", a, [%{"nominee_id" => "2", "tier" => "Z"}])
    assert {:error, :ineligible, "You can't vote for yourself."} = Voting.cast("2", a, [%{"nominee_id" => "2", "tier" => "S"}])

    r = Tally.count(a, Voting.ballots(a))
    assert r.winners == ["2"]
    assert hd(r.standings).tiers == %{"S" => 1.0, "A" => 1.0}
  end

  test "free text answers", %{season: season} do
    a = award(season, %{"method" => "text", "max_choices" => 2, "nominee_type" => "entry", "text_max_length" => 20})
    assert {:ok, ballot} = Voting.cast("1", a, [%{"text" => "  Best   quote "}, %{"text" => ""}])
    assert [%{"text" => "Best quote"}] = ballot.choices
    assert {:error, :invalid, _} = Voting.cast("2", a, [%{"text" => "x"}, %{"text" => "X!"}])
    assert {:error, :invalid, _} = Voting.cast("2", a, [%{"text" => String.duplicate("a", 21)}])
    assert {:ok, _} = Voting.cast("2", a, [%{"text" => "best quote!"}])
    assert [%{count: 2}] = Tally.count(a, Voting.ballots(a)).answers
  end

  test "write-in entries can be nominated, voted for, merged and hidden", %{season: season} do
    {:ok, season} = Seasons.update_season(season, %{"status" => "nominating"})
    a = award(season, %{"method" => "plurality", "nominee_type" => "entry", "min_nominations" => 2})

    assert {:ok, n1} = Voting.nominate("1", a, %{"text" => "The 3am cheese incident", "reason" => "iconic"})
    assert {:ok, n2} = Voting.nominate("2", a, %{"text" => "the 3AM cheese incident!!"})
    assert n1.nominee_id == n2.nominee_id
    assert {:error, :ineligible, _} = Voting.nominate("4", a, %{"nominee_id" => "2"})

    scope = Voting.scope(a)
    assert [%{id: id, nominations: 2, eligible: true}] = Voting.nominees(scope, "4")

    {:ok, _} = Seasons.update_season(season, %{"status" => "voting"})
    assert {:ok, _} = Voting.cast("4", a, [%{"nominee_id" => id}])
    assert ["entry:" <> _] = Tally.count(a, Voting.ballots(a)).winners

    {:ok, entry_id} = Awards.Seasons.Entry.parse_id(id)
    assert :ok = Voting.hide_entry(entry_id, "1")
    assert Tally.count(a, Voting.ballots(a)).winners == []
  end

  test "open awards accept write-ins on the ballot", %{season: season} do
    a = award(season, %{"method" => "ranked", "ranked_mode" => "borda", "max_choices" => 3,
      "nominee_type" => "mixed", "nominee_source" => "open"})

    assert {:ok, ballot} = Voting.cast("1", a, [%{"nominee_id" => "2", "rank" => 2}, %{"text" => "Pizza night", "rank" => 1}])
    assert [%{"nominee_id" => "entry:" <> _, "rank" => 1}, %{"nominee_id" => "2", "rank" => 2}] = ballot.choices

    closed = award(season, %{"method" => "plurality", "nominee_type" => "mixed", "nominee_source" => "fixed"})
    assert {:error, :invalid, _} = Voting.cast("1", closed, [%{"text" => "nope"}])
  end

  test "voter rules block and weight rules scale", %{season: season} do
    a = award(season, %{"method" => "approval", "max_choices" => 2, "nominee_source" => "any_member"})

    {:ok, _} = Seasons.create_rule(%{"season_id" => season.id, "kind" => "voter", "name" => "Tenure",
      "expression" => "voter.days_in_server >= 30", "message" => "Need 30 days."})
    {:ok, _} = Seasons.create_rule(%{"season_id" => season.id, "award_id" => a.id, "kind" => "weight", "name" => "Double",
      "expression" => "if voter.username == \"alice\" then 2 else 1"})

    assert {:error, :ineligible, "Need 30 days."} = Voting.cast("3", a, [%{"nominee_id" => "1"}])
    assert {:ok, %{weight: 2.0}} = Voting.cast("1", a, [%{"nominee_id" => "2"}, %{"nominee_id" => "4"}])
    assert {:error, changeset} = Seasons.create_rule(%{"season_id" => season.id, "kind" => "voter", "name" => "Bad",
      "expression" => "voter.days >="})
    assert [expression: {_, [position: _]}] = changeset.errors
  end
end
