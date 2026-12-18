defmodule Awards.RerankTest do
  use ExUnit.Case, async: false

  alias Awards.Rerank

  @messages [
    %{
      "id" => "1",
      "content" => "the cheese is gone",
      "author" => %{"display_name" => "Mags"},
      "channel_name" => "general"
    },
    %{
      "id" => "2",
      "content" => "",
      "attachments" => [%{"filename" => "cheese.png"}],
      "poll" => %{"question" => "Best cheese?", "answers" => ["Brie", "Gouda"]}
    }
  ]

  setup do
    before = Application.get_env(:awards, :rerank, [])
    on_exit(fn -> Application.put_env(:awards, :rerank, before) end)
    %{before: before}
  end

  defp key(before),
    do: Application.put_env(:awards, :rerank, Keyword.put(before, :api_key, "test"))

  test "documents carry who, where and what" do
    assert Rerank.document(hd(@messages)) == "From: Mags\nIn: #general\nthe cheese is gone"

    assert Rerank.document(List.last(@messages)) =~
             "Attachment: cheese.png\nPoll: Best cheese? (Brie, Gouda)"
  end

  test "without a key it says so, and an empty query keeps the order", %{before: before} do
    Application.put_env(:awards, :rerank, Keyword.put(before, :api_key, nil))
    assert {:error, :unavailable, _} = Rerank.messages("cheese", @messages)
    assert {:ok, [%{id: "1"}, %{id: "2"}]} = Rerank.messages("  ", @messages)
  end

  test "orders by Cohere's results", %{before: before} do
    key(before)

    Req.Test.stub(Rerank, fn conn ->
      {:ok, body, conn} = Plug.Conn.read_body(conn)
      assert %{"query" => "cheese", "documents" => [_, _], "top_n" => 2} = Jason.decode!(body)

      Req.Test.json(conn, %{
        "results" => [
          %{"index" => 1, "relevance_score" => 0.9},
          %{"index" => 0, "relevance_score" => 0.2}
        ]
      })
    end)

    assert {:ok, [%{id: "2", score: 0.9}, %{id: "1", score: 0.2}]} =
             Rerank.messages("cheese", @messages)
  end

  test "rate limits come back as rate_limited", %{before: before} do
    key(before)
    Req.Test.stub(Rerank, &Plug.Conn.send_resp(&1, 429, "slow down"))
    assert {:error, :rate_limited, _} = Rerank.messages("cheese", @messages)
  end
end
