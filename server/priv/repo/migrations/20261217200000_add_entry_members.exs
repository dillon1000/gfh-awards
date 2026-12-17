defmodule Awards.Repo.Migrations.AddEntryMembers do
  use Ecto.Migration

  def change do
    alter table(:award_entries) do
      add :member_ids, {:array, :string}, null: false, default: []
    end

    create index(:award_entries, [:member_ids], using: :gin)
  end
end
