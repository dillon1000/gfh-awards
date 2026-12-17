defmodule Awards.Repo.Migrations.CreateCore do
  use Ecto.Migration

  def change do
    create table(:guild_roles, primary_key: false) do
      add :id, :string, primary_key: true
      add :name, :string, null: false
      add :color, :string
      add :position, :integer, null: false, default: 0
      add :permissions, :string, null: false, default: "0"
      add :managed, :boolean, null: false, default: false
      add :deleted_at, :utc_datetime_usec
      add :raw, :map
      timestamps(type: :utc_datetime_usec)
    end

    create table(:guild_members, primary_key: false) do
      add :id, :string, primary_key: true
      add :username, :string, null: false
      add :global_name, :string
      add :nick, :string
      add :avatar, :string
      add :guild_avatar, :string
      add :role_ids, {:array, :string}, null: false, default: []
      add :joined_at, :utc_datetime_usec
      add :premium_since, :utc_datetime_usec
      add :is_bot, :boolean, null: false, default: false
      add :in_guild, :boolean, null: false, default: true
      add :left_at, :utc_datetime_usec
      add :first_seen_at, :utc_datetime_usec, null: false
      add :last_synced_at, :utc_datetime_usec, null: false
      add :raw, :map
      timestamps(type: :utc_datetime_usec)
    end

    create index(:guild_members, [:in_guild])
    execute "CREATE EXTENSION IF NOT EXISTS pg_trgm", ""

    execute "CREATE INDEX guild_members_search ON guild_members USING gin ((lower(coalesce(nick,'') || ' ' || coalesce(global_name,'') || ' ' || username)) gin_trgm_ops)",
            "DROP INDEX guild_members_search"

    create table(:sync_runs) do
      add :started_at, :utc_datetime_usec, null: false
      add :finished_at, :utc_datetime_usec
      add :status, :string, null: false, default: "running"
      add :trigger, :string, null: false, default: "cron"
      add :members_seen, :integer, null: false, default: 0
      add :joins, :integer, null: false, default: 0
      add :leaves, :integer, null: false, default: 0
      add :changes, :integer, null: false, default: 0
      add :error, :text
    end

    create table(:member_changes) do
      add :member_id, :string, null: false
      add :sync_run_id, references(:sync_runs, on_delete: :nilify_all)
      add :kind, :string, null: false
      add :before, :map
      add :after, :map
      add :at, :utc_datetime_usec, null: false
    end

    create index(:member_changes, [:member_id, :at])
    create index(:member_changes, [:kind, :at])

    create table(:member_snapshots) do
      add :snapshot_date, :date, null: false
      add :member_id, :string, null: false
      add :username, :string
      add :display_name, :string
      add :role_ids, {:array, :string}, null: false, default: []
      add :premium, :boolean, null: false, default: false
      add :in_guild, :boolean, null: false, default: true
    end

    create unique_index(:member_snapshots, [:snapshot_date, :member_id])

    create table(:users, primary_key: false) do
      add :id, :string, primary_key: true
      add :username, :string, null: false
      add :global_name, :string
      add :avatar, :string
      add :locale, :string
      add :first_login_at, :utc_datetime_usec, null: false
      add :last_login_at, :utc_datetime_usec, null: false
      add :login_count, :integer, null: false, default: 0
      timestamps(type: :utc_datetime_usec)
    end

    create table(:seasons) do
      add :slug, :string, null: false
      add :title, :string, null: false
      add :description, :text, null: false, default: ""
      add :status, :string, null: false, default: "draft"
      add :banner_emoji, :string, null: false, default: "🏆"
      add :results_visibility, :string, null: false, default: "after_close"
      add :nominations_open_at, :utc_datetime_usec
      add :nominations_close_at, :utc_datetime_usec
      add :voting_open_at, :utc_datetime_usec
      add :voting_close_at, :utc_datetime_usec
      add :created_by, :string
      timestamps(type: :utc_datetime_usec)
    end

    create unique_index(:seasons, [:slug])

    create table(:awards) do
      add :season_id, references(:seasons, on_delete: :delete_all), null: false
      add :slug, :string, null: false
      add :title, :string, null: false
      add :description, :text, null: false, default: ""
      add :emoji, :string, null: false, default: "🏅"
      add :position, :integer, null: false, default: 0
      add :method, :string, null: false, default: "plurality"
      add :ranked_mode, :string, null: false, default: "irv"
      add :max_choices, :integer, null: false, default: 1
      add :score_max, :integer, null: false, default: 5
      add :tiers, {:array, :map}, null: false, default: []
      add :text_max_length, :integer, null: false, default: 200
      add :nominee_type, :string, null: false, default: "member"
      add :nominee_source, :string, null: false, default: "nominations"
      add :min_nominations, :integer, null: false, default: 1
      add :nominations_per_voter, :integer, null: false, default: 3
      add :allow_self_vote, :boolean, null: false, default: false
      add :allow_self_nomination, :boolean, null: false, default: false
      timestamps(type: :utc_datetime_usec)
    end

    create unique_index(:awards, [:season_id, :slug])

    create table(:award_entries) do
      add :award_id, references(:awards, on_delete: :delete_all), null: false
      add :text, :text, null: false
      add :normalized, :string, null: false
      add :created_by, :string
      add :hidden, :boolean, null: false, default: false
      timestamps(type: :utc_datetime_usec)
    end

    create unique_index(:award_entries, [:award_id, :normalized])

    create table(:rules) do
      add :season_id, references(:seasons, on_delete: :delete_all), null: false
      add :award_id, references(:awards, on_delete: :delete_all)
      add :kind, :string, null: false
      add :name, :string, null: false
      add :expression, :text, null: false
      add :message, :string, null: false, default: ""
      add :enabled, :boolean, null: false, default: true
      add :position, :integer, null: false, default: 0
      timestamps(type: :utc_datetime_usec)
    end

    create index(:rules, [:season_id, :award_id])

    create table(:nominations) do
      add :award_id, references(:awards, on_delete: :delete_all), null: false
      add :nominee_id, :string, null: false
      add :nominator_id, :string, null: false
      add :source, :string, null: false, default: "member"
      add :reason, :text
      timestamps(type: :utc_datetime_usec)
    end

    create unique_index(:nominations, [:award_id, :nominee_id, :nominator_id, :source])
    create index(:nominations, [:nominee_id])

    create table(:ballots) do
      add :award_id, references(:awards, on_delete: :delete_all), null: false
      add :voter_id, :string, null: false
      add :choices, {:array, :map}, null: false, default: []
      add :weight, :float, null: false, default: 1.0
      timestamps(type: :utc_datetime_usec)
    end

    create unique_index(:ballots, [:award_id, :voter_id])
    create index(:ballots, [:voter_id])

    create table(:ballot_revisions) do
      add :award_id, :bigint, null: false
      add :season_id, :bigint, null: false
      add :voter_id, :string, null: false
      add :action, :string, null: false
      add :choices, {:array, :map}, null: false, default: []
      add :weight, :float, null: false, default: 1.0
      add :at, :utc_datetime_usec, null: false
    end

    create index(:ballot_revisions, [:award_id, :at])

    create table(:events) do
      add :at, :utc_datetime_usec, null: false
      add :type, :string, null: false
      add :source, :string, null: false, default: "server"
      add :actor_id, :string
      add :session_id, :string
      add :path, :string
      add :referrer, :string
      add :user_agent, :string
      add :ip_hash, :string
      add :props, :map, null: false, default: %{}
    end

    create index(:events, [:type, :at])
    create index(:events, [:actor_id, :at])
    create index(:events, [:session_id])
  end
end
