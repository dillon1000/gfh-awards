defmodule Awards.MessagesTest do
  use Awards.DataCase, async: false

  alias Awards.{Messages, Repo, Seasons, Voting}
  alias Awards.Members.{Member, Role}
  alias Awards.Seasons.Entry

  @guild "1195421459502334032"
  @bot "1486179023351713882"

  setup do
    :persistent_term.erase({Messages, :channels})
    now = DateTime.utc_now()

    Repo.insert!(%Role{
      id: @guild,
      name: "@everyone",
      permissions: "66560"
    })

    Repo.insert!(%Role{id: "900", name: "Staff", permissions: "0"})

    for {id, name, roles, bot} <- [
          {"1", "alice", [], false},
          {"2", "bob", ["900"], false},
          {"3", "cara", [], false},
          {@bot, "gfh-bot", ["900"], true}
        ] do
      Repo.insert!(%Member{
        id: id,
        username: name,
        role_ids: roles,
        is_bot: bot,
        joined_at: now,
        first_seen_at: now,
        last_synced_at: now
      })
    end

    staff_only = [
      %{"id" => @guild, "type" => 0, "allow" => "0", "deny" => "1024"},
      %{"id" => "900", "type" => 0, "allow" => "1024", "deny" => "0"}
    ]

    channels = [
      %{
        "id" => "10",
        "type" => 0,
        "name" => "general",
        "position" => 0,
        "permission_overwrites" => []
      },
      %{
        "id" => "11",
        "type" => 0,
        "name" => "staff",
        "position" => 1,
        "permission_overwrites" => staff_only
      },
      %{
        "id" => "12",
        "type" => 4,
        "name" => "Category",
        "position" => 0,
        "permission_overwrites" => []
      }
    ]

    test_pid = self()

    Req.Test.stub(Awards.Discord, fn conn ->
      conn = Plug.Conn.fetch_query_params(conn)
      send(test_pid, {:discord, conn.request_path, conn.query_string})

      case conn.request_path do
        "/api/v10/guilds/" <> rest ->
          cond do
            String.ends_with?(rest, "/channels") -> Req.Test.json(conn, channels)
            String.ends_with?(rest, "/messages/search") -> Req.Test.json(conn, search_body())
          end

        "/api/v10/channels/10/messages/500" ->
          Req.Test.json(conn, message("500", "10", "2", "the cheese incident <@1>"))

        "/api/v10/channels/11/messages/501" ->
          Req.Test.json(conn, message("501", "11", "2", "staff secret"))

        _ ->
          conn |> Plug.Conn.put_status(404) |> Req.Test.json(%{"message" => "Unknown"})
      end
    end)

    {:ok, season} = Seasons.create_season(%{"title" => "GFH 2026", "status" => "nominating"}, "1")
    %{season: season}
  end

  defp message(id, channel, author, content) do
    %{
      "id" => id,
      "channel_id" => channel,
      "author" => %{"id" => author, "username" => "bob", "global_name" => "Bob"},
      "content" => content,
      "timestamp" => "2026-06-01T12:00:00.000000+00:00",
      "mentions" => [%{"id" => "1", "username" => "alice"}],
      "attachments" => [
        %{
          "id" => "7",
          "filename" => "SPOILER_cat.png",
          "url" => "https://cdn/x.png",
          "content_type" => "image/png"
        }
      ],
      "embeds" => [],
      "pinned" => false
    }
  end

  defp search_body do
    %{
      "total_results" => 2,
      "doing_deep_historical_index" => false,
      "messages" => [[message("500", "10", "2", "hello")], [message("501", "11", "2", "secret")]]
    }
  end

  defp search_query do
    receive do
      {:discord, "/api/v10/guilds/" <> rest, query} ->
        if String.ends_with?(rest, "/messages/search"), do: query, else: search_query()
    after
      0 -> flunk("no search request")
    end
  end

  test "members only see channels their roles and the bot can read" do
    assert Messages.readable_ids("1") == MapSet.new(["10"])
    assert Messages.readable_ids("2") == MapSet.new(["10", "11"])
    assert Messages.readable_ids("nobody") == MapSet.new()
  end

  test "search sends Discord's filters and drops results from hidden channels" do
    filters = %{
      "content" => "cheese",
      "author_id" => "2,3",
      "has" => ["image", "-link", "bogus"],
      "after" => "2026-01-01",
      "sort_by" => "relevance",
      "link_hostname" => "https://www.youtube.com/watch?v=1",
      "attachment_extension" => ".png",
      "pinned" => "false",
      "channel_id" => "10,11"
    }

    assert {:ok, result} = Messages.search("1", filters)
    query = search_query()
    params = URI.query_decoder(query) |> Enum.to_list()

    assert {"content", "cheese"} in params
    assert {"channel_id", "10"} in params
    refute {"channel_id", "11"} in params
    assert {"author_id", "2"} in params and {"author_id", "3"} in params
    assert {"has", "image"} in params and {"has", "-link"} in params
    refute {"has", "bogus"} in params
    assert {"link_hostname", "www.youtube.com"} in params
    assert {"attachment_extension", "png"} in params
    assert {"pinned", "false"} in params
    assert {"sort_by", "relevance"} in params
    assert {"min_id", Messages.date_snowflake("2026-01-01", :start)} in params

    assert [%{id: "500", channel_name: "general", attachments: [%{spoiler: true}]}] =
             result.messages

    assert result.total == 2
  end

  test "message awards take messages, block the author and link them for rules", %{season: season} do
    {:ok, award} =
      Seasons.create_award(season, %{"title" => "Best message", "nominee_type" => "message"})

    assert {:error, :invalid, _} = Voting.nominate("1", award, %{"text" => "a write-in"})

    assert {:error, :forbidden, _} =
             Voting.nominate("1", award, %{"message_id" => "501", "channel_id" => "11"})

    assert {:error, :ineligible, "You can't nominate your own message."} =
             Voting.nominate("2", award, %{"message_id" => "500", "channel_id" => "10"})

    assert {:ok, n} = Voting.nominate("1", award, %{"message_id" => "500", "channel_id" => "10"})
    entry = Repo.get_by!(Entry, award_id: award.id, message_id: "500")
    assert n.nominee_id == Entry.nominee_id(entry)
    assert entry.member_ids == ["2"]
    assert entry.text == "the cheese incident @alice"
    assert entry.message["mentions"] == %{"1" => "alice"}

    assert {:ok, _} = Voting.nominate("3", award, %{"message_id" => "500", "channel_id" => "10"})
    assert Repo.aggregate(Entry, :count) == 1

    {:ok, _} = Seasons.update_season(season, %{"status" => "voting"})

    assert {:error, :ineligible, "You can't vote for your own message."} =
             Voting.cast("2", award, [%{"nominee_id" => n.nominee_id}])

    assert {:ok, _} = Voting.cast("3", award, [%{"nominee_id" => n.nominee_id}])
  end

  test "date filters turn into snowflakes" do
    assert Messages.date_snowflake("2015-01-01", :start) == "0"
    {n, ""} = Integer.parse(Messages.date_snowflake("2026-01-01T00:00:00Z", :start))
    assert Awards.Rules.Context.created_at(Integer.to_string(n)) == ~U[2026-01-01 00:00:00.000Z]
    assert Messages.date_snowflake("nope", :start) == nil
  end
end
