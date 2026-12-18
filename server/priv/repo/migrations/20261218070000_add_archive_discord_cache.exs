defmodule Awards.Repo.Migrations.AddArchiveDiscordCache do
  use Ecto.Migration

  def change do
    alter table(:archive_messages) do
      add :discord, :map
      add :fetched_at, :utc_datetime
    end
  end
end
