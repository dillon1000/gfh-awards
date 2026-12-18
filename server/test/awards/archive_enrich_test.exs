defmodule Awards.ArchiveEnrichTest do
  use Awards.DataCase, async: false

  alias Awards.{Archive, Embeddings, Messages}
  alias Awards.Members.{Member, Role}

  @guild "1195421459502334032"

  setup do
    :persistent_term.erase({Messages, :channels})
    before = Application.get_env(:awards, :discord, [])
    Application.put_env(:awards, :discord, Keyword.put(before, :bot_token, "test"))
    on_exit(fn -> Application.put_env(:awards, :discord, before) end)
    now = DateTime.utc_now()

    Repo.insert!(%Role{id: @guild, name: "@everyone", permissions: "66560"})

    Repo.insert!(%Member{
      id: "1",
      username: "alice",
      role_ids: [],
      joined_at: now,
      first_seen_at: now,
      last_synced_at: now
    })

    Repo.insert!(%Member{
      id: "1486179023351713882",
      username: "gfh-bot",
      role_ids: [],
      is_bot: true,
      joined_at: now,
      first_seen_at: now,
      last_synced_at: now
    })

    hidden = [%{"id" => @guild, "type" => 0, "allow" => "0", "deny" => "1024"}]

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
        "permission_overwrites" => hidden
      }
    ]

    test_pid = self()

    Req.Test.stub(Awards.Discord, fn conn ->
      send(test_pid, {:discord, conn.request_path})

      case conn.request_path do
        "/api/v10/guilds/" <> _ ->
          Req.Test.json(conn, channels)

        "/api/v10/channels/10/messages/500" ->
          Req.Test.json(conn, %{
            "id" => "500",
            "channel_id" => "10",
            "author" => %{"id" => "1", "username" => "alice"},
            "content" => "look at this",
            "timestamp" => "2026-06-01T12:00:00.000000+00:00",
            "mentions" => [],
            "attachments" => [
              %{
                "id" => "7",
                "filename" => "cat.png",
                "url" => "https://cdn/x.png",
                "content_type" => "image/png"
              }
            ],
            "embeds" => []
          })

        _ ->
          conn |> Plug.Conn.put_status(404) |> Req.Test.json(%{"message" => "Unknown"})
      end
    end)

    for {id, perm} <- [{"500", "10"}, {"501", "10"}, {"502", "11"}] do
      Repo.query!(
        """
        INSERT INTO archive_messages (id, channel_id, permission_channel_id, channel_name, author_id, author_name,
          sent_at, text, labels, scores, embedding)
        VALUES ($1, $2, $2, '#general', '1', 'alice', now(), 'look at this', '{}', '{}', $3::text::halfvec)
        """,
        [id, perm, Embeddings.literal(List.duplicate(0.0, 1024))]
      )
    end

    :ok
  end

  test "fills in archive results from Discord, only for messages the member can read" do
    [full, gone] = Archive.enrich("1", ["500", "501", "502"])
    assert full.id == "500" and not full.archived
    assert [%{filename: "cat.png"}] = Enum.map(full.attachments, &Map.take(&1, [:filename]))
    assert gone.id == "501" and gone.archived
    refute_received {:discord, "/api/v10/channels/11/messages/502"}
    assert_received {:discord, "/api/v10/channels/10/messages/500"}

    assert [%{archived: false}] = Archive.rows(["500"])
    Archive.enrich("1", ["500"])
    refute_received {:discord, "/api/v10/channels/10/messages/500"}
  end
end
