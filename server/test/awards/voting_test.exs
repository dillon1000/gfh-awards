defmodule Awards.VotingTest do
  use Awards.DataCase, async: true

  alias Awards.{Repo, Seasons, Tally, Voting}
  alias Awards.Members.Member

  setup do
    now = DateTime.utc_now()
    old = DateTime.add(now, -90 * 86_400)

    for {id, name, joined} <- [
          {"1", "alice", old},
          {"2", "bob", old},
          {"3", "cara", now},
          {"4", "dan", old}
        ] do
      Repo.insert!(%Member{
        id: id,
        username: name,
        joined_at: joined,
        first_seen_at: now,
        last_synced_at: now
      })
    end

    {:ok, season} = Seasons.create_season(%{"title" => "GFH 2026", "status" => "voting"}, "1")
    %{season: season}
  end

  defp award(season, attrs) do
    {:ok, award} =
      Seasons.create_award(
        season,
        Map.merge(%{"title" => "Award #{System.unique_integer([:positive])}"}, attrs)
      )

    award
  end

  test "tier list ballots are validated and tallied", %{season: season} do
    a = award(season, %{"method" => "tier", "nominee_source" => "any_member"})
    assert length(a.tiers) == 6

    assert {:ok, _} =
             Voting.cast("1", a, [
               %{"nominee_id" => "2", "tier" => "S"},
               %{"nominee_id" => "3", "tier" => "C"}
             ])

    assert {:ok, _} = Voting.cast("4", a, [%{"nominee_id" => "2", "tier" => "A"}])
    assert {:error, :invalid, _} = Voting.cast("4", a, [%{"nominee_id" => "2", "tier" => "Z"}])

    assert {:error, :ineligible, "You can't vote for yourself."} =
             Voting.cast("2", a, [%{"nominee_id" => "2", "tier" => "S"}])

    r = Tally.count(a, Voting.ballots(a))
    assert r.winners == ["2"]
    assert hd(r.standings).tiers == %{"S" => 1.0, "A" => 1.0}
  end

  test "free text answers", %{season: season} do
    a =
      award(season, %{
        "method" => "text",
        "max_choices" => 2,
        "nominee_type" => "entry",
        "text_max_length" => 20
      })

    assert {:ok, ballot} = Voting.cast("1", a, [%{"text" => "  Best   quote "}, %{"text" => ""}])
    assert [%{"text" => "Best quote"}] = ballot.choices
    assert {:error, :invalid, _} = Voting.cast("2", a, [%{"text" => "x"}, %{"text" => "X!"}])
    assert {:error, :invalid, _} = Voting.cast("2", a, [%{"text" => String.duplicate("a", 21)}])
    assert {:ok, _} = Voting.cast("2", a, [%{"text" => "best quote!"}])
    assert [%{count: 2}] = Tally.count(a, Voting.ballots(a)).answers
  end

  test "nominations stay open while voting, and voted-for nominees can't be withdrawn", %{
    season: season
  } do
    a = award(season, %{"method" => "plurality", "min_nominations" => 1})
    scope = Voting.scope(a)

    assert %{can_vote: true, can_nominate: true} = Voting.status("1", scope)
    assert Voting.nominees(scope, "1") == []

    assert {:ok, _} = Voting.nominate("1", a, %{"nominee_id" => "2"})
    assert {:ok, _} = Voting.nominate("1", a, %{"nominee_id" => "4"})
    assert ["2", "4"] = Voting.nominees(scope, "1") |> Enum.map(& &1.id) |> Enum.sort()

    assert {:ok, _} = Voting.cast("4", a, [%{"nominee_id" => "2"}])
    assert {:error, :invalid, _} = Voting.unnominate("1", a, "2")
    assert :ok = Voting.unnominate("1", a, "4")
    assert ["2"] = Voting.nominees(scope, "1") |> Enum.map(& &1.id)

    {:ok, _} = Seasons.update_season(season, %{"status" => "closed"})
    assert %{can_nominate: false} = Voting.status("1", Voting.scope(a))
  end

  test "awards built from nominations wait for nominations to close before voting", %{
    season: season
  } do
    later = DateTime.add(DateTime.utc_now(), 3600)
    {:ok, season} = Seasons.update_season(season, %{"nominations_close_at" => later})
    nominated = award(season, %{"method" => "approval", "max_choices" => 2})

    open =
      award(season, %{
        "method" => "approval",
        "max_choices" => 2,
        "nominee_source" => "any_member"
      })

    assert {:ok, _} = Voting.nominate("1", nominated, %{"nominee_id" => "2"})
    waiting = Voting.status("4", Voting.scope(nominated))
    refute waiting.can_vote
    assert waiting.can_nominate
    assert {:error, :ineligible, _} = Voting.cast("4", nominated, [%{"nominee_id" => "2"}])
    assert Voting.status("4", Voting.scope(open)).can_vote

    {:ok, _} =
      Seasons.update_season(season, %{
        "nominations_close_at" => DateTime.add(DateTime.utc_now(), -60)
      })

    closed = Voting.status("4", Voting.scope(Seasons.get_award(nominated.id)))
    assert closed.can_vote
    refute closed.can_nominate
    assert {:ok, _} = Voting.cast("4", nominated, [%{"nominee_id" => "2"}])
  end

  test "write-in entries can be nominated, voted for, merged and hidden", %{season: season} do
    {:ok, season} = Seasons.update_season(season, %{"status" => "nominating"})

    a =
      award(season, %{"method" => "plurality", "nominee_type" => "entry", "min_nominations" => 2})

    assert {:ok, n1} =
             Voting.nominate("1", a, %{"text" => "The 3am cheese incident", "reason" => "iconic"})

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
    assert [%{id: ^entry_id}] = Voting.hidden_entries(a.id)

    assert :ok = Voting.restore_entry(entry_id, "1")
    assert Voting.hidden_entries(a.id) == []
    assert Tally.count(a, Voting.ballots(a)).winners == [id]
  end

  test "a relationship rule keeps couples from nominating or voting for themselves", %{
    season: season
  } do
    {:ok, season} = Seasons.update_season(season, %{"status" => "nominating"})

    a =
      award(season, %{"method" => "plurality", "nominee_type" => "entry", "min_nominations" => 1})

    {:ok, _} =
      Seasons.create_rule(%{
        "season_id" => season.id,
        "award_id" => a.id,
        "kind" => "nominee",
        "name" => "Not your own",
        "expression" => "not involves(nominee, voter)",
        "message" => "You can't vote for your own relationship."
      })

    assert {:error, :ineligible, "You can't vote for your own relationship."} =
             Voting.nominate("1", a, %{"text" => "Alice & Bob", "member_ids" => ["1", "2"]})

    assert {:ok, n} =
             Voting.nominate("4", a, %{"text" => "Alice & Bob", "member_ids" => ["2", "1"]})

    assert {:ok, same} =
             Voting.nominate("3", a, %{"text" => "bob x alice", "member_ids" => ["1", "2"]})

    assert same.nominee_id == n.nominee_id

    assert {:error, :invalid, _} =
             Voting.nominate("3", a, %{"text" => "Ghosts", "member_ids" => ["999"]})

    {:ok, entry_id} = Awards.Seasons.Entry.parse_id(n.nominee_id)
    assert Repo.get!(Awards.Seasons.Entry, entry_id).member_ids == ["1", "2"]

    {:ok, _} = Seasons.update_season(season, %{"status" => "voting"})

    assert {:error, :ineligible, "You can't vote for your own relationship."} =
             Voting.cast("2", a, [%{"nominee_id" => n.nominee_id}])

    assert {:ok, _} = Voting.cast("4", a, [%{"nominee_id" => n.nominee_id}])

    scope = Voting.scope(a)
    assert [%{eligible: false}] = Voting.nominees(scope, "1")
    assert [%{eligible: true}] = Voting.nominees(scope, "3")

    assert {:ok, entry} = Voting.set_entry_members(entry_id, ["1"], "1")
    assert entry.member_ids == ["1"]
    assert {:ok, _} = Voting.cast("2", a, [%{"nominee_id" => n.nominee_id}])
  end

  test "open awards accept write-ins on the ballot", %{season: season} do
    a =
      award(season, %{
        "method" => "ranked",
        "ranked_mode" => "borda",
        "max_choices" => 3,
        "nominee_type" => "mixed",
        "nominee_source" => "open"
      })

    assert {:ok, ballot} =
             Voting.cast("1", a, [
               %{"nominee_id" => "2", "rank" => 2},
               %{"text" => "Pizza night", "rank" => 1}
             ])

    assert [%{"nominee_id" => "entry:" <> _, "rank" => 1}, %{"nominee_id" => "2", "rank" => 2}] =
             ballot.choices

    closed =
      award(season, %{
        "method" => "plurality",
        "nominee_type" => "mixed",
        "nominee_source" => "fixed"
      })

    assert {:error, :invalid, _} = Voting.cast("1", closed, [%{"text" => "nope"}])
  end

  test "voter rules block and weight rules scale", %{season: season} do
    a =
      award(season, %{
        "method" => "approval",
        "max_choices" => 2,
        "nominee_source" => "any_member"
      })

    {:ok, _} =
      Seasons.create_rule(%{
        "season_id" => season.id,
        "kind" => "voter",
        "name" => "Tenure",
        "expression" => "voter.days_in_server >= 30",
        "message" => "Need 30 days."
      })

    {:ok, _} =
      Seasons.create_rule(%{
        "season_id" => season.id,
        "award_id" => a.id,
        "kind" => "weight",
        "name" => "Double",
        "expression" => "if voter.username == \"alice\" then 2 else 1"
      })

    assert {:error, :ineligible, "Need 30 days."} = Voting.cast("3", a, [%{"nominee_id" => "1"}])

    assert {:ok, %{weight: 2.0}} =
             Voting.cast("1", a, [%{"nominee_id" => "2"}, %{"nominee_id" => "4"}])

    assert {:error, changeset} =
             Seasons.create_rule(%{
               "season_id" => season.id,
               "kind" => "voter",
               "name" => "Bad",
               "expression" => "voter.days >="
             })

    assert [expression: {_, [position: _]}] = changeset.errors
  end
end
