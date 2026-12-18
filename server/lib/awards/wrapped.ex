defmodule Awards.Wrapped do
  @moduledoc """
  GFH Wrapped: a member's year on the server, and the server's year, from the message archive and
  what gfh-bot logged. Only messages in channels the viewer can read count. Results are cached for
  half an hour.
  """

  alias Awards.{Archive, Discord, Messages, Repo}

  @zone "America/Chicago"
  @cache __MODULE__
  @ttl_ms 30 * 60 * 1000
  @word_ttl_ms 6 * 60 * 60 * 1000

  @stopwords ~w(the and you that for this was but with are have just not like what its
                 they all can get your his her him she one out about how there when who why
                 would will them then than been were too from was dont lol lmao yeah
                 yes because also even more some any our their has had did does doing being into
                 over only very really much which where here these those could should gonna wanna
                 thats think know want got going https http com www)

  def init do
    if :ets.whereis(@cache) == :undefined,
      do: :ets.new(@cache, [:named_table, :public, :set, read_concurrency: true])

    :ok
  end

  @doc "The years the archive has messages for, newest first."
  def years do
    cached({:years}, @ttl_ms, fn ->
      %{rows: rows} =
        Repo.query!(
          "SELECT DISTINCT extract(year FROM sent_at AT TIME ZONE '#{@zone}')::int FROM archive_messages ORDER BY 1 DESC"
        )

      List.flatten(rows)
    end)
  end

  @doc "One member's year, as seen by a viewer who can read `perms`."
  def member(user_id, year, perms) do
    cached({:member, user_id, year, :erlang.phash2(perms)}, @ttl_ms, fn ->
      build_member(user_id, year, perms)
    end)
  end

  @doc "The server's year, as seen by a viewer who can read `perms`."
  def server(year, perms) do
    cached({:server, year, :erlang.phash2(perms)}, @ttl_ms, fn -> build_server(year, perms) end)
  end

  @doc "When the bot's own logs start and end, by kind."
  def sources do
    %{rows: rows} = Repo.query!("SELECT name, starts_at, ends_at FROM bot_sources")
    Map.new(rows, fn [name, from, to] -> {name, %{from: from, to: to}} end)
  end

  # A member's year

  defp build_member(user_id, year, perms) do
    {from, to} = bounds(year)
    base = [user_id, from, to, perms]

    mine =
      "archive_messages m WHERE m.author_id = $1 AND m.sent_at >= $2 AND m.sent_at < $3 AND m.permission_channel_id = ANY($4)"

    %{rows: [[messages, words, days, first_id]]} =
      Repo.query!(
        """
        SELECT count(*), coalesce(sum(array_length(regexp_split_to_array(trim(m.text), '\\s+'), 1)), 0),
          count(DISTINCT (m.sent_at AT TIME ZONE '#{@zone}')::date),
          (array_agg(m.id ORDER BY m.sent_at))[1]
        FROM #{mine}
        """,
        base
      )

    if messages == 0 do
      %{messages: 0, year: year, bot: bot_stats(user_id, year, perms)}
    else
      server = build_server_counts(year, perms)
      rank = Enum.find_index(server.posters, &(&1.id == user_id))

      %{
        year: year,
        messages: messages,
        words: words,
        active_days: days,
        rank: rank && rank + 1,
        authors: length(server.posters),
        share: messages / max(server.total, 1),
        first: first_id && one(first_id),
        busiest_day: busiest_day(mine, base),
        streak: streak(mine, base),
        heatmap: heatmap(mine, base),
        channels: channels(mine, base),
        people: people(mine, base),
        labels: labels(user_id, mine, base, year, perms),
        vocabulary: vocabulary(mine, base, year),
        reactions: reactions(user_id, mine, base, from, to, perms),
        bot: bot_stats(user_id, year, perms)
      }
    end
  end

  defp busiest_day(mine, base) do
    case Repo.query!(
           "SELECT (m.sent_at AT TIME ZONE '#{@zone}')::date d, count(*) FROM #{mine} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 1",
           base
         ).rows do
      [[d, n]] -> %{date: d, count: n}
      _ -> nil
    end
  end

  defp streak(mine, base) do
    case Repo.query!(
           """
           WITH d AS (SELECT DISTINCT (m.sent_at AT TIME ZONE '#{@zone}')::date d FROM #{mine}),
           g AS (SELECT d, d - (row_number() OVER (ORDER BY d))::int AS grp FROM d)
           SELECT min(d), max(d), count(*) FROM g GROUP BY grp ORDER BY 3 DESC, 1 DESC LIMIT 1
           """,
           base
         ).rows do
      [[a, b, n]] -> %{from: a, to: b, days: n}
      _ -> nil
    end
  end

  defp heatmap(mine, base) do
    %{rows: rows} =
      Repo.query!(
        """
        SELECT extract(isodow FROM m.sent_at AT TIME ZONE '#{@zone}')::int,
          extract(hour FROM m.sent_at AT TIME ZONE '#{@zone}')::int, count(*)
        FROM #{mine} GROUP BY 1, 2
        """,
        base
      )

    grid(rows)
  end

  defp grid(rows) do
    counts = Map.new(rows, fn [d, h, n] -> {{d, h}, n} end)
    for d <- 1..7, do: for(h <- 0..23, do: Map.get(counts, {d, h}, 0))
  end

  defp channels(mine, base) do
    %{rows: rows} =
      Repo.query!(
        "SELECT m.permission_channel_id, count(*) FROM #{mine} GROUP BY 1 ORDER BY 2 DESC LIMIT 5",
        base
      )

    named(rows)
  end

  defp named(rows) do
    all = Messages.channels()

    names =
      if rows == [],
        do: %{},
        else:
          Repo.query!(
            "SELECT DISTINCT ON (permission_channel_id) permission_channel_id, channel_name FROM archive_messages WHERE permission_channel_id = ANY($1) AND channel_id = permission_channel_id",
            [Enum.map(rows, &hd/1)]
          ).rows
          |> Map.new(fn [id, name] -> {id, name} end)

    Enum.map(rows, fn [id, n] ->
      %{id: id, name: (all[id] && all[id]["name"]) || names[id] || "unknown", count: n}
    end)
  end

  defp people(mine, base) do
    %{rows: rows} =
      Repo.query!(
        """
        SELECT o.author_id, count(DISTINCT o.conversation_id) FROM archive_messages o
        WHERE o.conversation_id IN (SELECT DISTINCT m.conversation_id FROM #{mine} AND m.conversation_id IS NOT NULL)
          AND o.author_id <> $1 AND o.sent_at >= $2 AND o.sent_at < $3 AND o.permission_channel_id = ANY($4)
        GROUP BY 1 ORDER BY 2 DESC LIMIT 5
        """,
        base
      )

    Enum.map(rows, fn [id, n] -> %{id: id, conversations: n} end)
  end

  defp labels(user_id, mine, base, year, perms) do
    %{rows: rows} =
      Repo.query!(
        "SELECT l, count(*) FROM (SELECT unnest(m.labels) l FROM #{mine}) x WHERE l = ANY($5) GROUP BY 1 ORDER BY 2 DESC",
        base ++ [Archive.labels()]
      )

    counts = Map.new(rows, fn [l, n] -> {l, n} end)
    top = rows |> List.first() |> then(&(&1 && hd(&1)))

    worst =
      Repo.query!(
        """
        SELECT m.id FROM #{mine} AND m.labels && $5
        ORDER BY GREATEST(#{Enum.map_join(Archive.labels(), ", ", &"COALESCE((m.scores->>'score_#{&1}')::float, 0)")}) DESC
        LIMIT 1
        """,
        base ++ [Archive.labels()]
      ).rows

    rank = top && label_rank(user_id, top, year, perms)

    %{
      counts: counts,
      top: top,
      rank: rank,
      worst:
        case worst do
          [[id]] -> one(id)
          _ -> nil
        end
    }
  end

  defp label_rank(user_id, label, year, perms) do
    {from, to} = bounds(year)

    %{rows: ranked} =
      Repo.query!(
        """
        SELECT m.author_id FROM archive_messages m
        WHERE m.sent_at >= $1 AND m.sent_at < $2 AND m.permission_channel_id = ANY($3) AND $4 = ANY(m.labels)
        GROUP BY 1 ORDER BY count(*) DESC
        """,
        [from, to, perms, label]
      )

    case Enum.find_index(ranked, &(&1 == [user_id])) do
      nil -> nil
      i -> %{label: label, rank: i + 1, of: length(ranked)}
    end
  end

  defp vocabulary(mine, base, year) do
    %{rows: rows} = Repo.query!("SELECT m.text FROM #{mine}", base)
    texts = List.flatten(rows)

    mine_words =
      texts
      |> Enum.flat_map(&words/1)
      |> Enum.frequencies()

    total_mine = mine_words |> Map.values() |> Enum.sum() |> max(1)
    {global, total_global} = global_words(year)

    signature =
      mine_words
      |> Enum.filter(fn {w, n} -> n >= 8 and w not in @stopwords end)
      |> Enum.map(fn {w, n} ->
        {w, n, n / total_mine / ((Map.get(global, w, 0) + 1) / total_global)}
      end)
      |> Enum.sort_by(&(-elem(&1, 2)))
      |> Enum.take(6)
      |> Enum.map(fn {w, n, lift} -> %{word: w, count: n, lift: Float.round(lift, 1)} end)

    custom = guild_emoji()

    emoji =
      texts
      |> Enum.flat_map(&emoji(&1, custom))
      |> Enum.frequencies()
      |> Enum.sort_by(&(-elem(&1, 1)))
      |> Enum.take(5)
      |> Enum.map(fn {e, n} -> %{emoji: e, count: n} end)
      |> decorate()

    swears =
      Enum.reduce(mine_words, 0, fn {w, n}, acc ->
        if String.match?(w, ~r/^(fuck|shit|bitch|cunt|damn|ass|asshole|dick|piss)/),
          do: acc + n,
          else: acc
      end)

    %{signature: signature, emoji: emoji, swears: swears}
  end

  defp words(text) do
    text
    |> String.downcase()
    |> String.replace(~r/<a?:\w+:\d+>|<[@#][!&]?\d+>|https?:\/\/\S+/u, " ")
    |> then(&Regex.scan(~r/[a-z]{3,24}/u, &1))
    |> List.flatten()
  end

  # Unicode emoji, and the server's own emoji, which the archive writes as :name:.
  defp emoji(text, custom) do
    tagged = Regex.scan(~r/<a?:(\w+):\d+>/u, text, capture: :all_but_first) |> List.flatten()

    named =
      Regex.scan(~r/(?<![\w<]):(\w{2,32}):(?!\d)/u, text, capture: :all_but_first)
      |> List.flatten()
      |> Enum.filter(&Map.has_key?(custom, &1))

    unicode = Regex.scan(~r/\p{Extended_Pictographic}/u, text) |> List.flatten()
    Enum.map(tagged ++ named, &":#{&1}:") ++ unicode
  end

  # The server's custom emoji by name, so they can be counted and drawn.
  defp guild_emoji do
    cached({:emoji}, @word_ttl_ms, fn ->
      case Discord.emojis() do
        {:ok, list} when is_list(list) ->
          Map.new(list, &{&1["name"], %{id: &1["id"], animated: &1["animated"] == true}})

        _ ->
          %{}
      end
    end)
  end

  # Custom emoji get their image: ":name:" from the archive, "<:name:id>" from reactions, or a bare
  # name from older reaction logs. Counts for one emoji written different ways are merged.
  defp decorate(list) do
    custom = guild_emoji()

    list
    |> Enum.map(fn %{emoji: e} = item ->
      case custom_emoji(e, custom) do
        {name, id, animated} ->
          ext = if animated, do: "gif", else: "webp"

          item
          |> Map.put(:emoji, ":#{name}:")
          |> Map.put(:url, "https://cdn.discordapp.com/emojis/#{id}.#{ext}?size=96")

        nil ->
          item
      end
    end)
    |> Enum.group_by(& &1.emoji)
    |> Enum.map(fn {_, [first | _] = same} ->
      %{first | count: same |> Enum.map(& &1.count) |> Enum.sum()}
    end)
    |> Enum.sort_by(&(-&1.count))
  end

  defp custom_emoji(e, custom) do
    case Regex.run(~r/^<(a?):(\w+):(\d+)>$/u, e) do
      [_, a, name, id] ->
        {name, id, a == "a"}

      _ ->
        name = String.trim(e, ":")

        case String.match?(name, ~r/^\w+$/u) && custom[name] do
          %{id: id, animated: animated} -> {name, id, animated}
          _ -> nil
        end
    end
  end

  # How often each word is used on the whole server that year, for picking a member's signature words.
  defp global_words(year) do
    cached({:words, year}, @word_ttl_ms, fn ->
      {from, to} = bounds(year)

      %{rows: rows} =
        Repo.query!(
          """
          SELECT word, nentry FROM ts_stat($$SELECT to_tsvector('simple', text) FROM archive_messages
            WHERE sent_at >= '#{DateTime.to_iso8601(from)}' AND sent_at < '#{DateTime.to_iso8601(to)}'$$)
          WHERE nentry >= 3
          """,
          [],
          timeout: 120_000
        )

      counts = Map.new(rows, fn [w, n] -> {w, n} end)
      {counts, counts |> Map.values() |> Enum.sum() |> max(1)}
    end)
  end

  defp reactions(user_id, mine, base, from, to, perms) do
    received =
      Repo.query!(
        "SELECT r.emoji, count(*) FROM bot_reactions r, #{mine} AND m.id = r.message_id AND r.user_id <> $1 GROUP BY 1 ORDER BY 2 DESC",
        base
      ).rows

    given =
      Repo.query!(
        """
        SELECT r.emoji, count(*) FROM bot_reactions r
        WHERE r.user_id = $1 AND r.reacted_at >= $2 AND r.reacted_at < $3 GROUP BY 1 ORDER BY 2 DESC
        """,
        [user_id, from, to]
      ).rows

    fans =
      Repo.query!(
        "SELECT r.user_id, count(*) FROM bot_reactions r, #{mine} AND m.id = r.message_id AND r.user_id <> $1 GROUP BY 1 ORDER BY 2 DESC LIMIT 3",
        base
      ).rows

    favorite =
      Repo.query!(
        """
        SELECT m.author_id, count(*) FROM bot_reactions r JOIN archive_messages m ON m.id = r.message_id
        WHERE r.user_id = $1 AND m.author_id <> $1 AND r.reacted_at >= $2 AND r.reacted_at < $3
          AND m.permission_channel_id = ANY($4)
        GROUP BY 1 ORDER BY 2 DESC LIMIT 3
        """,
        [user_id, from, to, perms]
      ).rows

    top =
      Repo.query!(
        "SELECT m.id, count(*) FROM bot_reactions r, #{mine} AND m.id = r.message_id GROUP BY 1 ORDER BY 2 DESC LIMIT 1",
        base
      ).rows

    %{
      received: sum(received),
      given: sum(given),
      received_emoji: emoji_counts(received),
      given_emoji: emoji_counts(given),
      fans: Enum.map(fans, fn [id, n] -> %{id: id, count: n} end),
      favorites: Enum.map(favorite, fn [id, n] -> %{id: id, count: n} end),
      top:
        case top do
          [[id, n]] -> %{message: one(id), count: n}
          _ -> nil
        end
    }
  end

  defp sum(rows), do: rows |> Enum.map(&List.last/1) |> Enum.sum()

  defp emoji_counts(rows),
    do: rows |> Enum.map(fn [e, n] -> %{emoji: e, count: n} end) |> decorate() |> Enum.take(5)

  # The bot's numbers aren't split by year, so they only show for the year it logged.
  defp bot_stats(user_id, year, perms) do
    logged? =
      Repo.query!(
        "SELECT 1 FROM bot_sources WHERE extract(year FROM starts_at AT TIME ZONE '#{@zone}') = $1 LIMIT 1",
        [year]
      ).rows != []

    rows =
      if logged?,
        do: Repo.query!("SELECT data FROM bot_member_stats WHERE user_id = $1", [user_id]).rows,
        else: []

    case rows do
      [[data]] ->
        best = get_in(data, ["starboard", "best_message_id"])
        message = best && readable_one(best, perms)

        data
        |> update_in(["starboard"], fn
          nil -> nil
          s -> s |> Map.delete("best_message_id") |> Map.put("best", message)
        end)

      _ ->
        %{}
    end
  end

  # The server's year

  defp build_server_counts(year, perms) do
    cached({:counts, year, :erlang.phash2(perms)}, @ttl_ms, fn ->
      {from, to} = bounds(year)

      %{rows: rows} =
        Repo.query!(
          """
          SELECT m.author_id, count(*) FROM archive_messages m
          WHERE m.sent_at >= $1 AND m.sent_at < $2 AND m.permission_channel_id = ANY($3)
          GROUP BY 1 ORDER BY 2 DESC
          """,
          [from, to, perms]
        )

      posters = Enum.map(rows, fn [id, n] -> %{id: id, count: n} end)
      %{posters: posters, total: posters |> Enum.map(& &1.count) |> Enum.sum()}
    end)
  end

  defp build_server(year, perms) do
    {from, to} = bounds(year)
    counts = build_server_counts(year, perms)
    base = [from, to, perms]

    all =
      "archive_messages m WHERE m.sent_at >= $1 AND m.sent_at < $2 AND m.permission_channel_id = ANY($3)"

    months =
      Repo.query!(
        "SELECT extract(month FROM m.sent_at AT TIME ZONE '#{@zone}')::int, count(*) FROM #{all} GROUP BY 1",
        base
      ).rows
      |> Map.new(fn [mo, n] -> {mo, n} end)

    busiest =
      case Repo.query!(
             "SELECT (m.sent_at AT TIME ZONE '#{@zone}')::date, count(*) FROM #{all} GROUP BY 1 ORDER BY 2 DESC LIMIT 1",
             base
           ).rows do
        [[d, n]] -> %{date: d, count: n}
        _ -> nil
      end

    heat =
      Repo.query!(
        """
        SELECT extract(isodow FROM m.sent_at AT TIME ZONE '#{@zone}')::int,
          extract(hour FROM m.sent_at AT TIME ZONE '#{@zone}')::int, count(*)
        FROM #{all} GROUP BY 1, 2
        """,
        base
      ).rows

    channels =
      Repo.query!(
        "SELECT m.permission_channel_id, count(*) FROM #{all} GROUP BY 1 ORDER BY 2 DESC LIMIT 6",
        base
      ).rows
      |> named()

    reacted =
      Repo.query!(
        "SELECT m.id, count(*) FROM bot_reactions r, #{all} AND m.id = r.message_id GROUP BY 1 ORDER BY 2 DESC LIMIT 5",
        base
      ).rows

    snaps = reacted |> Enum.map(&hd/1) |> Archive.rows() |> Map.new(&{&1.id, &1})

    labelled =
      Repo.query!(
        """
        SELECT l, author_id, count(*) FROM (SELECT unnest(m.labels) l, m.author_id FROM #{all}) x
        WHERE l = ANY($4) GROUP BY 1, 2
        """,
        base ++ [Archive.labels()]
      ).rows

    label_totals =
      labelled
      |> Enum.group_by(&hd/1, &List.last/1)
      |> Map.new(fn {l, ns} -> {l, Enum.sum(ns)} end)

    most_cancellable =
      labelled
      |> Enum.filter(&(hd(&1) == "cancellable"))
      |> Enum.sort_by(&(-List.last(&1)))
      |> Enum.take(3)
      |> Enum.map(fn [_, id, n] -> %{id: id, count: n} end)

    emoji =
      Repo.query!(
        "SELECT emoji, count(*) FROM bot_reactions WHERE reacted_at >= $1 AND reacted_at < $2 GROUP BY 1 ORDER BY 2 DESC LIMIT 30",
        [from, to]
      ).rows
      |> Enum.map(fn [e, n] -> %{emoji: e, count: n} end)
      |> decorate()
      |> Enum.take(8)

    %{
      year: year,
      messages: counts.total,
      authors: length(counts.posters),
      posters: Enum.take(counts.posters, 10),
      months: for(mo <- 1..12, do: Map.get(months, mo, 0)),
      busiest_day: busiest,
      heatmap: grid(heat),
      channels: channels,
      reacted:
        reacted
        |> Enum.filter(fn [id, _] -> snaps[id] end)
        |> Enum.map(fn [id, n] -> %{message: snaps[id], count: n} end),
      labels: label_totals,
      most_cancellable: most_cancellable,
      emoji: emoji
    }
  end

  # Helpers

  defp bounds(year) do
    %{rows: [[from, to]]} =
      Repo.query!(
        "SELECT make_timestamptz($1, 1, 1, 0, 0, 0, '#{@zone}'), make_timestamptz($1 + 1, 1, 1, 0, 0, 0, '#{@zone}')",
        [year]
      )

    {from, to}
  end

  defp one(id), do: id |> List.wrap() |> Archive.rows() |> List.first()

  defp readable_one(id, perms) do
    case Repo.query!(
           "SELECT 1 FROM archive_messages WHERE id = $1 AND permission_channel_id = ANY($2)",
           [id, perms]
         ).rows do
      [_] -> one(id)
      _ -> nil
    end
  end

  defp cached(key, ttl, fun) do
    now = System.monotonic_time(:millisecond)

    case :ets.whereis(@cache) != :undefined && :ets.lookup(@cache, key) do
      [{_, at, value}] when now - at < ttl ->
        value

      _ ->
        value = fun.()
        if :ets.whereis(@cache) != :undefined, do: :ets.insert(@cache, {key, now, value})
        value
    end
  end
end
