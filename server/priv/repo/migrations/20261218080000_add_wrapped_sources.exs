defmodule Awards.Repo.Migrations.AddWrappedSources do
  use Ecto.Migration

  def change do
    create table(:bot_reactions, primary_key: false) do
      add :message_id, :string, null: false
      add :user_id, :string, null: false
      add :emoji, :string, null: false
      add :reacted_at, :utc_datetime
    end

    create unique_index(:bot_reactions, [:message_id, :user_id, :emoji])
    create index(:bot_reactions, [:user_id])

    create table(:bot_member_stats, primary_key: false) do
      add :user_id, :string, primary_key: true
      add :data, :map, null: false, default: %{}
    end

    create table(:bot_sources, primary_key: false) do
      add :name, :string, primary_key: true
      add :starts_at, :utc_datetime
      add :ends_at, :utc_datetime
    end
  end
end
