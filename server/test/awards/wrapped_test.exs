defmodule Awards.WrappedTest do
  use Awards.DataCase, async: false

  alias Awards.{Embeddings, Messages, Wrapped}

  setup do
    :persistent_term.erase({Messages, :channels})
    Wrapped.init()
    :ets.delete_all_objects(Wrapped)

    Req.Test.stub(Awards.Discord, fn conn ->
      Req.Test.json(conn, [
        %{
          "id" => "10",
          "type" => 0,
          "name" => "general",
          "position" => 0,
          "permission_overwrites" => []
        }
      ])
    end)

    messages = [
      {"1", "10", "1", "2026-03-01T15:00:00Z", "the cheese vote passed", "c1", ["cancellable"]},
      {"2", "10", "2", "2026-03-01T15:01:00Z", "no it did not", "c1", []},
      {"3", "10", "1", "2026-03-02T18:00:00Z", "afternoon cheese thoughts", "c2", []},
      {"4", "11", "1", "2026-03-02T05:00:00Z", "staff only secret", "c3", ["cancellable"]},
      {"5", "10", "1", "2025-06-01T12:00:00Z", "last year", "c4", []}
    ]

    for {id, perm, author, at, text, conv, labels} <- messages do
      Repo.query!(
        """
        INSERT INTO archive_messages (id, channel_id, permission_channel_id, channel_name, author_id, author_name,
          sent_at, text, labels, scores, conversation_id, embedding)
        VALUES ($1, $2, $2, 'general', $3, 'x', $4::text::timestamptz, $5, $6, '{}', $7, $8::text::halfvec)
        """,
        [id, perm, author, at, text, labels, conv, Embeddings.literal(List.duplicate(0.0, 1024))]
      )
    end

    Repo.query!(
      "INSERT INTO bot_reactions (message_id, user_id, emoji, reacted_at) VALUES ('1', '2', '😭', '2026-03-01T16:00:00Z'), ('4', '2', '🔥', '2026-03-02T06:00:00Z')"
    )

    :ok
  end

  test "a member's year counts only that year and the channels the viewer can read" do
    me = Wrapped.member("1", 2026, ["10"])
    assert me.messages == 2
    assert me.rank == 1 and me.authors == 2
    assert [%{name: "general", count: 2}] = me.channels
    assert [%{id: "2", conversations: 1}] = me.people
    assert me.labels.counts == %{"cancellable" => 1}
    assert me.labels.worst.id == "1"
    assert me.reactions.received == 1
    assert me.streak.days == 2

    server = Wrapped.server(2026, ["10"])
    assert server.messages == 3
    assert [%{message: %{id: "1"}, count: 1}] = server.reacted
    assert Enum.sum(server.months) == 3
  end
end
