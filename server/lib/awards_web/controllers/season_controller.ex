defmodule AwardsWeb.SeasonController do
  use AwardsWeb, :controller

  alias Awards.{Seasons, Voting}
  alias AwardsWeb.{Results, Serial}

  action_fallback AwardsWeb.FallbackController

  def index(conn, _params) do
    seasons = Seasons.list_seasons(conn.assigns.is_admin)
    stats = Seasons.season_stats(Enum.map(seasons, & &1.id))
    json(conn, %{seasons: Enum.map(seasons, &Serial.season(&1, stats[&1.id]))})
  end

  def show(conn, %{"slug" => slug}) do
    with %{} = season <- visible(conn, slug) do
      awards = Seasons.awards(season.id)
      stats = Seasons.award_stats(Enum.map(awards, & &1.id))
      user_id = conn.assigns.user && conn.assigns.user.id

      json(conn, %{
        season: Serial.season(season, Seasons.season_stats([season.id])[season.id]),
        awards:
          Enum.map(
            awards,
            &Serial.award(&1, stats[&1.id], me(&1, user_id), conn.assigns.is_admin)
          ),
        rules: season.id |> Seasons.rules_for() |> Enum.map(&Serial.rule/1)
      })
    end
  end

  def results(conn, %{"slug" => slug}) do
    with %{} = season <- visible(conn, slug) do
      roles = Awards.Members.roles_by_id()

      json(conn, %{
        results:
          season.id
          |> Seasons.awards()
          |> Enum.map(&Results.build(&1, season, conn.assigns.is_admin, roles))
      })
    end
  end

  defp visible(conn, slug) do
    case Seasons.get_season_by_slug(slug) do
      %{status: "draft"} = s -> if conn.assigns.is_admin, do: s, else: nil
      s -> s
    end
  end

  def me(_award, nil), do: nil

  def me(award, user_id) do
    scope = Voting.scope(award)

    Serial.me(
      Voting.status(user_id, scope),
      Voting.my_ballot(award.id, user_id),
      Voting.my_nominations(award.id, user_id)
    )
  end
end
