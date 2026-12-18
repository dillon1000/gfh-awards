defmodule AwardsWeb.Serial do
  @moduledoc "Turns domain structs into the JSON shapes in docs/api.md."

  alias Awards.Members.Member

  def member(nil, _roles), do: nil

  def member(%Member{} = m, roles) do
    %{
      id: m.id,
      username: m.username,
      display_name: Member.display_name(m),
      avatar_url: Member.avatar_url(m),
      roles:
        m.role_ids
        |> Enum.map(&roles[&1])
        |> Enum.reject(&(is_nil(&1) or not is_nil(&1.deleted_at)))
        |> Enum.sort_by(&(-&1.position))
        |> Enum.map(&role/1),
      joined_at: m.joined_at,
      is_bot: m.is_bot,
      in_guild: m.in_guild
    }
  end

  def role(r), do: %{id: r.id, name: r.name, color: r.color}

  def user(user, member, roles) do
    base =
      member(member, roles) ||
        %{
          id: user.id,
          username: user.username,
          display_name: user.global_name || user.username,
          avatar_url:
            user.avatar &&
              "https://cdn.discordapp.com/avatars/#{user.id}/#{user.avatar}.png?size=128",
          roles: [],
          joined_at: nil,
          is_bot: false,
          in_guild: false
        }

    base
  end

  def season(s, stats) do
    %{
      id: s.id,
      slug: s.slug,
      title: s.title,
      description: s.description,
      status: s.status,
      banner_emoji: s.banner_emoji,
      results_visibility: s.results_visibility,
      nominations_open_at: s.nominations_open_at,
      nominations_close_at: s.nominations_close_at,
      voting_open_at: s.voting_open_at,
      voting_close_at: s.voting_close_at,
      stats: stats || %{awards: 0, voters: 0, ballots: 0, nominations: 0}
    }
  end

  def award(a, stats, me \\ nil, admin \\ false) do
    base = %{
      id: a.id,
      season_id: a.season_id,
      slug: a.slug,
      title: a.title,
      description: a.description,
      emoji: a.emoji,
      position: a.position,
      method: a.method,
      ranked_mode: a.ranked_mode,
      max_choices: a.max_choices,
      score_max: a.score_max,
      tiers: Awards.Seasons.Award.tiers(a),
      text_max_length: a.text_max_length,
      nominee_type: a.nominee_type,
      nominee_source: a.nominee_source,
      min_nominations: a.min_nominations,
      nominations_per_voter: a.nominations_per_voter,
      allow_self_vote: a.allow_self_vote,
      allow_self_nomination: a.allow_self_nomination,
      stats: stats || %{nominees: 0, ballots: 0, nominations: 0}
    }

    base =
      if admin, do: Map.put(base, :search_description, a.search_description || ""), else: base

    if me, do: Map.put(base, :me, me), else: base
  end

  def me(status, ballot, my_noms) do
    status
    |> Map.take([:can_vote, :can_nominate, :can_add_entry, :reasons, :weight])
    |> Map.merge(%{ballot: ballot(ballot), my_nominations: my_noms})
  end

  def ballot(nil), do: nil

  def ballot(b) do
    %{
      award_id: b.award_id,
      choices:
        Enum.map(
          b.choices,
          &%{
            nominee_id: &1["nominee_id"],
            rank: &1["rank"],
            score: &1["score"],
            tier: &1["tier"],
            text: &1["text"]
          }
        ),
      weight: b.weight,
      updated_at: b.updated_at
    }
  end

  def rule(r) do
    %{
      id: r.id,
      scope: if(r.award_id, do: "award", else: "season"),
      season_id: r.season_id,
      award_id: r.award_id,
      kind: r.kind,
      name: r.name,
      expression: r.expression,
      message: r.message,
      enabled: r.enabled,
      position: r.position
    }
  end

  def entry(%Awards.Seasons.Entry{} = e, members, roles) do
    %{
      id: e.id,
      text: e.text,
      created_by: member(members[e.created_by], roles),
      created_at: e.inserted_at,
      hidden: e.hidden,
      members:
        e.member_ids
        |> Enum.map(&members[&1])
        |> Enum.reject(&is_nil/1)
        |> Enum.map(&member(&1, roles)),
      message: e.message
    }
  end

  @doc "id, kind, member and entry fields shared by nominees and standings."
  def subject(id, nominee, members, roles) do
    case nominee do
      %Awards.Seasons.Entry{} = e ->
        %{id: id, kind: "entry", member: nil, entry: entry(e, members, roles)}

      m ->
        %{id: id, kind: "member", member: member(m, roles), entry: nil}
    end
  end

  def nominee(n, members, roles) do
    n.id
    |> subject(n.nominee, members, roles)
    |> Map.merge(%{
      nominations: n.nominations,
      eligible: n.eligible,
      ineligible_reason: n.ineligible_reason,
      reasons: Enum.map(n.reasons, &%{by: member(&1.by, roles), text: &1.text, at: &1.at})
    })
  end

  def errors(%Ecto.Changeset{} = cs) do
    Ecto.Changeset.traverse_errors(cs, fn {msg, opts} ->
      Enum.reduce(opts, msg, fn {k, v}, acc ->
        String.replace(acc, "%{#{k}}", fn _ ->
          to_string(if is_list(v), do: inspect(v), else: v)
        end)
      end)
    end)
  end
end
