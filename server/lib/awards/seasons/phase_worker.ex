defmodule Awards.Seasons.PhaseWorker do
  @moduledoc "Moves seasons through their phases when the scheduled times pass."

  use Oban.Worker, queue: :default, max_attempts: 1

  import Ecto.Query
  alias Awards.Repo
  alias Awards.Seasons.Season

  @impl true
  def perform(_job) do
    now = DateTime.utc_now()

    advance(now, "nominating", "voting", fn s ->
      (s.voting_open_at && DateTime.compare(s.voting_open_at, now) != :gt) ||
        (s.nominations_close_at && is_nil(s.voting_open_at) && DateTime.compare(s.nominations_close_at, now) != :gt)
    end)

    advance(now, "voting", "closed", &(&1.voting_close_at && DateTime.compare(&1.voting_close_at, now) != :gt))
    :ok
  end

  defp advance(_now, from, to, due?) do
    Season
    |> where(status: ^from)
    |> Repo.all()
    |> Enum.filter(due?)
    |> Enum.each(fn season ->
      season |> Ecto.Changeset.change(status: to) |> Repo.update!()
      Awards.Analytics.track_server("season_phase", nil, %{season_id: season.id, from: from, to: to})
    end)
  end
end
