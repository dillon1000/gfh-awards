defmodule AwardsWeb.MemberController do
  use AwardsWeb, :controller

  import Ecto.Query
  alias Awards.{Members, Repo, Seasons, Tally, Voting}
  alias Awards.Seasons.{Award, Ballot, Nomination, Season}
  alias AwardsWeb.Serial

  action_fallback AwardsWeb.FallbackController

  def index(conn, params) do
    {members, total} = Members.search(params)
    roles = Members.roles_by_id()
    json(conn, %{members: Enum.map(members, &Serial.member(&1, roles)), total: total})
  end

  def show(conn, %{"id" => id}) do
    with %{} = member <- Members.get(id) do
      roles = Members.roles_by_id()

      noms =
        from(n in Nomination,
          join: a in Award,
          on: a.id == n.award_id,
          join: s in Season,
          on: s.id == a.season_id,
          where: n.nominee_id == ^id and n.source == "member" and s.status != "draft",
          group_by: a.id,
          select: {a, count(n.id)}
        )
        |> Repo.all()

      votes = from(b in Ballot, where: b.voter_id == ^id) |> Repo.aggregate(:count)
      wins = wins(id, conn.assigns.is_admin)

      json(conn, %{
        member: Serial.member(member, roles),
        stats: %{
          nominations_received: noms |> Enum.map(&elem(&1, 1)) |> Enum.sum(),
          awards_won: length(wins),
          votes_cast: votes
        },
        wins:
          Enum.map(wins, fn {a, s} ->
            %{award: Serial.award(a, nil), season: Serial.season(s, nil)}
          end),
        nominations: Enum.map(noms, fn {a, c} -> %{award: Serial.award(a, nil), count: c} end)
      })
    end
  end

  def roles(conn, _params) do
    counts = Members.role_member_counts()

    json(conn, %{
      roles:
        Enum.map(
          Members.roles(),
          &%{
            id: &1.id,
            name: &1.name,
            color: &1.color,
            position: &1.position,
            member_count: Map.get(counts, &1.id, 0)
          }
        )
    })
  end

  defp wins(member_id, admin?) do
    from(a in Award,
      join: s in Season,
      on: s.id == a.season_id,
      where: s.status in ["closed", "published"] and a.method != "text",
      select: {a, s}
    )
    |> Repo.all()
    |> Enum.filter(fn {a, s} ->
      Seasons.results_visible?(s, admin?) and
        member_id in Tally.count(a, Voting.ballots(a)).winners
    end)
  end
end
