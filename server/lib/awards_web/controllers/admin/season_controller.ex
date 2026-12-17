defmodule AwardsWeb.Admin.SeasonController do
  use AwardsWeb, :controller

  alias Awards.{Analytics, Seasons}
  alias AwardsWeb.Serial

  action_fallback AwardsWeb.FallbackController

  def create(conn, params) do
    with {:ok, season} <- Seasons.create_season(params, conn.assigns.user.id) do
      Analytics.track_server("season_created", conn.assigns.user.id, %{season_id: season.id})
      conn |> put_status(201) |> json(%{season: Serial.season(season, nil)})
    end
  end

  def update(conn, %{"id" => id} = params) do
    with %{} = season <- Seasons.get_season(id),
         {:ok, season} <- Seasons.update_season(season, Map.drop(params, ["id"])) do
      Analytics.track_server("season_updated", conn.assigns.user.id, %{season_id: season.id, fields: Map.keys(params) -- ["id"]})
      json(conn, %{season: Serial.season(season, Seasons.season_stats([season.id])[season.id])})
    end
  end

  def delete(conn, %{"id" => id}) do
    with %{} = season <- Seasons.get_season(id),
         {:ok, _} <- Seasons.delete_season(season) do
      Analytics.track_server("season_deleted", conn.assigns.user.id, %{season_id: season.id, slug: season.slug})
      send_resp(conn, 204, "")
    end
  end
end
