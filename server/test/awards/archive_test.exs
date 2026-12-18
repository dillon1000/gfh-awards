defmodule Awards.ArchiveTest do
  use Awards.DataCase, async: false

  alias Awards.{Archive, Embeddings}

  # A unit vector along one axis, as pgvector text.
  defp axis(i, weight \\ 1.0) do
    for(j <- 0..1023, do: if(j == i, do: weight, else: 0.0))
  end

  defp insert(id, perm, text, vector, labels \\ []) do
    Repo.query!(
      """
      INSERT INTO archive_messages (id, channel_id, permission_channel_id, channel_name, author_id, author_name,
        sent_at, text, labels, scores, embedding)
      VALUES ($1, $2, $2, '#general', '9', 'Mags', now(), $3, $4, $5, $6::text::halfvec)
      """,
      [
        id,
        perm,
        text,
        labels,
        Map.new(labels, &{"score_" <> &1, 0.9}),
        Embeddings.literal(vector)
      ]
    )
  end

  setup do
    before = Application.get_env(:awards, :embeddings, [])
    Application.put_env(:awards, :embeddings, Keyword.put(before, :api_key, "test"))
    on_exit(fn -> Application.put_env(:awards, :embeddings, before) end)
    Embeddings.init()
    :ets.delete_all_objects(Embeddings)

    Req.Test.stub(Embeddings, fn conn ->
      {:ok, body, conn} = Plug.Conn.read_body(conn)
      assert Jason.decode!(body)["input"] =~ "Instruct: Given a search query"
      Req.Test.json(conn, %{"data" => [%{"embedding" => axis(0)}]})
    end)

    insert("1", "100", "the cheese vote passed", axis(0))
    insert("2", "100", "unrelated chatter about cars", axis(1))
    insert("3", "200", "the secret cheese vote", axis(0))
    :ok
  end

  defp scope(perms),
    do: %{
      perms: perms,
      picked: [],
      authors: [],
      mentions: [],
      after: nil,
      before: nil,
      labels: [],
      unlabels: []
    }

  test "ranks by meaning and keywords, only in channels the member can read" do
    assert {:ok, ["1" | rest]} = Archive.rank("cheese vote", scope(["100"]))
    refute "3" in rest
    assert {:ok, ids} = Archive.rank("cheese vote", scope(["100", "200"]))
    assert "1" in ids and "3" in ids
  end

  test "labels a phrase asks for" do
    assert Archive.asked_labels("Most cancellable message") == ["cancellable"]
    assert Archive.asked_labels("Funniest message") == []
  end
end
