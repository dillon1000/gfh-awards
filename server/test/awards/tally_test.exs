defmodule Awards.TallyTest do
  use ExUnit.Case, async: true

  alias Awards.Seasons.Award
  alias Awards.Tally

  defp b(choices, weight \\ 1.0), do: %{choices: choices, weight: weight}
  defp c(id, extra \\ %{}), do: Map.merge(%{"nominee_id" => id}, extra)

  test "plurality and approval weight ballots" do
    r = Tally.count("plurality", [b([c("a")]), b([c("b")], 2.0), b([c("a")])])
    assert r.winners == ["a", "b"] or r.winners == ["b", "a"]
    assert Enum.all?(r.standings, &(&1.rank == 1))

    r = Tally.count("approval", [b([c("a"), c("b")]), b([c("b")])])
    assert r.winners == ["b"]
  end

  test "instant runoff transfers eliminated votes" do
    ballots =
      List.duplicate(b([c("a", %{"rank" => 1}), c("c", %{"rank" => 2})]), 4) ++
        List.duplicate(b([c("b", %{"rank" => 1})]), 5) ++
        List.duplicate(b([c("c", %{"rank" => 1}), c("a", %{"rank" => 2})]), 3)

    r = Tally.count(%Award{method: "ranked", ranked_mode: "irv"}, ballots)
    assert r.winners == ["a"]
    assert [%{eliminated: ["c"]}, %{eliminated: []}] = r.rounds
    assert [%{nominee_id: "a", rank: 1}, %{nominee_id: "b", rank: 2}, %{nominee_id: "c", rank: 3}] = r.standings
  end

  test "borda gives N - rank points" do
    ballots = [
      b([c("a", %{"rank" => 1}), c("b", %{"rank" => 2}), c("c", %{"rank" => 3})]),
      b([c("b", %{"rank" => 1}), c("c", %{"rank" => 2})]),
      b([c("b", %{"rank" => 1}), c("a", %{"rank" => 2})])
    ]

    r = Tally.count(%Award{method: "ranked", ranked_mode: "borda"}, ballots)
    assert r.winners == ["b"]
    assert Enum.find(r.standings, &(&1.nominee_id == "b")).points == 5.0
    assert r.rounds == []
  end

  test "tier list ranks by weighted mean and reports breakdown" do
    award = %Award{method: "tier", tiers: Award.default_tiers()}

    ballots = [
      b([c("x", %{"tier" => "S"}), c("y", %{"tier" => "A"})]),
      b([c("x", %{"tier" => "A"}), c("y", %{"tier" => "F"})], 2.0),
      b([c("y", %{"tier" => "S"}), c("z", %{"tier" => "nope"})])
    ]

    r = Tally.count(award, ballots)
    x = Enum.find(r.standings, &(&1.nominee_id == "x"))
    assert x.points == Float.round((5 + 4 * 2) / 3, 4)
    assert x.tiers == %{"S" => 1.0, "A" => 2.0}
    assert x.average_tier == "A"
    assert r.winners == ["x"]
    refute Enum.any?(r.standings, &(&1.nominee_id == "z"))
  end

  test "text answers group by normalized text" do
    ballots = [
      b([%{"text" => "Dillon!"}, %{"text" => "pizza"}]),
      b([%{"text" => "dillon"}]),
      b([%{"text" => "  DILLON "}], 0.5)
    ]

    r = Award |> struct(method: "text") |> Tally.count(ballots)
    assert [%{text: top, count: 3, points: 2.5, rank: 1} | _] = r.answers
    assert top in ["Dillon!", "dillon", "  DILLON "]
    assert r.winners == [top]
    assert r.standings == []
  end

  test "drops zero-weight and empty ballots" do
    r = Tally.count("plurality", [b([c("a")], 0.0), b([])])
    assert r.total_ballots == 0
    assert r.winners == []
  end
end
