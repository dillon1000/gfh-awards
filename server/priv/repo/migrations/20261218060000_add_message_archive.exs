defmodule Awards.Repo.Migrations.AddMessageArchive do
  use Ecto.Migration

  def up do
    execute "CREATE EXTENSION IF NOT EXISTS vector"

    execute """
    CREATE TABLE archive_messages (
      id text PRIMARY KEY,
      channel_id text NOT NULL,
      permission_channel_id text NOT NULL,
      channel_name text,
      author_id text,
      author_name text,
      sent_at timestamptz NOT NULL,
      text text NOT NULL,
      context text,
      labels text[] NOT NULL DEFAULT '{}',
      scores jsonb NOT NULL DEFAULT '{}',
      conversation_id text,
      embedding halfvec(1024) NOT NULL,
      search tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED
    )
    """

    execute "CREATE INDEX archive_messages_permission_channel_id_index ON archive_messages (permission_channel_id)"
    execute "CREATE INDEX archive_messages_author_id_index ON archive_messages (author_id)"
    execute "CREATE INDEX archive_messages_sent_at_index ON archive_messages (sent_at)"

    execute "CREATE INDEX archive_messages_conversation_id_index ON archive_messages (conversation_id)"

    execute "CREATE INDEX archive_messages_search_index ON archive_messages USING gin (search)"
    execute "CREATE INDEX archive_messages_labels_index ON archive_messages USING gin (labels)"

    execute "CREATE INDEX archive_messages_embedding_index ON archive_messages USING hnsw (embedding halfvec_ip_ops)"

    execute """
    CREATE TABLE archive_conversations (
      id text PRIMARY KEY,
      channel_id text NOT NULL,
      permission_channel_id text NOT NULL,
      channel_name text,
      started_at timestamptz,
      ended_at timestamptz,
      message_count integer NOT NULL DEFAULT 0,
      authors text[] NOT NULL DEFAULT '{}',
      embedding halfvec(1024) NOT NULL
    )
    """

    execute "CREATE INDEX archive_conversations_permission_channel_id_index ON archive_conversations (permission_channel_id)"

    execute "CREATE INDEX archive_conversations_embedding_index ON archive_conversations USING hnsw (embedding halfvec_ip_ops)"

    alter table(:awards) do
      add :search_description, :text, null: false, default: ""
    end

    create table(:award_suggestions) do
      add :award_id, references(:awards, on_delete: :delete_all), null: false
      add :message_id, :text, null: false
      add :score, :float, null: false
      add :position, :integer, null: false
      timestamps(type: :utc_datetime_usec, updated_at: false)
    end

    create unique_index(:award_suggestions, [:award_id, :message_id])
    create index(:award_suggestions, [:message_id])
  end

  def down do
    drop table(:award_suggestions)

    alter table(:awards) do
      remove :search_description
    end

    execute "DROP TABLE archive_conversations"
    execute "DROP TABLE archive_messages"
  end
end
