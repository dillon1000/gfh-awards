defmodule Awards.Members.SyncWorker do
  use Oban.Worker, queue: :sync, max_attempts: 3, unique: [period: 60]

  @impl true
  def perform(%Oban.Job{args: args}) do
    if Awards.Discord.config(:bot_token) do
      Awards.Members.Sync.run(Map.get(args, "trigger", "cron"))
    end

    :ok
  end
end
