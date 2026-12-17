defmodule AwardsWeb.InsightsController do
  use AwardsWeb, :controller

  alias Awards.{Members, Seasons}
  alias AwardsWeb.Serial

  action_fallback AwardsWeb.FallbackController

  def show(conn, params) do
    season =
      case params["season_id"] do
        nil -> conn.assigns.is_admin |> Seasons.list_seasons() |> List.first()
        id -> Seasons.get_season(id)
      end

    if is_nil(season) or (season.status == "draft" and not conn.assigns.is_admin) do
      {:error, :not_found}
    else
      roles = Members.roles_by_id()
      data = Awards.Analytics.Insights.build(season.id)
      m = &Serial.member(&1, roles)

      json(conn, %{
        data
        | top_nominees: Enum.map(data.top_nominees, &%{&1 | member: m.(&1.member)}),
          top_voters: Enum.map(data.top_voters, &%{&1 | member: m.(&1.member)}),
          voting_blocs: Enum.map(data.voting_blocs, &%{&1 | a: m.(&1.a), b: m.(&1.b)}),
          role_distribution: Enum.map(data.role_distribution, &%{&1 | role: Serial.role(&1.role)})
      })
    end
  end
end
