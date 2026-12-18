defmodule Awards.ExpandTest do
  use ExUnit.Case, async: false

  alias Awards.Expand

  setup do
    before = Application.get_env(:awards, :embeddings, [])
    Application.put_env(:awards, :embeddings, Keyword.put(before, :api_key, "test"))
    on_exit(fn -> Application.put_env(:awards, :embeddings, before) end)
  end

  test "reads phrases and examples from the model's JSON" do
    Req.Test.stub(Expand, fn conn ->
      {:ok, body, conn} = Plug.Conn.read_body(conn)
      body = Jason.decode!(body)
      assert body["provider"]["data_collection"] == "deny"
      assert List.last(body["messages"])["content"] == "Best food take"

      content =
        ~s(```json\n{"phrases": ["pineapple pizza", " ", 3], "examples": ["ketchup on steak is fine"]}\n```)

      Req.Test.json(conn, %{"choices" => [%{"message" => %{"content" => content}}]})
    end)

    assert {:ok, %{phrases: ["pineapple pizza"], examples: ["ketchup on steak is fine"]}} =
             Expand.award("Best food take")
  end

  test "fails cleanly when the model does" do
    Req.Test.stub(Expand, &Plug.Conn.send_resp(&1, 500, "nope"))
    assert {:error, :unavailable, _} = Expand.award("Best food take")
  end
end
