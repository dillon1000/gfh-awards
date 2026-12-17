defmodule Awards.Repo.Migrations.AddEntryMessages do
  use Ecto.Migration

  def change do
    alter table(:award_entries) do
      add :message_id, :string
      add :message, :map
    end

    create unique_index(:award_entries, [:award_id, :message_id], where: "message_id IS NOT NULL")
  end
end
