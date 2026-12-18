defmodule Awards.Repo.Migrations.AddWrappedReplies do
  use Ecto.Migration

  def change do
    create table(:bot_replies, primary_key: false) do
      add :message_id, :string, primary_key: true
      add :author_id, :string, null: false
      add :target_id, :string, null: false
      add :target_author_id, :string
      add :replied_at, :utc_datetime
    end

    create index(:bot_replies, [:author_id])
    create index(:bot_replies, [:target_author_id])

    create table(:bot_server_stats, primary_key: false) do
      add :name, :string, primary_key: true
      add :data, :map, null: false, default: %{}
    end

    create table(:wrapped_titles, primary_key: false) do
      add :user_id, :string, primary_key: true
      add :year, :integer, primary_key: true
      add :data, :map, null: false
      add :inserted_at, :utc_datetime, null: false, default: fragment("now()")
    end
  end
end
