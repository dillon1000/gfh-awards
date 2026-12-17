defmodule Awards.Seasons do
  import Ecto.Query

  alias Awards.Repo
  alias Awards.Seasons.{Award, Ballot, Nomination, Rule, Season}

  def list_seasons(include_drafts?) do
    Season
    |> then(&if(include_drafts?, do: &1, else: where(&1, [s], s.status != "draft")))
    |> order_by(desc: :inserted_at)
    |> Repo.all()
  end

  def get_season(id), do: Repo.get(Season, id)
  def get_season_by_slug(slug), do: Repo.get_by(Season, slug: slug)

  def get_award(id) do
    case Integer.parse(to_string(id)) do
      {n, ""} -> Repo.get(Award, n)
      _ -> nil
    end
  end

  def get_award_by_slug(season_id, slug), do: Repo.get_by(Award, season_id: season_id, slug: slug)

  def awards(season_id) do
    Award |> where(season_id: ^season_id) |> order_by(asc: :position, asc: :id) |> Repo.all()
  end

  def create_season(attrs, actor) do
    %Season{created_by: actor}
    |> Season.changeset(attrs)
    |> Repo.insert()
  end

  def update_season(season, attrs), do: season |> Season.changeset(attrs) |> Repo.update()
  def delete_season(season), do: Repo.delete(season)

  def create_award(season, attrs) do
    position = (Repo.one(from a in Award, where: a.season_id == ^season.id, select: max(a.position)) || -1) + 1

    %Award{season_id: season.id, position: position}
    |> Award.changeset(attrs)
    |> Repo.insert()
  end

  def update_award(award, attrs), do: award |> Award.changeset(attrs) |> Repo.update()
  def delete_award(award), do: Repo.delete(award)

  def reorder_awards(season, ids) do
    Repo.transaction(fn ->
      ids
      |> Enum.with_index()
      |> Enum.each(fn {id, i} ->
        from(a in Award, where: a.id == ^id and a.season_id == ^season.id) |> Repo.update_all(set: [position: i])
      end)
    end)
  end

  @doc "Season-wide rules plus the award's own, in evaluation order."
  def rules_for(season_id, award_id \\ nil) do
    Rule
    |> where([r], r.season_id == ^season_id)
    |> then(fn q ->
      if award_id, do: where(q, [r], is_nil(r.award_id) or r.award_id == ^award_id), else: where(q, [r], is_nil(r.award_id))
    end)
    |> order_by(asc: :position, asc: :id)
    |> Repo.all()
  end

  def all_rules(season_id) do
    Rule |> where(season_id: ^season_id) |> order_by(asc: :award_id, asc: :position, asc: :id) |> Repo.all()
  end

  def get_rule(id), do: Repo.get(Rule, id)
  def create_rule(attrs), do: %Rule{} |> Rule.changeset(attrs) |> Repo.insert()
  def update_rule(rule, attrs), do: rule |> Rule.changeset(attrs) |> Repo.update()
  def delete_rule(rule), do: Repo.delete(rule)

  def season_stats(season_ids) when is_list(season_ids) do
    awards =
      from(a in Award, where: a.season_id in ^season_ids, group_by: a.season_id, select: {a.season_id, count(a.id)})
      |> Repo.all()
      |> Map.new()

    ballots =
      from(b in Ballot,
        join: a in Award,
        on: a.id == b.award_id,
        where: a.season_id in ^season_ids,
        group_by: a.season_id,
        select: {a.season_id, {count(b.id), count(b.voter_id, :distinct)}}
      )
      |> Repo.all()
      |> Map.new()

    noms =
      from(n in Nomination,
        join: a in Award,
        on: a.id == n.award_id,
        where: a.season_id in ^season_ids and n.source == "member",
        group_by: a.season_id,
        select: {a.season_id, count(n.id)}
      )
      |> Repo.all()
      |> Map.new()

    Map.new(season_ids, fn id ->
      {b, v} = Map.get(ballots, id, {0, 0})
      {id, %{awards: Map.get(awards, id, 0), ballots: b, voters: v, nominations: Map.get(noms, id, 0)}}
    end)
  end

  def award_stats(award_ids) do
    ballots =
      from(b in Ballot, where: b.award_id in ^award_ids, group_by: b.award_id, select: {b.award_id, count(b.id)})
      |> Repo.all()
      |> Map.new()

    noms =
      from(n in Nomination,
        where: n.award_id in ^award_ids,
        group_by: n.award_id,
        select: {n.award_id, {count(n.id), count(n.nominee_id, :distinct)}}
      )
      |> Repo.all()
      |> Map.new()

    open = from(a in Award, where: a.id in ^award_ids and a.nominee_source in ["any_member", "open"]) |> Repo.all()

    open_counts =
      if open == [] do
        %{}
      else
        members = from(m in Awards.Members.Member, where: m.in_guild and not m.is_bot) |> Repo.aggregate(:count)

        entries =
          from(e in Awards.Seasons.Entry, where: e.award_id in ^Enum.map(open, & &1.id) and not e.hidden,
            group_by: e.award_id, select: {e.award_id, count(e.id)})
          |> Repo.all()
          |> Map.new()

        Map.new(open, fn a ->
          {a.id,
           if(Award.members?(a), do: members, else: 0) + if(Award.entries?(a), do: Map.get(entries, a.id, 0), else: 0)}
        end)
      end

    Map.new(award_ids, fn id ->
      {n, nominees} = Map.get(noms, id, {0, 0})
      {id, %{ballots: Map.get(ballots, id, 0), nominations: n, nominees: Map.get(open_counts, id, nominees)}}
    end)
  end

  def results_visible?(%Season{} = season, admin?) do
    admin? or
      case season.results_visibility do
        "live" -> true
        "after_close" -> season.status in ["closed", "published"]
        "published" -> season.status == "published"
        _ -> false
      end
  end
end
