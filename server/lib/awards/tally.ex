defmodule Awards.Tally do
  @moduledoc """
  Counts weighted ballots. Each ballot is `%{choices: [%{"nominee_id", "rank", "score"}], weight: float}`.

  * plurality – the single choice gets the ballot's weight.
  * approval  – every choice gets the weight.
  * score     – every choice gets score × weight.
  * star      – Score Then Automatic Runoff: stars add up like score, then the two highest go to a
    runoff where each ballot counts for whichever of the two it starred higher. Ties in the runoff
    go to the higher star total.
  * ranked    – instant-runoff (default): the lowest is eliminated each round until someone
    has a majority of the ballots still in play; or Borda: N - rank points with N nominees.
  * tier      – each placement earns its tier's points; nominees rank by weighted mean.
  * text      – free answers grouped by normalized text; each ballot adds its weight.
  """

  alias Awards.Seasons.{Award, Entry}

  def count(%Award{method: "text"}, ballots), do: text(live(ballots))
  def count(%Award{method: "tier"} = award, ballots), do: tier(Award.tiers(award), live(ballots))

  def count(%Award{method: "star"}, ballots), do: finish(star(live(ballots)), live(ballots))
  def count(%Award{method: "ranked", ranked_mode: "borda"}, ballots), do: finish(borda(live(ballots)), live(ballots))
  def count(%Award{method: method}, ballots), do: finish(points(method, live(ballots)), live(ballots))

  def count(method, ballots) when is_binary(method), do: count(%Award{method: method}, ballots)

  defp live(ballots), do: Enum.filter(ballots, &(&1.weight > 0 and &1.choices != []))

  defp finish({points, rounds, order}, ballots) do
    votes = votes(ballots)
    total = points |> Map.values() |> Enum.sum()

    standings =
      points
      |> Map.keys()
      |> Kernel.++(Map.keys(votes))
      |> Enum.uniq()
      |> Enum.map(fn id ->
        %{nominee_id: id, points: round4(Map.get(points, id, 0)), votes: Map.get(votes, id, 0),
          share: if(total > 0, do: round4(Map.get(points, id, 0) / total), else: 0.0)}
      end)
      |> Enum.sort_by(&{Map.get(order, &1.nominee_id, 0), -&1.points, -&1.votes, &1.nominee_id})
      |> rank(order)

    winners =
      case standings do
        [%{points: p} | _] when p > 0 -> standings |> Enum.filter(&(&1.rank == 1)) |> Enum.map(& &1.nominee_id)
        _ -> []
      end

    %{standings: standings, winners: winners, rounds: rounds, answers: [],
      total_ballots: length(ballots), total_weight: total_weight(ballots)}
  end

  defp total_weight(ballots), do: round4(ballots |> Enum.map(& &1.weight) |> Enum.sum())

  defp borda(ballots) do
    n = ballots |> Enum.flat_map(fn b -> Enum.map(b.choices, & &1["nominee_id"]) end) |> Enum.uniq() |> length()
    {sum(ballots, fn b, c -> max(n - (c["rank"] || n), 0) * b.weight end), [], %{}}
  end

  defp star(ballots) do
    totals = sum(ballots, fn b, c -> (c["score"] || 0) * b.weight end)

    scoring = %{
      round: 1,
      eliminated: [],
      tallies: totals |> Enum.sort_by(&{-elem(&1, 1), elem(&1, 0)}) |> Enum.map(fn {id, p} -> %{nominee_id: id, points: round4(p)} end)
    }

    case Enum.map(scoring.tallies, & &1.nominee_id) do
      [a, b | rest] ->
        stars = fn ballot, id -> Enum.find_value(ballot.choices, 0, &(&1["nominee_id"] == id && (&1["score"] || 0))) end

        {pa, pb, none} =
          Enum.reduce(ballots, {0.0, 0.0, 0.0}, fn ballot, {pa, pb, none} ->
            case {stars.(ballot, a), stars.(ballot, b)} do
              {x, y} when x > y -> {pa + ballot.weight, pb, none}
              {x, y} when y > x -> {pa, pb + ballot.weight, none}
              _ -> {pa, pb, none + ballot.weight}
            end
          end)

        {winner, loser} =
          cond do
            pa > pb -> {[a], [b]}
            pb > pa -> {[b], [a]}
            totals[a] > totals[b] -> {[a], [b]}
            totals[b] > totals[a] -> {[b], [a]}
            true -> {[a, b], []}
          end

        runoff = %{
          round: 2,
          eliminated: loser,
          no_preference: round4(none),
          tallies: Enum.map(winner ++ loser, &%{nominee_id: &1, points: round4(if(&1 == a, do: pa, else: pb))})
        }

        order = Map.new(winner, &{&1, 0}) |> Map.merge(Map.new(loser, &{&1, 1})) |> Map.merge(Map.new(rest, &{&1, 2}))
        {totals, [%{scoring | eliminated: rest}, runoff], order}

      _ ->
        {totals, [scoring], %{}}
    end
  end

  defp tier(tiers, ballots) do
    points_of = Map.new(tiers, &{&1["key"], &1["points"]})

    per =
      Enum.reduce(ballots, %{}, fn b, acc ->
        Enum.reduce(b.choices, acc, fn c, acc ->
          case Map.fetch(points_of, c["tier"]) do
            {:ok, p} ->
              Map.update(acc, c["nominee_id"], %{weight: b.weight, points: p * b.weight, votes: 1, tiers: %{c["tier"] => b.weight}},
                fn e ->
                  %{e | weight: e.weight + b.weight, points: e.points + p * b.weight, votes: e.votes + 1,
                    tiers: Map.update(e.tiers, c["tier"], b.weight, &(&1 + b.weight))}
                end)

            :error ->
              acc
          end
        end)
      end)

    total = length(ballots)

    standings =
      per
      |> Enum.map(fn {id, e} ->
        mean = if e.weight > 0, do: e.points / e.weight, else: 0.0

        %{nominee_id: id, points: round4(mean), votes: e.votes,
          share: if(total > 0, do: round4(e.votes / total), else: 0.0),
          tiers: Map.new(e.tiers, fn {k, v} -> {k, round4(v)} end),
          average_tier: tiers |> Enum.min_by(&abs(&1["points"] - mean), fn -> %{"key" => nil} end) |> Map.get("key")}
      end)
      |> Enum.sort_by(&{-&1.points, -&1.votes, &1.nominee_id})
      |> rank(%{})

    winners =
      case standings do
        [_ | _] -> standings |> Enum.filter(&(&1.rank == 1)) |> Enum.map(& &1.nominee_id)
        _ -> []
      end

    %{standings: standings, winners: winners, rounds: [], answers: [],
      total_ballots: total, total_weight: total_weight(ballots)}
  end

  defp text(ballots) do
    groups =
      for b <- ballots, c <- b.choices, is_binary(c["text"]), key = Entry.normalize(c["text"]), key != "" do
        {key, c["text"], b.weight}
      end
      |> Enum.group_by(&elem(&1, 0))

    total = groups |> Map.values() |> List.flatten() |> Enum.map(&elem(&1, 2)) |> Enum.sum()

    answers =
      groups
      |> Enum.map(fn {_key, rows} ->
        variants = rows |> Enum.map(&elem(&1, 1)) |> Enum.frequencies() |> Enum.sort_by(&(-elem(&1, 1)))
        points = rows |> Enum.map(&elem(&1, 2)) |> Enum.sum()

        %{text: variants |> hd() |> elem(0), variants: variants |> Enum.take(10) |> Enum.map(&elem(&1, 0)),
          count: length(rows), points: round4(points), share: if(total > 0, do: round4(points / total), else: 0.0)}
      end)
      |> Enum.sort_by(&{-&1.points, -&1.count, &1.text})
      |> Enum.with_index(1)
      |> Enum.map_reduce(nil, fn {a, i}, prev ->
        rank = if prev && elem(prev, 0) == a.points, do: elem(prev, 1), else: i
        {Map.put(a, :rank, rank), {a.points, rank}}
      end)
      |> elem(0)

    %{standings: [], winners: answers |> Enum.filter(&(&1.rank == 1)) |> Enum.map(& &1.text), rounds: [],
      answers: answers, total_ballots: length(ballots), total_weight: total_weight(ballots)}
  end

  defp votes(ballots) do
    ballots |> Enum.flat_map(fn b -> Enum.map(b.choices, & &1["nominee_id"]) end) |> Enum.frequencies()
  end

  defp points("score", ballots) do
    {sum(ballots, fn b, c -> (c["score"] || 0) * b.weight end), [], %{}}
  end

  defp points("approval", ballots), do: {sum(ballots, fn b, _c -> b.weight end), [], %{}}

  defp points("plurality", ballots) do
    {ballots |> Enum.map(&%{&1 | choices: Enum.take(&1.choices, 1)}) |> sum(fn b, _ -> b.weight end), [], %{}}
  end

  defp points("ranked", ballots) do
    prefs = Enum.map(ballots, fn b -> {b.weight, b.choices |> Enum.sort_by(& &1["rank"]) |> Enum.map(& &1["nominee_id"])} end)
    candidates = prefs |> Enum.flat_map(&elem(&1, 1)) |> Enum.uniq()
    irv(prefs, MapSet.new(candidates), 1, [], [])
  end

  defp sum(ballots, fun) do
    Enum.reduce(ballots, %{}, fn b, acc ->
      Enum.reduce(b.choices, acc, fn c, acc -> Map.update(acc, c["nominee_id"], fun.(b, c), &(&1 + fun.(b, c))) end)
    end)
  end

  defp irv(prefs, remaining, round, rounds, eliminated_order) do
    tallies =
      Enum.reduce(prefs, Map.new(remaining, &{&1, 0.0}), fn {w, ranking}, acc ->
        case Enum.find(ranking, &MapSet.member?(remaining, &1)) do
          nil -> acc
          top -> Map.update!(acc, top, &(&1 + w))
        end
      end)

    active = tallies |> Map.values() |> Enum.sum()
    leader = Enum.max_by(tallies, &elem(&1, 1), fn -> nil end)
    low = tallies |> Map.values() |> Enum.min(fn -> 0 end)
    lowest = tallies |> Enum.filter(&(elem(&1, 1) == low)) |> Enum.map(&elem(&1, 0)) |> Enum.sort()

    done =
      MapSet.size(remaining) <= 1 or (leader && elem(leader, 1) * 2 > active) or
        length(lowest) == MapSet.size(remaining)

    round_info = fn elim ->
      %{round: round, eliminated: elim,
        tallies: tallies |> Enum.sort_by(&(-elem(&1, 1))) |> Enum.map(fn {id, p} -> %{nominee_id: id, points: round4(p)} end)}
    end

    if done do
      order =
        eliminated_order
        |> Enum.with_index(1)
        |> Enum.flat_map(fn {group, i} -> Enum.map(group, &{&1, i}) end)
        |> Map.new()
        |> Map.merge(Map.new(Map.keys(tallies), &{&1, 0}))

      last_points = eliminated_points(rounds) |> Map.merge(tallies)
      {last_points, Enum.reverse([round_info.([]) | rounds]), order}
    else
      irv(prefs, Enum.reduce(lowest, remaining, &MapSet.delete(&2, &1)), round + 1, [round_info.(lowest) | rounds],
        [lowest | eliminated_order])
    end
  end

  defp eliminated_points(rounds) do
    Enum.reduce(rounds, %{}, fn r, acc ->
      Enum.reduce(r.eliminated, acc, fn id, acc ->
        Map.put(acc, id, r.tallies |> Enum.find(&(&1.nominee_id == id)) |> Map.get(:points))
      end)
    end)
  end

  defp rank(standings, order) do
    {ranked, _} =
      Enum.map_reduce(Enum.with_index(standings), nil, fn {s, i}, prev ->
        key = {Map.get(order, s.nominee_id, 0), s.points}
        rank = if prev && elem(prev, 0) == key, do: elem(prev, 1), else: i + 1
        {Map.put(s, :rank, rank), {key, rank}}
      end)

    ranked
  end

  defp round4(n) when is_float(n), do: Float.round(n, 4)
  defp round4(n), do: n * 1.0
end
