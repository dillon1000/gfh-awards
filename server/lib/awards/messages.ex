defmodule Awards.Messages do
  @moduledoc """
  Discord messages as nominees: search through Discord's guild message search, limited to the
  channels both the searching member and the bot can read, and snapshots of picked messages.
  """

  import Bitwise

  alias Awards.{Discord, Members}
  alias Awards.Members.Member

  @administrator 0x8
  @view_channel 0x400
  @read_history 0x10000
  @all_permissions (1 <<< 53) - 1

  @text_types [0, 2, 5, 13, 15, 16]
  @thread_types [10, 11, 12]
  @channels_ttl_ms 2 * 60 * 1000
  @refresh_after_s 6 * 3600

  @has ~w(image sound video file sticker embed link poll snapshot)
  @embed_types ~w(image video gif sound article)
  @author_types ~w(user bot webhook)
  @page 25
  @max_offset 9975

  # Channels

  @doc "The guild's channels by id, cached for a couple of minutes."
  def channels do
    key = {__MODULE__, :channels}
    now = System.monotonic_time(:millisecond)

    case :persistent_term.get(key, nil) do
      {at, value} when now - at < @channels_ttl_ms ->
        value

      cached ->
        case Discord.channels() do
          {:ok, list} when is_list(list) ->
            value = Map.new(list, &{&1["id"], &1})
            :persistent_term.put(key, {now, value})
            value

          _ ->
            if cached, do: elem(cached, 1), else: %{}
        end
    end
  end

  @doc "Text channels the member can read, sorted like Discord's sidebar, with their category names."
  def readable_channels(user_id) do
    all = channels()
    readable = readable_ids(user_id, all)

    all
    |> Map.values()
    |> Enum.filter(&(&1["id"] in readable))
    |> Enum.sort_by(fn c ->
      parent = all[c["parent_id"]]

      {(parent && parent["position"]) || -1, c["parent_id"] || "", c["type"] in [2, 13],
       c["position"] || 0, c["id"]}
    end)
    |> Enum.map(fn c ->
      parent = all[c["parent_id"]]

      %{
        id: c["id"],
        name: c["name"],
        type: kind(c["type"]),
        category: parent && parent["name"],
        nsfw: c["nsfw"] == true
      }
    end)
  end

  defp kind(0), do: "text"
  defp kind(2), do: "voice"
  defp kind(5), do: "announcement"
  defp kind(13), do: "stage"
  defp kind(15), do: "forum"
  defp kind(16), do: "media"
  defp kind(_), do: "other"

  @doc "Ids of text channels both the member and the bot can view and read the history of."
  def readable_ids(user_id, all \\ channels()) do
    roles = Members.roles_by_id()
    member = user_id && Members.get(user_id)
    bot = bot_member()

    if is_nil(member) or not member.in_guild or is_nil(bot) do
      MapSet.new()
    else
      all
      |> Map.values()
      |> Enum.filter(&(&1["type"] in @text_types))
      |> Enum.filter(&(can_read?(member, &1, roles) and can_read?(bot, &1, roles)))
      |> MapSet.new(& &1["id"])
    end
  end

  defp bot_member do
    id = Discord.config(:client_id)
    Members.get(id)
  end

  @doc "Whether a member can view a channel and read its history, from roles and overwrites."
  def can_read?(%Member{} = m, channel, roles) do
    perms = permissions(m, channel, roles)
    (perms &&& @view_channel) != 0 and (perms &&& @read_history) != 0
  end

  def permissions(%Member{} = m, channel, roles) do
    guild = Discord.config(:guild_id)
    everyone = perm(roles[guild])
    base = Enum.reduce(m.role_ids, everyone, &(&2 ||| perm(roles[&1])))

    if (base &&& @administrator) != 0 do
      @all_permissions
    else
      overwrites = channel["permission_overwrites"] || []
      by_id = Map.new(overwrites, &{&1["id"], &1})

      base
      |> apply_overwrite(by_id[guild])
      |> then(fn p ->
        {allow, deny} =
          m.role_ids
          |> Enum.map(&by_id[&1])
          |> Enum.reject(&is_nil/1)
          |> Enum.reduce({0, 0}, fn o, {a, d} ->
            {a ||| bits(o["allow"]), d ||| bits(o["deny"])}
          end)

        (p &&& bnot(deny)) ||| allow
      end)
      |> apply_overwrite(by_id[m.id])
    end
  end

  defp perm(nil), do: 0
  defp perm(%{deleted_at: deleted}) when not is_nil(deleted), do: 0
  defp perm(%{permissions: p}), do: bits(p)

  defp bits(nil), do: 0
  defp bits(n) when is_integer(n), do: n

  defp bits(s) when is_binary(s) do
    case Integer.parse(s) do
      {n, _} -> n
      :error -> 0
    end
  end

  defp apply_overwrite(p, nil), do: p
  defp apply_overwrite(p, o), do: (p &&& bnot(bits(o["deny"]))) ||| bits(o["allow"])

  # Search

  @doc """
  Searches messages for a member. Filters use the names in docs/api.md; lists may be arrays or
  comma-separated text. Results only come from channels the member can read.
  """
  def search(user_id, filters) do
    all = channels()
    readable = readable_ids(user_id, all)

    wanted =
      case list(filters["channel_id"]) do
        [] -> MapSet.to_list(readable)
        ids -> Enum.filter(ids, &MapSet.member?(readable, &1))
      end

    offset = filters["offset"] |> int(0) |> max(0) |> min(@max_offset)

    cond do
      MapSet.size(readable) == 0 ->
        {:ok, empty(offset)}

      wanted == [] ->
        {:ok, empty(offset)}

      true ->
        params = params(filters, Enum.take(wanted, 500), offset)

        case Discord.search_messages(params) do
          {:ok, body} ->
            {:ok, results(body, readable, all, offset)}

          {:indexing, retry} ->
            {:ok, Map.merge(empty(offset), %{indexing: true, retry_after: retry})}

          {:rate_limited, retry} ->
            {:error, :rate_limited,
             "Discord is rate limiting searches. Try again in #{ceil_s(retry)}s."}

          {:error, {:http, 400, %{"message" => msg}}} ->
            {:error, :invalid, "Discord didn't accept that search: #{msg}"}

          {:error, reason} ->
            {:error, :unavailable, "Discord search failed: #{inspect(reason)}"}
        end
    end
  end

  defp ceil_s(n) when is_number(n), do: max(1, ceil(n))
  defp ceil_s(_), do: 2

  defp empty(offset),
    do: %{
      messages: [],
      total: 0,
      offset: offset,
      page_size: @page,
      indexing: false,
      retry_after: nil
    }

  @doc false
  def params(filters, channel_ids, offset) do
    snowflakes = fn key -> list(filters[key]) |> Enum.filter(&snowflake?/1) |> Enum.take(100) end

    texts = fn key, max ->
      list(filters[key]) |> Enum.map(&String.slice(&1, 0, max)) |> Enum.take(100)
    end

    content = filters["content"] |> to_string() |> String.trim() |> String.slice(0, 1024)

    [limit: @page, offset: offset]
    |> put_one(:content, content != "" && content)
    |> put_many(:channel_id, channel_ids)
    |> put_many(:author_id, snowflakes.("author_id"))
    |> put_many(:mentions, snowflakes.("mentions"))
    |> put_many(:mentions_role_id, snowflakes.("mentions_role_id"))
    |> put_many(:replied_to_user_id, snowflakes.("replied_to_user_id"))
    |> put_many(:replied_to_message_id, snowflakes.("replied_to_message_id"))
    |> put_many(:author_type, signed(filters["author_type"], @author_types))
    |> put_many(:has, signed(filters["has"], @has))
    |> put_many(:embed_type, list(filters["embed_type"]) |> Enum.filter(&(&1 in @embed_types)))
    |> put_many(:embed_provider, texts.("embed_provider", 256))
    |> put_many(:link_hostname, texts.("link_hostname", 256) |> Enum.map(&hostname/1))
    |> put_many(:attachment_filename, texts.("attachment_filename", 1024))
    |> put_many(
      :attachment_extension,
      texts.("attachment_extension", 256) |> Enum.map(&String.trim_leading(&1, "."))
    )
    |> put_one(:pinned, bool(filters["pinned"]))
    |> put_one(:mention_everyone, bool(filters["mention_everyone"]))
    |> put_one(:include_nsfw, bool(filters["include_nsfw"]))
    |> put_one(:min_id, date_snowflake(filters["after"], :start))
    |> put_one(:max_id, date_snowflake(filters["before"], :end))
    |> put_one(:slop, slop(filters["slop"]))
    |> put_one(:sort_by, filters["sort_by"] in ["timestamp", "relevance"] && filters["sort_by"])
    |> put_one(:sort_order, filters["sort_order"] in ["asc", "desc"] && filters["sort_order"])
  end

  defp put_one(params, _key, value) when value in [nil, false, ""], do: params
  defp put_one(params, key, value), do: params ++ [{key, value}]

  defp put_many(params, key, values), do: params ++ Enum.map(Enum.uniq(values), &{key, &1})

  defp signed(value, allowed) do
    list(value)
    |> Enum.filter(fn v -> String.trim_leading(v, "-") in allowed end)
  end

  defp hostname(v) do
    v = String.trim(v)

    case URI.parse(if(String.contains?(v, "://"), do: v, else: "https://" <> v)) do
      %URI{host: host} when is_binary(host) and host != "" -> String.downcase(host)
      _ -> v
    end
  end

  defp bool(v) when v in [true, "true", "1"], do: "true"
  defp bool(v) when v in [false, "false", "0"], do: "false"
  defp bool(_), do: nil

  defp slop(nil), do: nil

  defp slop(v) do
    case int(v, nil) do
      nil -> nil
      n -> n |> max(0) |> min(100)
    end
  end

  defp int(v, _default) when is_integer(v), do: v

  defp int(v, default) when is_binary(v) do
    case Integer.parse(v) do
      {n, _} -> n
      :error -> default
    end
  end

  defp int(_, default), do: default

  defp list(nil), do: []

  defp list(v) when is_list(v),
    do: v |> Enum.map(&to_string/1) |> Enum.flat_map(&String.split(&1, ",")) |> clean()

  defp list(v) when is_binary(v), do: v |> String.split(",") |> clean()
  defp list(_), do: []

  defp clean(values), do: values |> Enum.map(&String.trim/1) |> Enum.reject(&(&1 == ""))

  defp snowflake?(v), do: v =~ ~r/^\d{1,25}$/

  @discord_epoch 1_420_070_400_000

  @doc "The snowflake for the start (or end) of a date or timestamp, for min_id and max_id."
  def date_snowflake(nil, _edge), do: nil
  def date_snowflake("", _edge), do: nil

  def date_snowflake(value, edge) when is_binary(value) do
    at =
      case DateTime.from_iso8601(value) do
        {:ok, dt, _} ->
          dt

        _ ->
          case Date.from_iso8601(value) do
            {:ok, d} ->
              time = if edge == :start, do: ~T[00:00:00], else: ~T[23:59:59.999]
              DateTime.new!(d, time, "Etc/UTC")

            _ ->
              nil
          end
      end

    if at do
      ms = DateTime.to_unix(at, :millisecond) - @discord_epoch
      if ms > 0, do: Integer.to_string(ms <<< 22), else: "0"
    end
  end

  def date_snowflake(_, _), do: nil

  defp results(body, readable, all, offset) do
    threads = Map.new(body["threads"] || [], &{&1["id"], &1})

    raw =
      (body["messages"] || [])
      |> Enum.map(fn
        [m | _] -> m
        m when is_map(m) -> m
        _ -> nil
      end)
      |> Enum.reject(&is_nil/1)
      |> Enum.filter(&visible?(&1["channel_id"], readable, threads))

    ctx = context(raw, Map.merge(all, threads))

    %{
      messages: Enum.map(raw, &snapshot(&1, ctx)),
      total: body["total_results"] || 0,
      offset: offset,
      page_size: @page,
      indexing: body["doing_deep_historical_index"] == true,
      retry_after: nil
    }
  end

  defp visible?(channel_id, readable, threads) do
    cond do
      MapSet.member?(readable, channel_id) ->
        true

      t = threads[channel_id] ->
        t["type"] in [10, 11] and MapSet.member?(readable, t["parent_id"])

      true ->
        false
    end
  end

  # Fetching one message

  @doc "Fetches a message the member can read and returns its snapshot."
  def fetch_for(user_id, channel_id, message_id) do
    all = channels()
    readable = readable_ids(user_id, all)

    with true <-
           (snowflake?(to_string(channel_id)) and snowflake?(to_string(message_id))) ||
             {:error, :invalid, "Pick a message."},
         {:ok, channel, threads} <- channel_for(channel_id, all),
         true <-
           visible?(channel_id, readable, threads) ||
             {:error, :forbidden, "You can't read that channel."},
         {:ok, raw} <- fetch(channel_id, message_id) do
      {:ok,
       snapshot(raw, context([raw], Map.put(Map.merge(all, threads), channel["id"], channel)))}
    end
  end

  defp channel_for(id, all) do
    case all[id] do
      nil ->
        case Discord.channel(id) do
          {:ok, %{"type" => t} = c} when t in @thread_types -> {:ok, c, %{id => c}}
          {:ok, c} -> {:ok, c, %{}}
          _ -> {:error, :not_found, "That channel doesn't exist."}
        end

      c ->
        {:ok, c, %{}}
    end
  end

  defp fetch(channel_id, message_id) do
    case Discord.message(channel_id, message_id) do
      {:ok, raw} -> {:ok, raw}
      {:error, {:http, 404, _}} -> {:error, :not_found, "That message doesn't exist any more."}
      {:error, {:http, 403, _}} -> {:error, :forbidden, "The bot can't read that channel."}
      {:error, reason} -> {:error, :unavailable, "Discord didn't answer: #{inspect(reason)}"}
    end
  end

  @doc """
  Re-fetches snapshots older than a few hours, so attachment links (which Discord signs for a day)
  keep working. Returns the entries, refreshed where it could.
  """
  def refresh(entries) do
    now = DateTime.utc_now()

    stale =
      Enum.filter(entries, fn
        %{message_id: id, message: %{} = m} when is_binary(id) -> stale?(m, now)
        _ -> false
      end)

    if stale == [] or is_nil(Discord.config(:bot_token)) do
      entries
    else
      all = channels()

      fresh =
        stale
        |> Task.async_stream(&refresh_one(&1, all),
          max_concurrency: 4,
          timeout: 8_000,
          on_timeout: :kill_task
        )
        |> Enum.flat_map(fn
          {:ok, %{} = e} -> [{e.id, e}]
          _ -> []
        end)
        |> Map.new()

      Enum.map(entries, &Map.get(fresh, Map.get(&1, :id), &1))
    end
  end

  defp stale?(m, now) do
    case m["fetched_at"] && DateTime.from_iso8601(m["fetched_at"]) do
      {:ok, at, _} -> DateTime.diff(now, at) > @refresh_after_s
      _ -> true
    end
  end

  defp refresh_one(entry, all) do
    m = entry.message

    snap =
      case Discord.message(m["channel_id"], entry.message_id) do
        {:ok, raw} ->
          threads =
            if all[m["channel_id"]],
              do: %{},
              else: %{
                m["channel_id"] => %{
                  "id" => m["channel_id"],
                  "type" => 11,
                  "name" => m["channel_name"],
                  "parent_id" => m["parent_id"]
                }
              }

          snapshot(raw, context([raw], Map.merge(all, threads)))

        {:error, {:http, 404, _}} ->
          Map.merge(m, %{
            "deleted" => true,
            "fetched_at" => DateTime.to_iso8601(DateTime.utc_now())
          })

        _ ->
          nil
      end

    if snap do
      entry |> Ecto.Changeset.change(message: stringify(snap)) |> Awards.Repo.update!()
    end
  end

  @doc "A snapshot with string keys, as stored in the entry."
  def stringify(map) when is_map(map) and not is_struct(map),
    do: Map.new(map, fn {k, v} -> {to_string(k), stringify(v)} end)

  def stringify(list) when is_list(list), do: Enum.map(list, &stringify/1)
  def stringify(v), do: v

  # Snapshots

  @doc false
  def context(raws, channels) do
    user_ids =
      raws
      |> Enum.flat_map(fn m ->
        ([m["author"]["id"] | Enum.map(m["mentions"] || [], & &1["id"])] ++
           Regex.scan(~r/<@!?(\d+)>/, content_of(m), capture: :all_but_first))
        |> List.flatten()
      end)
      |> Enum.reject(&is_nil/1)

    %{channels: channels, members: Members.by_ids(user_ids), roles: Members.roles_by_id()}
  end

  @doc "The JSON shape of a message, as search returns it and entries store it."
  def snapshot(m, ctx) do
    guild = Discord.config(:guild_id)
    channel = ctx.channels[m["channel_id"]] || %{}
    parent = channel["parent_id"] && ctx.channels[channel["parent_id"]]
    thread? = channel["type"] in @thread_types
    author = m["author"] || %{}
    content = content_of(m)

    %{
      id: m["id"],
      channel_id: m["channel_id"],
      channel_name: channel["name"],
      parent_id: if(thread?, do: channel["parent_id"]),
      parent_name: if(thread?, do: parent && parent["name"]),
      url: "https://discord.com/channels/#{guild}/#{m["channel_id"]}/#{m["id"]}",
      author: author(author, ctx.members[author["id"]], m["webhook_id"]),
      content: content,
      timestamp: m["timestamp"],
      edited_timestamp: m["edited_timestamp"],
      pinned: m["pinned"] == true,
      attachments: Enum.map(m["attachments"] || [], &attachment/1),
      embeds: m["embeds"] |> List.wrap() |> Enum.map(&embed/1) |> Enum.reject(&is_nil/1),
      stickers:
        Enum.map(
          m["sticker_items"] || [],
          &%{id: &1["id"], name: &1["name"], format: &1["format_type"]}
        ),
      poll: poll(m["poll"]),
      forwarded: Enum.map(m["message_snapshots"] || [], &forwarded(&1["message"] || %{})),
      reply: reply(m["referenced_message"], ctx),
      mentions: mentions(m, ctx),
      roles: role_mentions(content, ctx.roles),
      channels: channel_mentions(content, ctx.channels),
      deleted: false,
      fetched_at: DateTime.to_iso8601(DateTime.utc_now())
    }
  end

  defp author(a, member, webhook_id) do
    %{
      id: a["id"],
      username: a["username"],
      display_name: (member && Member.display_name(member)) || a["global_name"] || a["username"],
      avatar_url:
        (member && Member.avatar_url(member)) ||
          (a["avatar"] &&
             "https://cdn.discordapp.com/avatars/#{a["id"]}/#{a["avatar"]}.png?size=128"),
      bot: a["bot"] == true,
      webhook: not is_nil(webhook_id),
      member: not is_nil(member)
    }
  end

  defp content_of(m) do
    case m["content"] do
      c when is_binary(c) and c != "" -> c
      _ -> m["components"] |> List.wrap() |> component_text() |> Enum.join("\n\n")
    end
  end

  defp component_text(components) do
    Enum.flat_map(components, fn
      %{"type" => 10, "content" => c} when is_binary(c) -> [c]
      %{"components" => inner} when is_list(inner) -> component_text(inner)
      _ -> []
    end)
  end

  defp attachment(a) do
    %{
      id: a["id"],
      filename: a["filename"],
      url: a["url"],
      proxy_url: a["proxy_url"],
      content_type: a["content_type"],
      width: a["width"],
      height: a["height"],
      size: a["size"],
      description: a["description"],
      spoiler:
        String.starts_with?(a["filename"] || "", "SPOILER_") or ((a["flags"] || 0) &&& 8) != 0
    }
  end

  defp embed(%{} = e) do
    media = fn key -> e[key] && (e[key]["proxy_url"] || e[key]["url"]) end

    %{
      type: e["type"],
      url: e["url"],
      title: e["title"],
      description: e["description"] && String.slice(e["description"], 0, 600),
      provider: e["provider"] && e["provider"]["name"],
      author: e["author"] && e["author"]["name"],
      color: e["color"],
      image: media.("image"),
      thumbnail: media.("thumbnail"),
      video: media.("video"),
      width: (e["thumbnail"] && e["thumbnail"]["width"]) || (e["image"] && e["image"]["width"]),
      height: (e["thumbnail"] && e["thumbnail"]["height"]) || (e["image"] && e["image"]["height"])
    }
  end

  defp embed(_), do: nil

  defp poll(nil), do: nil

  defp poll(p) do
    %{
      question: get_in(p, ["question", "text"]),
      answers:
        Enum.map(p["answers"] || [], fn a ->
          emoji = get_in(a, ["poll_media", "emoji", "name"])
          text = get_in(a, ["poll_media", "text"]) || ""
          if emoji && !String.match?(emoji, ~r/^\w+$/), do: "#{emoji} #{text}", else: text
        end)
    }
  end

  defp forwarded(m) do
    %{
      content: m["content"] || "",
      attachments: Enum.map(m["attachments"] || [], &attachment/1),
      embeds: m["embeds"] |> List.wrap() |> Enum.map(&embed/1) |> Enum.reject(&is_nil/1)
    }
  end

  defp reply(nil, _ctx), do: nil

  defp reply(r, ctx) do
    a = r["author"] || %{}
    member = ctx.members[a["id"]]

    %{
      id: r["id"],
      author: (member && Member.display_name(member)) || a["global_name"] || a["username"],
      content: r |> content_of() |> String.slice(0, 160)
    }
  end

  defp mentions(m, ctx) do
    from_message = Map.new(m["mentions"] || [], &{&1["id"], &1["global_name"] || &1["username"]})

    ids = Regex.scan(~r/<@!?(\d+)>/, content_of(m), capture: :all_but_first) |> List.flatten()

    (Map.keys(from_message) ++ ids)
    |> Enum.uniq()
    |> Map.new(fn id ->
      {id,
       (ctx.members[id] && Member.display_name(ctx.members[id])) || from_message[id] || "unknown"}
    end)
  end

  defp role_mentions(content, roles) do
    Regex.scan(~r/<@&(\d+)>/, content, capture: :all_but_first)
    |> List.flatten()
    |> Enum.uniq()
    |> Map.new(fn id ->
      r = roles[id]
      {id, %{name: (r && r.name) || "deleted-role", color: r && r.color}}
    end)
  end

  defp channel_mentions(content, channels) do
    Regex.scan(~r/<#(\d+)>/, content, capture: :all_but_first)
    |> List.flatten()
    |> Enum.uniq()
    |> Map.new(fn id -> {id, (channels[id] && channels[id]["name"]) || "unknown"} end)
  end

  @doc "A one-line stand-in for a message, used as the entry's text."
  def label(snap) do
    s = stringify(snap)

    text =
      s["content"]
      |> to_string()
      |> String.replace(~r/<a?:(\w+):\d+>/, ":\\1:")
      |> String.replace(~r/<@!?(\d+)>/, fn tag ->
        [id] = Regex.run(~r/\d+/, tag)
        "@" <> (s["mentions"][id] || "unknown")
      end)
      |> String.replace(~r/\s+/u, " ")
      |> String.trim()

    cond do
      text != "" ->
        String.slice(text, 0, 200)

      (s["attachments"] || []) != [] ->
        "Attachment: " <> (hd(s["attachments"])["filename"] || "file")

      (s["stickers"] || []) != [] ->
        "Sticker: " <> (hd(s["stickers"])["name"] || "")

      s["poll"] ->
        "Poll: " <> (s["poll"]["question"] || "")

      (s["forwarded"] || []) != [] ->
        "Forwarded message"

      (s["embeds"] || []) != [] ->
        hd(s["embeds"])["title"] || hd(s["embeds"])["url"] || "Embed"

      true ->
        "Message"
    end
  end
end
