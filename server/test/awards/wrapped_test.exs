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

  test "the year is laid out day by day and month by month" do
    me = Wrapped.member("1", 2026, ["10"])
    assert length(me.daily) == 365 and Enum.sum(me.daily) == 2
    assert Enum.at(me.daily, 59) == 1

    march = Enum.at(me.eras.months, 2)
    assert %{month: 3, count: 2, mix: [2, 0], home: %{name: "general"}} = march
    assert [%{name: "general"}] = me.eras.channels
    assert Enum.at(me.eras.months, 0).count == 0

    server = Wrapped.server(2026, ["10"])
    assert Enum.sum(server.daily) == 3
    assert Enum.at(server.eras.months, 2).count == 3
  end

  test "conversations: who broke the silence, who had the last word, and the biggest of the year" do
    said = fn id, channel, author, at ->
      Repo.query!(
        """
        INSERT INTO archive_messages (id, channel_id, permission_channel_id, channel_name, author_id, author_name,
          sent_at, text, labels, scores, embedding)
        VALUES ($1, $2, $2, 'general', $3, 'x', $4::text::timestamptz, 'and another thing', '{}', '{}', $5::text::halfvec)
        """,
        [id, channel, author, at, Embeddings.literal(List.duplicate(0.0, 1024))]
      )
    end

    for {author, i} <- Enum.with_index(["2", "1", "2", "1", "2", "1"]),
        do: said.("2#{i}", "10", author, "2026-05-01T12:0#{i}:00Z")

    for i <- 0..6, do: said.("3#{i}", "11", "1", "2026-05-02T12:0#{i}:00Z")
    said.("40", "11", "2", "2026-05-02T12:08:00Z")

    me = Wrapped.member("1", 2026, ["10"])
    assert %{opened: 0, closed: 1, of: 1} = me.sparks

    other = Wrapped.member("2", 2026, ["10"])

    assert %{opened: 1, closed: 0, rank: 1, best: %{message: %{id: "20"}, messages: 6, people: 2}} =
             other.sparks

    server = Wrapped.server(2026, ["10"])
    assert server.conversations == 1
    assert [%{message: %{id: "20"}, messages: 6}] = server.nights
    assert [%{id: "2", count: 1}] = server.openers
    assert [%{id: "1", count: 1}] = server.closers

    # A conversation in a channel the viewer can't read stays out of sight.
    assert Wrapped.server(2026, ["10", "11"]).conversations == 2
  end

  test "replies count both ways, only where the viewer can read" do
    Repo.query!("""
    INSERT INTO bot_replies (message_id, author_id, target_id, target_author_id, replied_at) VALUES
      ('2', '2', '1', '1', '2026-03-01T15:01:00Z'), ('3', '1', '2', '2', '2026-03-02T18:00:00Z'),
      ('4', '1', '2', '2', '2026-03-02T05:00:00Z')
    """)

    me = Wrapped.member("1", 2026, ["10"])
    assert %{sent: 1, received: 1, people: [%{id: "2", to: 1, from: 1}], top: nil} = me.replies

    server = Wrapped.server(2026, ["10"])
    assert %{total: 2, links: [%{a: "1", b: "2", ab: 1, ba: 1, count: 2}]} = server.replies
    assert Wrapped.server(2026, ["10", "11"]).replies.total == 3
  end

  test "a twin is whoever writes most like you" do
    before = Application.get_env(:awards, :wrapped, [])
    Application.put_env(:awards, :wrapped, voice_min: 1)
    on_exit(fn -> Application.put_env(:awards, :wrapped, before) end)

    toward = fn a, b -> Embeddings.literal([a, b | List.duplicate(0.0, 1022)]) end

    people = [
      {"a", toward.(1.0, 0.0), "the first of three long enough messages to count as mine"},
      {"b", toward.(0.9, 0.3), "a second voice that sounds a lot like the first one does"},
      {"c", toward.(0.0, 1.0), "someone else entirely who talks about other things all day"},
      {"d", toward.(-1.0, 0.2), "and one more who could not be further from the first voice"}
    ]

    for {author, embedding, text} <- people do
      Repo.query!(
        """
        INSERT INTO archive_messages (id, channel_id, permission_channel_id, channel_name, author_id, author_name,
          sent_at, text, labels, scores, embedding)
        VALUES ($1, '12', '12', 'voices', $1, 'x', '2026-06-01T12:00:00Z', $2, '{}', '{}', $3::text::halfvec)
        """,
        [author, text, embedding]
      )
    end

    me = Wrapped.member("a", 2026, ["12"])
    assert %{id: "b", far: %{id: "d"}, of: 4, own: %{id: "a"}} = me.twin
    assert me.twin.match > me.twin.far.match
    assert ["b", "c", "d"] = Enum.map(me.twin.around, & &1.id)

    voices = Wrapped.server(2026, ["12"]).voices
    assert %{a: "a", b: "b"} = voices.pair
    assert length(voices.people) == 4
    assert Enum.all?(voices.people, &(abs(&1.x) <= 1 and abs(&1.y) <= 1))
  end

  test "a title is written once by the model, without letting providers keep the messages" do
    before = Application.get_env(:awards, :embeddings, [])
    Application.put_env(:awards, :embeddings, Keyword.put(before, :api_key, "test"))
    on_exit(fn -> Application.put_env(:awards, :embeddings, before) end)
    test = self()

    for i <- 0..59 do
      Repo.query!(
        """
        INSERT INTO archive_messages (id, channel_id, permission_channel_id, channel_name, author_id, author_name,
          sent_at, text, labels, scores, embedding)
        VALUES ($1, '10', '10', 'general', '1', 'x', '2026-04-01T12:00:00Z', 'cheese again', '{}', '{}', $2::text::halfvec)
        """,
        ["9#{i}", Embeddings.literal(List.duplicate(0.0, 1024))]
      )
    end

    Req.Test.stub(Awards.Expand, fn conn ->
      {:ok, body, conn} = Plug.Conn.read_body(conn)
      send(test, {:asked, Jason.decode!(body)})

      Req.Test.json(conn, %{
        choices: [
          %{
            message: %{
              content: ~s({"title": "THE CHEESE VOTER", "line": "You said cheese 62 times."})
            }
          }
        ]
      })
    end)

    assert Wrapped.Title.get("1", 2026) == nil
    title = Wrapped.Title.fetch("1", "Dill", 2026, ["10"])
    assert title == %{title: "The cheese voter", line: "You said cheese 62 times."}

    assert_received {:asked,
                     %{
                       "provider" => %{"data_collection" => "deny"},
                       "messages" => [_, %{"content" => brief}]
                     }}

    assert brief =~ "Name: Dill" and brief =~ "#general"
    refute brief =~ "staff only secret"

    assert Wrapped.Title.fetch("1", "Dill", 2026, ["10"]) == title
    refute_received {:asked, _}
  end

  test "no title without a model, or when it answers badly" do
    assert Wrapped.Title.fetch("1", "Dill", 2026, ["10"]) == nil
  end
end
