defmodule Awards.Members.SyncRun do
  use Ecto.Schema

  schema "sync_runs" do
    field :started_at, :utc_datetime_usec
    field :finished_at, :utc_datetime_usec
    field :status, :string, default: "running"
    field :trigger, :string, default: "cron"
    field :members_seen, :integer, default: 0
    field :joins, :integer, default: 0
    field :leaves, :integer, default: 0
    field :changes, :integer, default: 0
    field :error, :string
  end
end
