defmodule AwardsWeb.Admin.AwardController do
  use AwardsWeb, :controller

  alias Awards.{Analytics, Seasons, Voting}
  alias AwardsWeb.Serial

  action_fallback AwardsWeb.FallbackController

  @suggest_fields [:title, :description, :search_description, :nominee_type]

  def create(conn, %{"id" => season_id} = params) do
    with %{} = season <- Seasons.get_season(season_id),
         {:ok, award} <- Seasons.create_award(season, Map.drop(params, ["id"])) do
      Analytics.track_server("award_created", conn.assigns.user.id, %{
        award_id: award.id,
        method: award.method
      })

      suggest(award)
      conn |> put_status(201) |> json(%{award: Serial.award(award, nil, nil, true)})
    end
  end

  def update(conn, %{"id" => id} = params) do
    with %{} = award <- Seasons.get_award(id),
         {:ok, updated} <- Seasons.update_award(award, Map.drop(params, ["id", "season_id"])) do
      if Map.take(updated, @suggest_fields) != Map.take(award, @suggest_fields),
        do: suggest(updated)

      json(conn, %{
        award: Serial.award(updated, Seasons.award_stats([updated.id])[updated.id], nil, true)
      })
    end
  end

  @doc "Recomputes the season's suggested messages."
  def suggest_season(conn, %{"id" => season_id}) do
    with %{} = season <- Seasons.get_season(season_id),
         {:ok, _} <- Awards.Archive.SuggestWorker.enqueue(season.id) do
      send_resp(conn, 202, "")
    end
  end

  defp suggest(%{nominee_type: "message", season_id: id}),
    do: Awards.Archive.SuggestWorker.enqueue(id)

  defp suggest(_), do: :ok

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

  def hide_entry(conn, %{"id" => id}), do: change_entry(conn, id, &Voting.hide_entry/2)
  def restore_entry(conn, %{"id" => id}), do: change_entry(conn, id, &Voting.restore_entry/2)

  defp change_entry(conn, id, fun) do
    with {n, ""} <- Integer.parse(id),
         :ok <- fun.(n, conn.assigns.user.id) do
      send_resp(conn, 204, "")
    else
      :error -> {:error, :not_found}
      {_, _} -> {:error, :not_found}
      other -> other
    end
  end

  def hidden_entries(conn, %{"id" => id}) do
    with {n, ""} <- Integer.parse(id) do
      entries = Voting.hidden_entries(n)
      ids = entries |> Enum.flat_map(&[&1.created_by | &1.member_ids]) |> Enum.reject(&is_nil/1)
      members = Awards.Members.by_ids(ids)
      roles = Awards.Members.roles_by_id()
      json(conn, %{entries: Enum.map(entries, &Serial.entry(&1, members, roles))})
    else
      _ -> {:error, :not_found}
    end
  end
end
