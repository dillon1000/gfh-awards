defmodule Awards.Analytics.Insights do
  @moduledoc "Aggregates for the Insights dashboard."

  import Ecto.Query

  alias Awards.{Members, Repo}
  alias Awards.Members.Member
  alias Awards.Seasons.{Award, Ballot, BallotRevision, Nomination}

  def build(season_id) do
    award_ids = from(a in Award, where: a.season_id == ^season_id, select: a.id) |> Repo.all()
    ballots = from(b in Ballot, where: b.award_id in ^award_ids) |> Repo.all()
    noms = from(n in Nomination, where: n.award_id in ^award_ids and n.source == "member") |> Repo.all()

    members =
      Members.by_ids(Enum.map(ballots, & &1.voter_id) ++ Enum.map(noms, & &1.nominee_id))

    eligible = from(m in Member, where: m.in_guild and not m.is_bot) |> Repo.aggregate(:count)

    %{
      turnout: %{eligible: eligible, voted: ballots |> Enum.map(& &1.voter_id) |> Enum.uniq() |> length()},
      ballots_over_time: ballots_over_time(season_id),
      activity_heatmap: heatmap(season_id, award_ids),
      top_nominees: top(noms, & &1.nominee_id, members, :nominations),
      top_voters: top(ballots, & &1.voter_id, members, :ballots),
      award_participation: participation(award_ids, ballots),
      voting_blocs: blocs(ballots, members),
      member_growth: growth(),
      role_distribution: roles()
    }
  end

  defp ballots_over_time(season_id) do
    from(r in BallotRevision,
      where: r.season_id == ^season_id and r.action == "cast",
      group_by: fragment("date(?)", r.at),
      order_by: fragment("date(?)", r.at),
      select: %{date: fragment("date(?)::text", r.at), count: count(r.id)}
    )
    |> Repo.all()
  end

  defp heatmap(season_id, award_ids) do
    revs =
      from(r in BallotRevision, where: r.season_id == ^season_id,
        select: {fragment("extract(isodow from ?)::int", r.at), fragment("extract(hour from ?)::int", r.at)})
      |> Repo.all()

    noms =
      from(n in Nomination, where: n.award_id in ^award_ids,
        select: {fragment("extract(isodow from ?)::int", n.inserted_at), fragment("extract(hour from ?)::int", n.inserted_at)})
      |> Repo.all()

    counts = Enum.frequencies(revs ++ noms)
    for d <- 1..7, do: for(h <- 0..23, do: Map.get(counts, {d, h}, 0))
  end

  defp top(rows, key, members, label) do
    rows
    |> Enum.frequencies_by(key)
    |> Enum.sort_by(&(-elem(&1, 1)))
    |> Enum.take(10)
    |> Enum.flat_map(fn {id, n} -> if m = members[id], do: [%{:member => m, label => n}], else: [] end)
  end

  defp participation(award_ids, ballots) do
    counts = Enum.frequencies_by(ballots, & &1.award_id)

    from(a in Award, where: a.id in ^award_ids, order_by: [asc: a.position, asc: a.id])
    |> Repo.all()
    |> Enum.map(&%{award_id: &1.id, title: &1.title, emoji: &1.emoji, ballots: Map.get(counts, &1.id, 0)})
  end

  @doc "Cosine similarity between voters' choice vectors, top 15 pairs sharing 3+ awards."
  def blocs(ballots, members) do
    vectors =
      ballots
      |> Enum.group_by(& &1.voter_id)
      |> Map.new(fn {voter, bs} ->
        vec =
          for b <- bs, c <- b.choices, into: %{} do
            {{b.award_id, c["nominee_id"]}, choice_value(c)}
          end

        {voter, {vec, MapSet.new(bs, & &1.award_id)}}
      end)
      |> Enum.filter(fn {_, {_, awards}} -> MapSet.size(awards) >= 3 end)

    for {{a, {va, aa}}, i} <- Enum.with_index(vectors),
        {b, {vb, ab}} <- Enum.drop(vectors, i + 1),
        shared = MapSet.size(MapSet.intersection(aa, ab)),
        shared >= 3,
        sim = cosine(va, vb),
        sim > 0 do
      %{a: members[a], b: members[b], similarity: Float.round(sim, 3), shared_awards: shared}
    end
    |> Enum.reject(&(is_nil(&1.a) or is_nil(&1.b)))
    |> Enum.sort_by(&(-&1.similarity))
    |> Enum.take(15)
  end

  defp choice_value(%{"score" => s}) when is_integer(s), do: s * 1.0
  defp choice_value(%{"rank" => r}) when is_integer(r), do: 1.0 / r
  defp choice_value(_), do: 1.0

  defp cosine(a, b) do
    dot = Enum.reduce(a, 0.0, fn {k, v}, acc -> acc + v * Map.get(b, k, 0.0) end)
    norm = fn m -> m |> Map.values() |> Enum.map(&(&1 * &1)) |> Enum.sum() |> :math.sqrt() end
    na = norm.(a)
    nb = norm.(b)
    if na == 0 or nb == 0, do: 0.0, else: dot / (na * nb)
  end

  defp growth do
    rows =
      from(m in Member,
        where: not is_nil(m.joined_at) and not m.is_bot,
        group_by: fragment("to_char(?, 'YYYY-MM')", m.joined_at),
        order_by: fragment("to_char(?, 'YYYY-MM')", m.joined_at),
        select: {fragment("to_char(?, 'YYYY-MM')", m.joined_at), count(m.id)}
      )
      |> Repo.all()

    {list, _} = Enum.map_reduce(rows, 0, fn {month, n}, total -> {%{month: month, joins: n, total: total + n}, total + n} end)
    list
  end

  defp roles do
    counts = Members.role_member_counts()

    Members.roles()
    |> Enum.reject(&(&1.id == Awards.Discord.config(:guild_id) or &1.managed))
    |> Enum.map(&%{role: &1, members: Map.get(counts, &1.id, 0)})
    |> Enum.filter(&(&1.members > 0))
    |> Enum.sort_by(&(-&1.members))
  end
end
