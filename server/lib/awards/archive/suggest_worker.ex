defmodule Awards.Archive.SuggestWorker do
  @moduledoc "Recomputes a season's suggested messages after its message awards change."
  use Oban.Worker, queue: :default, max_attempts: 2, unique: [period: 30, keys: [:season_id]]

  @impl true
  def perform(%Oban.Job{args: %{"season_id" => season_id}}) do
    Awards.Archive.suggest_season(season_id)
  end

  def enqueue(season_id), do: %{season_id: season_id} |> new() |> Oban.insert()
end
