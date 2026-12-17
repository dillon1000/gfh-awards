defmodule AwardsWeb.Admin.AwardController do
  use AwardsWeb, :controller

  alias Awards.{Analytics, Seasons, Voting}
  alias AwardsWeb.Serial

  action_fallback AwardsWeb.FallbackController

  def create(conn, %{"id" => season_id} = params) do
    with %{} = season <- Seasons.get_season(season_id),
         {:ok, award} <- Seasons.create_award(season, Map.drop(params, ["id"])) do
      Analytics.track_server("award_created", conn.assigns.user.id, %{
        award_id: award.id,
        method: award.method
      })

      conn |> put_status(201) |> json(%{award: Serial.award(award, nil)})
    end
  end

  def update(conn, %{"id" => id} = params) do
    with %{} = award <- Seasons.get_award(id),
         {:ok, award} <- Seasons.update_award(award, Map.drop(params, ["id", "season_id"])) do
      json(conn, %{award: Serial.award(award, Seasons.award_stats([award.id])[award.id])})
    end
  end

  def delete(conn, %{"id" => id}) do
    with %{} = award <- Seasons.get_award(id),
         {:ok, _} <- Seasons.delete_award(award) do
      send_resp(conn, 204, "")
    end
  end

  def reorder(conn, %{"id" => season_id, "ids" => ids}) when is_list(ids) do
    with %{} = season <- Seasons.get_season(season_id),
         {:ok, _} <- Seasons.reorder_awards(season, ids) do
      send_resp(conn, 204, "")
    end
  end

  def reorder(_conn, _params), do: {:error, :invalid, "Send ids."}

  def add_nominee(conn, %{"id" => id} = params) do
    with %{} = award <- Seasons.get_award(id),
         {:ok, nominee_id} <-
           Voting.add_fixed_nominee(award, Map.drop(params, ["id"]), conn.assigns.user.id) do
      AwardsWeb.AwardController.render_nominee(conn, award, nominee_id)
    end
  end

  def remove_nominee(conn, %{"id" => id, "nominee_id" => nominee_id}) do
    with %{} = award <- Seasons.get_award(id),
         :ok <- Voting.remove_fixed_nominee(award, nominee_id) do
      send_resp(conn, 204, "")
    end
  end

  def set_entry_members(conn, %{"id" => id} = params) do
    with {n, ""} <- Integer.parse(id),
         {:ok, entry} <-
           Voting.set_entry_members(n, params["member_ids"] || [], conn.assigns.user.id) do
      json(conn, %{
        entry:
          Serial.entry(
            entry,
            Awards.Members.by_ids(Enum.reject([entry.created_by | entry.member_ids], &is_nil/1)),
            Awards.Members.roles_by_id()
          )
      })
    else
      :error -> {:error, :not_found}
      {_, _} -> {:error, :not_found}
      other -> other
    end
  end

  def hide_entry(conn, %{"id" => id}) do
    with {n, ""} <- Integer.parse(id),
         :ok <- Voting.hide_entry(n, conn.assigns.user.id) do
      send_resp(conn, 204, "")
    else
      :error -> {:error, :not_found}
      {_, _} -> {:error, :not_found}
      other -> other
    end
  end
end
