defmodule Awards.Wrapped do
  @moduledoc """
  GFH Wrapped: a member's year on the server, and the server's year, from the message archive and
  what gfh-bot logged. Only messages in channels the viewer can read count. Results are cached for
  half an hour, and the slow work shared by everyone (word counts, conversations, how alike people
  write) for six.
  """

  alias Awards.{Archive, Discord, Embeddings, Messages, Repo}

  @zone "America/Chicago"
  @cache __MODULE__
  @ttl_ms 30 * 60 * 1000
  @word_ttl_ms 6 * 60 * 60 * 1000

  # Left out of the words that set a month apart: the calendar's own words, and anything crude, which
  # says nothing about the month.
  @calendar ~w(january february march april june july august september october november december
                monday tuesday wednesday thursday friday saturday sunday today tomorrow yesterday tonight)
  @crude ~r/^(fuck|shit|bitch|cunt|damn|ass|asshole|dick|cock|piss|kys|horny|fag|nigg|retard|trann|whore|slut|rape|kike|chink|spic)/

  # A channel that goes quiet this long has finished its conversation; the next message starts one.
  @quiet_minutes 20
  # A conversation counts once it has this many messages from more than one person.
  @lively 5
  # Messages someone needs before their writing is compared with everyone else's.
  @voice_min 150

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

  @doc """
  The messages most a member's own: the ones furthest toward what sets their writing apart from
  everyone else's. Short, unflagged and without links, as archive rows.
  """
  def own(user_id, year, perms, count) do
    {from, to} = bounds(year)

    case voices(year, perms).units[user_id] do
      nil ->
        []

      unit ->
        Repo.query!(
          """
          SELECT m.id FROM archive_messages m
          WHERE m.author_id = $1 AND m.sent_at >= $2 AND m.sent_at < $3 AND m.permission_channel_id = ANY($4)
            AND m.labels = '{}' AND char_length(m.text) BETWEEN 40 AND 280 AND m.text !~ 'https?://'
          ORDER BY m.embedding <#> $5::text::halfvec LIMIT $6
          """,
          [user_id, from, to, perms, Embeddings.literal(unit), count]
        ).rows
        |> List.flatten()
        |> Archive.rows()
    end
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
      parts =
        parallel(
          server: fn -> build_server_counts(year, perms) end,
          first: fn -> first_id && one(first_id) end,
          busiest_day: fn -> busiest_day(mine, base) end,
          streak: fn -> streak(mine, base) end,
          heatmap: fn -> heatmap(mine, base) end,
          daily: fn -> daily(mine, base, year) end,
          channels: fn -> channels(mine, base) end,
          mix: fn -> mix(mine, base) end,
          people: fn -> people(mine, base) end,
          labels: fn -> labels(user_id, mine, base, year, perms) end,
          writing: fn -> writing(mine, base, year, perms) end,
          reactions: fn -> reactions(user_id, mine, base, from, to, perms) end,
          replies: fn -> replies(user_id, from, to, perms) end,
          sparks: fn -> sparks(user_id, year, perms) end,
          twin: fn -> twin(user_id, year, perms) end,
          bot: fn -> bot_stats(user_id, year, perms) end
        )

      rank = Enum.find_index(parts.server.posters, &(&1.id == user_id))

      %{
        year: year,
        messages: messages,
        words: words,
        active_days: days,
        rank: rank && rank + 1,
        authors: length(parts.server.posters),
        share: messages / max(parts.server.total, 1),
        first: parts.first,
        busiest_day: parts.busiest_day,
        streak: parts.streak,
        heatmap: parts.heatmap,
        daily: parts.daily,
        channels: parts.channels,
        eras: eras(parts.mix, parts.writing.months),
        people: parts.people,
        labels: parts.labels,
        vocabulary: parts.writing.vocabulary,
        reactions: parts.reactions,
        replies: parts.replies,
        sparks: parts.sparks,
        twin: parts.twin,
        bot: parts.bot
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

  # Messages on each day of the year, January 1 first.
  defp daily(source, params, year) do
    %{rows: rows} =
      Repo.query!(
        "SELECT (m.sent_at AT TIME ZONE '#{@zone}')::date, count(*) FROM #{source} GROUP BY 1",
        params
      )

    counts = Map.new(rows, fn [d, n] -> {d, n} end)
    first = Date.new!(year, 1, 1)

    for i <- 0..(Date.days_in_month(Date.new!(year, 2, 1)) + 336),
        do: Map.get(counts, Date.add(first, i), 0)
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

  defp mix(source, params) do
    Repo.query!(
      """
      SELECT extract(month FROM m.sent_at AT TIME ZONE '#{@zone}')::int, m.permission_channel_id, count(*)
      FROM #{source} GROUP BY 1, 2
      """,
      params
    ).rows
  end

  # The year month by month: how much was said, where (split across the year's biggest channels), and
  # the words that set each month apart.
  defp eras(mix, words) do
    totals =
      mix
      |> Enum.group_by(fn [_, id, _] -> id end, &List.last/1)
      |> Enum.map(fn {id, ns} -> [id, Enum.sum(ns)] end)
      |> Enum.sort_by(&(-List.last(&1)))

    by_month = Enum.group_by(mix, &hd/1, fn [_, id, n] -> {id, n} end)

    homes =
      Map.new(by_month, fn {mo, list} -> {mo, list |> Enum.max_by(&elem(&1, 1)) |> elem(0)} end)

    top = Enum.take(totals, 5)
    wanted = MapSet.new(Enum.map(top, &hd/1) ++ Map.values(homes))
    names = totals |> Enum.filter(&(hd(&1) in wanted)) |> named() |> Map.new(&{&1.id, &1})

    %{
      channels: Enum.map(top, &names[hd(&1)]),
      months:
        for mo <- 1..12 do
          counts = Map.new(Map.get(by_month, mo, []))
          split = Enum.map(top, &Map.get(counts, hd(&1), 0))
          total = counts |> Map.values() |> Enum.sum()
          home = names[homes[mo]]

          %{
            month: mo,
            count: total,
            mix: split ++ [total - Enum.sum(split)],
            home: home && Map.take(home, [:id, :name]),
            words: Map.get(words, mo, [])
          }
        end
    }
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

  # What a member wrote: the words that are theirs more than anyone's, their emoji, and the words that
  # set each of their months apart from the rest of their year.
  defp writing(mine, base, year, perms) do
    %{rows: rows} =
      Repo.query!(
        "SELECT extract(month FROM m.sent_at AT TIME ZONE '#{@zone}')::int, m.text FROM #{mine}",
        base
      )

    texts = Enum.map(rows, &List.last/1)

    # Counted once a message, so one pasted wall of text can't make a word look like a habit.
    by_month =
      Enum.reduce(rows, %{}, fn [mo, text], acc ->
        said = text |> words() |> Enum.uniq()

        Map.update(acc, mo, Map.new(said, &{&1, 1}), fn seen ->
          Enum.reduce(said, seen, fn w, seen -> Map.update(seen, w, 1, &(&1 + 1)) end)
        end)
      end)

    mine_words =
      Enum.reduce(by_month, %{}, fn {_, seen}, acc ->
        Map.merge(acc, seen, fn _, a, b -> a + b end)
      end)

    total_mine = mine_words |> Map.values() |> Enum.sum() |> max(1)
    %{year: {global, total_global}, common: common} = server_words(year, perms)

    signature =
      mine_words
      |> Enum.filter(fn {w, n} -> n >= 8 and w not in @stopwords and not slur?(w) end)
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

    %{
      vocabulary: %{signature: signature, emoji: emoji, swears: swears},
      months: Map.new(by_month, fn {mo, seen} -> {mo, standout(seen, mine_words, common, 3)} end)
    }
  end

  defp slur?(word), do: String.match?(word, ~r/^(fag|nigg|retard|trann|kike|chink|spic)/)

  # The words used far more in one stretch than in the rest of the year, most telling first.
  defp standout(seen, year, common, least) do
    total = seen |> Map.values() |> Enum.sum() |> max(1)
    rest = max((year |> Map.values() |> Enum.sum()) - total, 1)

    seen
    |> Enum.filter(fn {w, n} ->
      n >= least and w not in @stopwords and w not in @calendar and w not in common and
        not String.match?(w, @crude)
    end)
    |> Enum.map(fn {w, n} ->
      lift = n / total / ((max(Map.get(year, w, n), n) - n + 1) / rest)
      {w, lift, n * :math.log(lift)}
    end)
    |> Enum.filter(fn {_, lift, _} -> lift >= 2 end)
    |> Enum.sort_by(&(-elem(&1, 2)))
    |> Enum.take(3)
    |> Enum.map(&elem(&1, 0))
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

  # How often each word was used each month and over the year, in the channels the viewer can read:
  # for picking a member's signature words and the words that set each month apart.
  defp server_words(year, perms) do
    cached({:words, year, :erlang.phash2(perms)}, @word_ttl_ms, fn ->
      {from, to} = bounds(year)
      ids = perms |> Enum.filter(&String.match?(&1, ~r/^\d+$/)) |> Enum.map_join(", ", &"'#{&1}'")

      months =
        1..12
        |> Task.async_stream(
          fn mo ->
            rows =
              if ids == "",
                do: [],
                else:
                  Repo.query!(
                    """
                    SELECT word, ndoc FROM ts_stat($$SELECT to_tsvector('simple', text) FROM archive_messages
                      WHERE sent_at >= '#{DateTime.to_iso8601(from)}' AND sent_at < '#{DateTime.to_iso8601(to)}'
                        AND extract(month FROM sent_at AT TIME ZONE '#{@zone}') = #{mo}
                        AND permission_channel_id IN (#{ids})$$)
                    WHERE ndoc >= 2 AND word ~ '^[a-z]{3,24}$'
                    """,
                    [],
                    timeout: 120_000
                  ).rows

            {mo, Map.new(rows, fn [w, n] -> {w, n} end)}
          end,
          max_concurrency: 4,
          timeout: 120_000
        )
        |> Map.new(fn {:ok, pair} -> pair end)

      counts =
        Enum.reduce(months, %{}, fn {_, seen}, acc ->
          Map.merge(acc, seen, fn _, a, b -> a + b end)
        end)

      common =
        counts |> Enum.sort_by(&(-elem(&1, 1))) |> Enum.take(300) |> MapSet.new(&elem(&1, 0))

      %{
        months: months,
        year: {counts, counts |> Map.values() |> Enum.sum() |> max(1)},
        common: common
      }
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

  # Replies the bot logged: who a member answers, who answers them, and the message of theirs that
  # drew the most replies.
  defp replies(user_id, from, to, perms) do
    logged =
      "bot_replies r JOIN archive_messages m ON m.id = r.message_id WHERE m.sent_at >= $2 AND m.sent_at < $3 AND m.permission_channel_id = ANY($4) AND r.target_author_id <> r.author_id"

    base = [user_id, from, to, perms]

    sent =
      Repo.query!(
        "SELECT r.target_author_id, count(*) FROM #{logged} AND r.author_id = $1 GROUP BY 1",
        base
      ).rows
      |> Map.new(fn [id, n] -> {id, n} end)

    received =
      Repo.query!(
        "SELECT r.author_id, count(*) FROM #{logged} AND r.target_author_id = $1 GROUP BY 1",
        base
      ).rows
      |> Map.new(fn [id, n] -> {id, n} end)

    if sent == %{} and received == %{} do
      nil
    else
      top =
        Repo.query!(
          """
          SELECT r.target_id, count(*) FROM #{logged} AND r.target_author_id = $1
            AND EXISTS (SELECT 1 FROM archive_messages t WHERE t.id = r.target_id AND t.permission_channel_id = ANY($4))
          GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 1
          """,
          base
        ).rows

      [[pace]] =
        Repo.query!(
          """
          SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM m.sent_at - t.sent_at))
          FROM bot_replies r JOIN archive_messages m ON m.id = r.message_id JOIN archive_messages t ON t.id = r.target_id
          WHERE m.sent_at >= $2 AND m.sent_at < $3 AND m.permission_channel_id = ANY($4)
            AND r.author_id = $1 AND r.target_author_id <> $1 AND m.sent_at - t.sent_at < interval '1 hour'
          """,
          base
        ).rows

      %{
        sent: sent |> Map.values() |> Enum.sum(),
        received: received |> Map.values() |> Enum.sum(),
        seconds: pace && round(pace),
        people:
          (Map.keys(sent) ++ Map.keys(received))
          |> Enum.uniq()
          |> Enum.map(&%{id: &1, to: Map.get(sent, &1, 0), from: Map.get(received, &1, 0)})
          |> Enum.sort_by(&(-(&1.to + &1.from)))
          |> Enum.take(6),
        top:
          case top do
            [[id, n]] when n >= 2 -> %{message: one(id), count: n}
            _ -> nil
          end
      }
    end
  end

  # Every conversation of the year: a run of messages in one channel with no gap longer than
  # @quiet_minutes, kept when it got going. Who opened it, who had the last word, how big it grew.
  defp conversations(year, perms) do
    cached({:conversations, year, :erlang.phash2(perms)}, @word_ttl_ms, fn ->
      {from, to} = bounds(year)

      Repo.query!(
        """
        WITH s AS (
          SELECT m.id, m.author_id, m.channel_id, m.sent_at,
            CASE WHEN m.sent_at - lag(m.sent_at) OVER w > make_interval(mins => $4) OR lag(m.sent_at) OVER w IS NULL
              THEN 1 ELSE 0 END AS opens
          FROM archive_messages m
          WHERE m.sent_at >= $1 AND m.sent_at < $2 AND m.permission_channel_id = ANY($3)
          WINDOW w AS (PARTITION BY m.channel_id ORDER BY m.sent_at, m.id)
        ), g AS (
          SELECT *, sum(opens) OVER (PARTITION BY channel_id ORDER BY sent_at, id) AS run FROM s
        )
        SELECT (array_agg(id ORDER BY sent_at, id))[1], (array_agg(author_id ORDER BY sent_at, id))[1],
          (array_agg(author_id ORDER BY sent_at DESC, id DESC))[1], count(*), count(DISTINCT author_id),
          min(sent_at), max(sent_at)
        FROM g GROUP BY channel_id, run HAVING count(*) >= $5 AND count(DISTINCT author_id) >= 2
        """,
        [from, to, perms, @quiet_minutes, @lively],
        timeout: 60_000
      ).rows
      |> Enum.map(fn [first, opener, closer, n, people, a, b] ->
        %{
          first: first,
          opener: opener,
          closer: closer,
          messages: n,
          people: people,
          from: a,
          to: b
        }
      end)
    end)
  end

  defp night(c),
    do: %{message: one(c.first), messages: c.messages, people: c.people, from: c.from, to: c.to}

  # How often a member broke a silence and got a conversation out of it, the biggest one, and how
  # often theirs was the last word before the channel went quiet.
  defp sparks(user_id, year, perms) do
    all = conversations(year, perms)
    opened = Enum.filter(all, &(&1.opener == user_id))
    closed = Enum.count(all, &(&1.closer == user_id))

    ranked =
      all
      |> Enum.frequencies_by(& &1.opener)
      |> Enum.sort_by(&(-elem(&1, 1)))
      |> Enum.map(&elem(&1, 0))

    if opened == [] and closed == 0 do
      nil
    else
      best = opened |> Enum.sort_by(&{-&1.messages, &1.first}) |> List.first()
      rank = Enum.find_index(ranked, &(&1 == user_id))

      %{
        opened: length(opened),
        closed: closed,
        rank: rank && rank + 1,
        of: length(ranked),
        quiet_minutes: @quiet_minutes,
        best: best && night(best)
      }
    end
  end

  # How alike people write: each person's messages averaged into one point in the embedding space,
  # with what everyone has in common taken out, so what's left is what makes each voice its own.
  defp voices(year, perms) do
    cached({:voices, year, :erlang.phash2(perms)}, @word_ttl_ms, fn ->
      {from, to} = bounds(year)

      %{rows: rows} =
        Repo.query!(
          """
          SELECT m.author_id, count(*), avg(m.embedding)::text FROM archive_messages m
          WHERE m.sent_at >= $1 AND m.sent_at < $2 AND m.permission_channel_id = ANY($3) AND m.author_id IS NOT NULL
          GROUP BY 1 HAVING count(*) >= $4 ORDER BY 2 DESC, 1
          """,
          [from, to, perms, Application.get_env(:awards, :wrapped, [])[:voice_min] || @voice_min],
          timeout: 120_000
        )

      if length(rows) < 3 do
        %{ids: [], counts: %{}, units: %{}, like: %{}, xy: %{}, here: MapSet.new()}
      else
        ids = Enum.map(rows, &hd/1)
        points = Enum.map(rows, fn [_, _, text] -> Jason.decode!(text) end)
        size = length(points)
        middle = points |> Enum.zip_with(&(Enum.sum(&1) / size))
        units = Enum.map(points, fn p -> p |> Enum.zip_with(middle, &(&1 - &2)) |> unit() end)
        gram = for a <- units, do: for(b <- units, do: dot(a, b))
        [{l1, v1}, {l2, v2}] = axes(gram, 2)
        xs = Enum.map(v1, &(&1 * :math.sqrt(max(l1, 0.0))))
        ys = Enum.map(v2, &(&1 * :math.sqrt(max(l2, 0.0))))
        reach = (xs ++ ys) |> Enum.map(&abs/1) |> Enum.max() |> max(1.0e-9)

        here =
          Repo.query!(
            "SELECT id FROM guild_members WHERE id = ANY($1) AND in_guild AND NOT is_bot",
            [ids]
          ).rows
          |> List.flatten()
          |> MapSet.new()

        %{
          ids: ids,
          counts: Map.new(rows, fn [id, n, _] -> {id, n} end),
          units: Map.new(Enum.zip(ids, units)),
          like: Map.new(Enum.zip(ids, Enum.map(gram, &Map.new(Enum.zip(ids, &1))))),
          xy: Map.new(Enum.zip(ids, Enum.zip_with(xs, ys, &{&1 / reach, &2 / reach}))),
          here: here
        }
      end
    end)
  end

  defp dot(a, b), do: a |> Enum.zip_with(b, &(&1 * &2)) |> Enum.sum()

  defp unit(v) do
    size = :math.sqrt(max(dot(v, v), 1.0e-18))
    Enum.map(v, &(&1 / size))
  end

  # The directions a symmetric matrix stretches most, strongest first, by power iteration.
  defp axes(matrix, count) do
    {found, _} =
      Enum.map_reduce(1..count, matrix, fn _, m ->
        start = m |> Enum.with_index(1) |> Enum.map(fn {_, i} -> :math.sin(i * 1.7) + 0.1 end)
        times = fn v -> Enum.map(m, &dot(&1, v)) end
        v = Enum.reduce(1..100, unit(start), fn _, v -> unit(times.(v)) end)
        strength = dot(v, times.(v))

        rest =
          Enum.zip_with(m, v, fn row, a -> Enum.zip_with(row, v, &(&1 - strength * a * &2)) end)

        {{strength, v}, rest}
      end)

    found
  end

  # How much two voices match, from 0 (opposite) to 1 (the same).
  defp match(voices, a, b), do: Float.round((1 + voices.like[a][b]) / 2, 3)

  # People still on the server are preferred, so a twin is someone you can go and bother.
  defp others(voices, id) do
    rest = Enum.reject(voices.ids, &(&1 == id))

    case Enum.filter(rest, &(&1 in voices.here)) do
      [] -> rest
      present -> present
    end
  end

  # The member whose writing is most like yours, the one least like it, and where the rest sit around
  # you; plus the message of yours that is most your own.
  defp twin(user_id, year, perms) do
    voices = voices(year, perms)
    rest = voices.units[user_id] && others(voices, user_id)

    if rest in [nil, []] do
      nil
    else
      {x, y} = voices.xy[user_id]
      ranked = Enum.sort_by(rest, &(-voices.like[user_id][&1]))
      twin = hd(ranked)
      far = List.last(ranked)

      around =
        ranked
        |> Enum.sort_by(&(-voices.counts[&1]))
        |> Enum.take(14)
        |> Kernel.++([twin, far])
        |> Enum.uniq()
        |> Enum.map(fn id ->
          {ox, oy} = voices.xy[id]

          %{
            id: id,
            match: match(voices, user_id, id),
            angle: Float.round(:math.atan2(oy - y, ox - x), 3)
          }
        end)
        |> Enum.sort_by(&(-&1.match))

      %{
        id: twin,
        match: match(voices, user_id, twin),
        far: if(far != twin, do: %{id: far, match: match(voices, user_id, far)}),
        around: around,
        of: length(voices.ids),
        own: user_id |> own(year, perms, 1) |> List.first()
      }
    end
  end

  # The bot's numbers aren't split by year, so they only show for the year it logged.
  defp bot_stats(user_id, year, perms) do
    rows =
      if bot_logged?(year),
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

  defp bot_logged?(year) do
    Repo.query!(
      "SELECT 1 FROM bot_sources WHERE extract(year FROM starts_at AT TIME ZONE '#{@zone}') = $1 LIMIT 1",
      [year]
    ).rows != []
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

    talks = conversations(year, perms)
    by = fn key -> talks |> Enum.frequencies_by(key) |> top(5) end
    %{months: words, year: {all_words, _}, common: common} = server_words(year, perms)
    logged = bot_server(year)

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
      emoji: emoji,
      daily: daily(all, base, year),
      eras:
        eras(
          mix(all, base),
          Map.new(words, fn {mo, seen} -> {mo, standout(seen, all_words, common, 12)} end)
        ),
      nights:
        talks |> Enum.sort_by(&{-&1.messages, &1.first}) |> Enum.take(3) |> Enum.map(&night/1),
      conversations: length(talks),
      openers: by.(& &1.opener),
      closers: by.(& &1.closer),
      quiet_minutes: @quiet_minutes,
      voices: voice_map(year, perms),
      replies: reply_web(base),
      soundtrack: logged["soundtrack"],
      activities: logged["activities"] || []
    }
  end

  defp top(counts, n),
    do:
      counts
      |> Enum.sort_by(&{-elem(&1, 1), elem(&1, 0)})
      |> Enum.take(n)
      |> Enum.map(fn {id, c} -> %{id: id, count: c} end)

  # Everyone's writing on one map, close together when they write alike, and the two who are closest.
  defp voice_map(year, perms) do
    voices = voices(year, perms)

    pairs =
      for a <- voices.ids, b <- voices.ids, a < b, do: {a, b, voices.like[a][b]}

    case Enum.sort_by(pairs, &(-elem(&1, 2))) do
      [] ->
        nil

      [{a, b, _} | _] ->
        %{
          people:
            Enum.map(voices.ids, fn id ->
              {x, y} = voices.xy[id]
              %{id: id, x: Float.round(x, 3), y: Float.round(y, 3), count: voices.counts[id]}
            end),
          pair: %{a: a, b: b, match: match(voices, a, b)}
        }
    end
  end

  # Who replies to whom, among the people who reply the most.
  defp reply_web(base) do
    %{rows: rows} =
      Repo.query!(
        """
        SELECT r.author_id, r.target_author_id, count(*) FROM bot_replies r JOIN archive_messages m ON m.id = r.message_id
        WHERE m.sent_at >= $1 AND m.sent_at < $2 AND m.permission_channel_id = ANY($3) AND r.target_author_id <> r.author_id
        GROUP BY 1, 2
        """,
        base
      )

    if rows == [] do
      nil
    else
      volume =
        Enum.reduce(rows, %{}, fn [a, b, n], acc ->
          acc |> Map.update(a, n, &(&1 + n)) |> Map.update(b, n, &(&1 + n))
        end)

      people = top(volume, 12)
      shown = MapSet.new(people, & &1.id)

      links =
        rows
        |> Enum.filter(fn [a, b, _] -> a in shown and b in shown end)
        |> Enum.group_by(fn [a, b, _] -> {min(a, b), max(a, b)} end)
        |> Enum.map(fn {{a, b}, list} ->
          to = fn from ->
            list |> Enum.filter(&(hd(&1) == from)) |> Enum.map(&List.last/1) |> Enum.sum()
          end

          %{a: a, b: b, ab: to.(a), ba: to.(b), count: to.(a) + to.(b)}
        end)
        |> Enum.sort_by(&{-&1.count, &1.a, &1.b})

      %{total: rows |> Enum.map(&List.last/1) |> Enum.sum(), people: people, links: links}
    end
  end

  # What the bot saw across the whole server: only for the year it logged.
  defp bot_server(year) do
    if bot_logged?(year),
      do:
        Repo.query!("SELECT name, data FROM bot_server_stats").rows
        |> Map.new(fn [k, v] -> {k, v} end),
      else: %{}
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

  # Runs each part at once and gathers them by name.
  defp parallel(parts) do
    parts
    |> Task.async_stream(fn {name, part} -> {name, part.()} end,
      max_concurrency: 6,
      timeout: 120_000
    )
    |> Map.new(fn {:ok, pair} -> pair end)
  end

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
