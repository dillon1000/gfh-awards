defmodule Awards.WhoSaidItTest do
  use Awards.DataCase, async: false

  alias Awards.{Embeddings, Repo, Seasons, Unlock, Voting, WhoSaidIt}
  alias Awards.Members.Member

  setup do
    Application.put_env(:awards, :who_said_it_min_messages, 2)
    on_exit(fn -> Application.delete_env(:awards, :who_said_it_min_messages) end)
    WhoSaidIt.init()
    Unlock.init()
    :ets.delete_all_objects(WhoSaidIt)
    :ets.delete_all_objects(Unlock)
    now = DateTime.utc_now()

    for id <- ~w(1 2 3 4 5 6) do
      Repo.insert!(%Member{
        id: id,
        username: "u#{id}",
        joined_at: now,
        first_seen_at: now,
        last_synced_at: now,
        in_guild: id != "6"
      })
    end

    hot = %{"score_cancellable" => 0.95}

    messages =
      [
        {"m1", "10", "1", "i would simply commit crimes", hot},
        {"m2", "11", "1", "secret channel crimes here", hot},
        {"m3", "10", "6", "someone who left the server", hot},
        {"m4", "10", "2", "a perfectly normal message", %{}},
        {"m5", "10", "1", "quoting someone horrible here", Map.put(hot, "score_quoting", 0.9)}
      ] ++
        for(
          author <- ~w(1 2 3 4 5 6),
          i <- 1..2,
          do: {"f#{author}#{i}", "10", author, "filler message", %{}}
        )

    for {id, perm, author, text, scores} <- messages do
      Repo.query!(
        """
        INSERT INTO archive_messages (id, channel_id, permission_channel_id, channel_name, author_id, author_name,
          sent_at, text, labels, scores, embedding)
        VALUES ($1, $2, $2, 'general', $3, 'x', '2026-05-01T12:00:00Z', $4, '{}', $5, $6::text::halfvec)
        """,
        [id, perm, author, text, scores, Embeddings.literal(List.duplicate(0.0, 1024))]
      )
    end

    :ok
  end

  test "rounds use only readable, confident messages from regulars, with regulars as decoys" do
    round = WhoSaidIt.round("2", ["10"])
    assert round.id == "m1"
    assert length(round.options) == 4
    assert "1" in round.options
    refute "6" in round.options
    refute Map.has_key?(round, :answer)

    assert WhoSaidIt.round("2", ["10"], ["m1"]) == nil
    assert WhoSaidIt.round("2", ["99"]) == nil

    assert {:ok, %{correct: true, answer: "1"}} = WhoSaidIt.guess("2", round.token, "1")
    assert {:ok, %{correct: false}} = WhoSaidIt.guess("2", round.token, "3")
    assert {:error, :invalid} = WhoSaidIt.guess("3", round.token, "1")
  end

  test "unlocking takes most of the season's awards" do
    assert Unlock.progress("1").unlocked
    {:ok, season} = Seasons.create_season(%{"title" => "GFH 2026", "status" => "voting"}, "1")

    awards =
      for i <- 1..4 do
        {:ok, a} =
          Seasons.create_award(season, %{
            "title" => "Award #{i}",
            "nominee_source" => "any_member"
          })

        a
      end

    assert %{unlocked: false, voted: 0, needed: 3, total: 4} = Unlock.progress("1")

    for a <- Enum.take(awards, 3), do: {:ok, _} = Voting.cast("1", a, [%{"nominee_id" => "2"}])

    assert %{unlocked: true, voted: 3} = Unlock.progress("1")
  end
end
