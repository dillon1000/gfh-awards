defmodule Awards.Archive do
  @moduledoc """
  The server's message history with an embedding per message, for search by meaning and for
  suggesting messages for awards.

  Searches only ever look at messages in channels the member can read (by
  `permission_channel_id`, the parent channel for threads), and filter before ranking. Ranking
  blends three lists with reciprocal rank fusion: messages nearest the query vector, keyword
  matches, and the best message from each of the nearest conversations. Labels the query names
  nudge matching messages up.
  """

  import Ecto.Query

  alias Awards.{Embeddings, Messages, Repo, Rerank}
  alias Awards.Seasons.Award

  @page 50
  @pool 200
  @conversations 30
  @rrf 60
  @order_ttl_ms 10 * 60 * 1000
  @loaded_ttl_ms 10 * 60 * 1000
  @suggestions_per_award 24
  @shown 6

  @labels ~w(racist antisemitic homophobic transphobic sexist ableist shameful harassment violent cancellable)

  # What a phrase has to contain to count as asking for a label.
  @label_words %{
    "racist" => ~w(racis),
    "antisemitic" => ~w(antisemit jew),
    "homophobic" => ~w(homophob),
    "transphobic" => ~w(transphob),
    "sexist" => ~w(sexis misogyn),
    "ableist" => ~w(ableis),
    "shameful" => ~w(shame cringe embarrass),
    "harassment" => ~w(harass bully),
    "violent" => ~w(violen threat),
    "cancellable" => ~w(cancel problematic offensive)
  }

  # Filters only Discord's own search understands. With any of these set, search stays on Discord.
  @discord_only ~w(has embed_type embed_provider link_hostname attachment_filename attachment_extension
                   pinned mention_everyone slop replied_to_user_id replied_to_message_id mentions_role_id author_type)

  def labels, do: @labels
  def page_size, do: @page

  @doc "Whether the archive is loaded and queries can be embedded."
  def available?, do: Embeddings.enabled?() and loaded?()

  def loaded? do
    key = {__MODULE__, :loaded}
    now = System.monotonic_time(:millisecond)

    case :persistent_term.get(key, nil) do
      {at, value} when now - at < @loaded_ttl_ms ->
        value

      _ ->
        value =
          try do
            Repo.exists?(from(m in "archive_messages", select: 1))
          rescue
            _ -> false
          end

        :persistent_term.put(key, {now, value})
        value
    end
  end

  @doc "Whether a search should run on the archive rather than Discord."
  def handles?(filters) do
    content = String.trim(filters["content"] || "")
    labels = list(filters["labels"])

    available?() and
      Enum.all?(@discord_only, &(list(filters[&1]) == [] and blank?(filters[&1]))) and
      ((filters["sort_by"] == "relevance" and content != "") or labels != [])
  end

  defp blank?(v) when is_binary(v), do: String.trim(v) == ""
  defp blank?(v), do: is_nil(v) or v == false

  # Search

  @doc """
  Searches the archive for a member, with the same filter names as Discord search plus
  `labels` (a label, or "-label" to leave it out). Returns a page in Discord search's shape.
  """
  def search(user_id, filters) do
    offset = filters["offset"] |> int(0) |> max(0)
    scope = scope(user_id, filters)

    if scope.perms == [] do
      {:ok, page([], 0, offset, %{})}
    else
      content = String.trim(filters["content"] || "")

      cond do
        content != "" and filters["sort_by"] == "relevance" ->
          ranked(user_id, content, scope, filters, offset)

        true ->
          listed(scope, filters, offset)
      end
    end
  end

  defp ranked(user_id, content, scope, filters, offset) do
    key =
      {__MODULE__, :order,
       :erlang.phash2({user_id, content, Map.drop(filters, ["offset", "attempt"])})}

    now = System.monotonic_time(:millisecond)

    ids =
      case :persistent_term.get(key, nil) do
        {at, ids} when now - at < @order_ttl_ms -> {:ok, ids}
        _ -> rank(content, scope)
      end

    with {:ok, ids} <- ids do
      :persistent_term.put(key, {now, ids})
      slice = ids |> Enum.drop(offset) |> Enum.take(@page)
      {:ok, page(rows(slice), length(ids), offset, scope.channels)}
    end
  end

  @doc false
  def rank(content, scope) do
    with {:ok, vector} <- Embeddings.query(content) do
      q = Embeddings.literal(vector)
      {where, params} = conditions(scope, 3)

      sql = """
      WITH v AS (
        SELECT id, row_number() OVER (ORDER BY d) AS r FROM (
          SELECT m.id, m.embedding <#> $1::text::halfvec AS d FROM archive_messages m
          WHERE #{where} ORDER BY d LIMIT #{@pool}) x
      ), k AS (
        SELECT id, row_number() OVER (ORDER BY s DESC) AS r FROM (
          SELECT m.id, ts_rank_cd(m.search, websearch_to_tsquery('english', $2)) AS s FROM archive_messages m
          WHERE m.search @@ websearch_to_tsquery('english', $2) AND #{where} ORDER BY s DESC LIMIT #{@pool}) y
      ), cc AS (
        SELECT c.id, c.embedding <#> $1::text::halfvec AS d FROM archive_conversations c
        WHERE c.permission_channel_id = ANY($3) ORDER BY d LIMIT #{@conversations}
      ), c AS (
        SELECT best.id, row_number() OVER (ORDER BY cc.d) AS r FROM cc
        CROSS JOIN LATERAL (
          SELECT m.id FROM archive_messages m WHERE m.conversation_id = cc.id AND #{where}
          ORDER BY m.embedding <#> $1::text::halfvec LIMIT 1) best
      ), fused AS (
        SELECT id, sum(w / (#{@rrf} + r))::float8 AS score FROM (
          SELECT id, r, 1.0 AS w FROM v
          UNION ALL SELECT id, r, 0.8 FROM k
          UNION ALL SELECT id, r, 0.5 FROM c) u
        GROUP BY id
      )
      SELECT f.id, f.score, m.scores FROM fused f JOIN archive_messages m ON m.id = f.id
      ORDER BY f.score DESC LIMIT #{@pool}
      """

      result =
        Repo.transaction(fn ->
          Repo.query!("SET LOCAL hnsw.ef_search = 200")
          Repo.query!("SET LOCAL hnsw.iterative_scan = relaxed_order")
          Repo.query!(sql, [q, content | params])
        end)

      case result do
        {:ok, %{rows: rows}} ->
          wanted = asked_labels(content)

          {:ok,
           rows
           |> Enum.map(fn [id, score, scores] -> {id, score + boost(scores, wanted)} end)
           |> Enum.sort_by(&(-elem(&1, 1)))
           |> Enum.map(&elem(&1, 0))}

        {:error, reason} ->
          {:error, :unavailable, "Search failed: #{inspect(reason)}"}
      end
    end
  end

  defp listed(scope, filters, offset) do
    {where, params} = conditions(scope, 1)
    labels = scope.labels

    order =
      cond do
        filters["sort_by"] == "relevance" and labels != [] ->
          "GREATEST(" <>
            Enum.map_join(labels, ", ", &"COALESCE((m.scores->>'score_#{&1}')::float, 0)") <>
            ") DESC"

        filters["sort_order"] == "asc" ->
          "m.sent_at ASC"

        true ->
          "m.sent_at DESC"
      end

    %{rows: [[total]]} =
      Repo.query!("SELECT count(*) FROM archive_messages m WHERE #{where}", params)

    %{rows: ids} =
      Repo.query!(
        "SELECT m.id FROM archive_messages m WHERE #{where} ORDER BY #{order}, m.id LIMIT #{@page} OFFSET #{offset}",
        params
      )

    {:ok, page(rows(List.flatten(ids)), total, offset, scope.channels)}
  end

  # Which messages a member may see, and the filters that narrow them, as SQL over `m`.
  defp scope(user_id, filters) do
    all = Messages.channels()
    readable = Messages.readable_ids(user_id, all)

    readable =
      if filters["include_nsfw"] in [true, "true"],
        do: readable,
        else: MapSet.reject(readable, &(all[&1]["nsfw"] == true))

    perms = MapSet.to_list(readable)
    picked = list(filters["channel_id"])

    {labels, unlabels} =
      list(filters["labels"]) |> Enum.split_with(&(not String.starts_with?(&1, "-")))

    %{
      channels: all,
      perms: perms,
      picked: picked,
      authors: list(filters["author_id"]),
      mentions: list(filters["mentions"]),
      after: date(filters["after"]),
      before: date(filters["before"]),
      labels: Enum.filter(labels, &(&1 in @labels)),
      unlabels:
        unlabels |> Enum.map(&String.trim_leading(&1, "-")) |> Enum.filter(&(&1 in @labels))
    }
  end

  defp conditions(scope, first) do
    clauses = [
      {"m.permission_channel_id = ANY($?)", scope.perms},
      scope.picked != [] &&
        {"(m.permission_channel_id = ANY($?) OR m.channel_id = ANY($?))",
         [scope.picked, scope.picked]},
      scope.authors != [] && {"m.author_id = ANY($?)", scope.authors},
      scope.mentions != [] &&
        {"m.text LIKE ANY($?)", Enum.flat_map(scope.mentions, &["%<@#{&1}>%", "%<@!#{&1}>%"])},
      scope.after && {"m.sent_at >= $?", scope.after},
      scope.before && {"m.sent_at < $?", DateTime.add(scope.before, 86_400)},
      scope.labels != [] && {"m.labels && $?", scope.labels},
      scope.unlabels != [] && {"NOT (m.labels && $?)", scope.unlabels}
    ]

    {sql, params, _} =
      clauses
      |> Enum.filter(& &1)
      |> Enum.reduce({[], [], first}, fn {clause, value}, {sql, params, n} ->
        values = if String.contains?(clause, "OR"), do: value, else: [value]

        {clause, n} =
          Enum.reduce(values, {clause, n}, fn _, {c, n} ->
            {String.replace(c, "$?", "$#{n}", global: false), n + 1}
          end)

        {[clause | sql], params ++ values, n}
      end)

    {sql |> Enum.reverse() |> Enum.join(" AND "), params}
  end

  defp page(messages, total, offset, _channels) do
    %{
      messages: messages,
      total: total,
      offset: offset,
      page_size: @page,
      indexing: false,
      retry_after: nil,
      source: "archive"
    }
  end

  @columns "m.id, m.channel_id, m.permission_channel_id, m.channel_name, m.author_id, m.author_name, m.sent_at, m.text, m.context, m.labels, m.scores"

  @doc "Archive messages by id, as message snapshots, in the order given."
  def rows([]), do: []

  def rows(ids) do
    %{rows: rows} =
      Repo.query!("SELECT #{@columns} FROM archive_messages m WHERE m.id = ANY($1)", [ids])

    snapshots(rows, ids)
  end

  defp snapshots(rows, ids) do
    raws =
      Map.new(rows, fn [id, channel_id, _perm, _name, author_id, author_name, sent_at, text | _] =
                         row ->
        {id,
         {row,
          %{
            "id" => id,
            "channel_id" => channel_id,
            "author" => %{"id" => author_id, "username" => author_name},
            "content" => text,
            "timestamp" => DateTime.to_iso8601(sent_at),
            "mentions" => []
          }}}
      end)

    ctx = Messages.context(raws |> Map.values() |> Enum.map(&elem(&1, 1)), Messages.channels())

    for id <- ids, {row, raw} = raws[id] || {nil, nil}, row do
      [_id, channel_id, perm, name, _aid, _aname, _sent, _text, context, labels, scores] = row
      snap = Messages.snapshot(raw, ctx)
      {parent_name, channel_name} = names(name)

      snap =
        if is_nil(snap.channel_name) do
          thread? = channel_id != perm

          Map.merge(snap, %{
            channel_name: channel_name,
            parent_id: (thread? && perm) || nil,
            parent_name: (thread? && parent_name) || nil
          })
        else
          snap
        end

      Map.merge(snap, %{labels: labels, label_scores: label_scores(scores), context: context})
    end
  end

  # "#parent › thread" or "#channel"
  defp names(nil), do: {nil, nil}

  defp names(name) do
    case name |> String.trim_leading("#") |> String.split(" › ", parts: 2) do
      [parent, thread] -> {parent, thread}
      [channel] -> {nil, channel}
    end
  end

  defp label_scores(scores) when is_map(scores) do
    for l <- @labels,
        s = scores["score_" <> l],
        is_number(s),
        s >= 0.5,
        into: %{},
        do: {l, Float.round(s * 1.0, 2)}
  end

  defp label_scores(_), do: %{}

  @doc "The labels a phrase asks about, by the words it uses."
  def asked_labels(phrase) do
    words = String.downcase(phrase)
    for {label, stems} <- @label_words, Enum.any?(stems, &String.contains?(words, &1)), do: label
  end

  defp boost(_scores, []), do: 0.0

  defp boost(scores, wanted) when is_map(scores) do
    wanted |> Enum.map(&(scores["score_" <> &1] || 0)) |> Enum.max() |> Kernel.*(0.02)
  end

  defp boost(_, _), do: 0.0

  # Suggestions

  @doc """
  Works out suggested messages for every message award in a season. Each award's name,
  description and admin-only search description make the query. Candidates are reranked, then
  handed out best score first so no message is suggested for two awards.
  """
  def suggest_season(season_id) do
    awards =
      Repo.all(from a in Award, where: a.season_id == ^season_id and a.nominee_type == "message")

    if awards == [] or not available?() do
      :ok
    else
      picks =
        awards
        |> Enum.map(&{&1, candidates(&1)})
        |> Enum.flat_map(fn {a, list} ->
          Enum.map(list, fn {id, score} -> {a.id, id, score} end)
        end)
        |> Enum.sort_by(&(-elem(&1, 2)))
        |> Enum.reduce({MapSet.new(), %{}}, fn {award_id, id, score}, {used, acc} ->
          taken = Map.get(acc, award_id, [])

          if MapSet.member?(used, id) or length(taken) >= @suggestions_per_award,
            do: {used, acc},
            else: {MapSet.put(used, id), Map.put(acc, award_id, taken ++ [{id, score}])}
        end)
        |> elem(1)

      now = DateTime.utc_now()

      Repo.transaction(fn ->
        Repo.delete_all(
          from s in "award_suggestions", where: s.award_id in ^Enum.map(awards, & &1.id)
        )

        rows =
          for {award_id, list} <- picks, {{id, score}, i} <- Enum.with_index(list) do
            %{
              award_id: award_id,
              message_id: id,
              score: score * 1.0,
              position: i,
              inserted_at: now
            }
          end

        Repo.insert_all("award_suggestions", rows)
      end)

      :ok
    end
  end

  @doc "The phrase an award's suggestions come from."
  def award_query(%Award{} = a) do
    [a.title, a.description, a.search_description]
    |> Enum.reject(&(&1 in [nil, ""]))
    |> Enum.join("\n")
  end

  defp candidates(%Award{} = award) do
    phrase = award_query(award)
    all = Messages.channels()
    nsfw = for {id, c} <- all, c["nsfw"] == true, do: id

    with {:ok, vector} <- Embeddings.query(phrase) do
      wanted = asked_labels(phrase)

      select = """
      SELECT m.id, -(m.embedding <#> $1::text::halfvec) AS sim, m.scores, m.text, m.context, m.author_name, m.channel_name
      FROM archive_messages m WHERE NOT (m.permission_channel_id = ANY($2))
      AND length(m.text) >= 15 AND m.text !~ '^\\s*https?://\\S+\\s*$'
      """

      # Awards that name a label also draw from the messages most strongly labelled that way.
      by_label =
        if wanted == [],
          do: "",
          else:
            "ORDER BY GREATEST(" <>
              Enum.map_join(wanted, ", ", &"COALESCE((m.scores->>'score_#{&1}')::float, 0)") <>
              ") DESC LIMIT 60"

      {:ok, rows} =
        Repo.transaction(fn ->
          Repo.query!("SET LOCAL hnsw.ef_search = 200")
          Repo.query!("SET LOCAL hnsw.iterative_scan = relaxed_order")
          params = [Embeddings.literal(vector), nsfw]

          near =
            Repo.query!(select <> "ORDER BY m.embedding <#> $1::text::halfvec LIMIT 100", params).rows

          labelled = if by_label == "", do: [], else: Repo.query!(select <> by_label, params).rows
          Enum.uniq_by(near ++ labelled, &hd/1)
        end)

      fused =
        rows
        |> Enum.map(fn [id, sim, scores | _] = row ->
          {id, sim + boost(scores, wanted) * 15, row}
        end)
        |> Enum.sort_by(&(-elem(&1, 1)))

      docs =
        fused
        |> Enum.take(50)
        |> Enum.map(fn {id, _, [_, _, _, text, context, author, channel]} ->
          %{
            "id" => id,
            "content" => text,
            "context" => context,
            "author" => %{"display_name" => author},
            "channel_name" => channel
          }
        end)

      case Rerank.messages(phrase, docs) do
        {:ok, order} when order != [] ->
          reranked = Enum.map(order, &{&1.id, (&1.score || 0) + 1.0})
          seen = MapSet.new(order, & &1.id)
          reranked ++ for({id, s, _} <- fused, not MapSet.member?(seen, id), do: {id, s})

        _ ->
          Enum.map(fused, fn {id, s, _} -> {id, s} end)
      end
    else
      _ -> []
    end
  end

  @doc """
  A few suggestions for one member: only from channels they can read, never something already on
  the award, and a stable mix per member so people don't all see the same handful.
  """
  def suggestions(%Award{} = award, user_id, taken_ids \\ []) do
    readable = Messages.readable_ids(user_id) |> MapSet.to_list()

    if readable == [] do
      []
    else
      %{rows: rows} =
        Repo.query!(
          """
          SELECT s.message_id FROM award_suggestions s JOIN archive_messages m ON m.id = s.message_id
          WHERE s.award_id = $1 AND m.permission_channel_id = ANY($2) AND NOT (s.message_id = ANY($3))
          ORDER BY s.position LIMIT #{@shown * 3}
          """,
          [award.id, readable, taken_ids]
        )

      rows
      |> List.flatten()
      |> Enum.with_index()
      |> Enum.sort_by(fn {id, _} -> :erlang.phash2({user_id, award.id, id}) end)
      |> Enum.take(@shown)
      |> Enum.sort_by(&elem(&1, 1))
      |> Enum.map(&elem(&1, 0))
      |> rows()
    end
  end

  def suggested?(award_id),
    do: Repo.exists?(from s in "award_suggestions", where: s.award_id == ^award_id, select: 1)

  defp date(v) when is_binary(v) and v != "" do
    case Date.from_iso8601(String.slice(v, 0, 10)) do
      {:ok, d} -> DateTime.new!(d, ~T[00:00:00], "Etc/UTC")
      _ -> nil
    end
  end

  defp date(_), do: nil

  defp int(v, _default) when is_integer(v), do: v

  defp int(v, default) when is_binary(v) do
    case Integer.parse(v) do
      {n, _} -> n
      :error -> default
    end
  end

  defp int(_, default), do: default

  defp list(nil), do: []
  defp list(v) when is_list(v), do: v |> Enum.map(&to_string/1) |> clean()
  defp list(v) when is_binary(v), do: v |> String.split(",") |> clean()
  defp list(_), do: []

  defp clean(values), do: values |> Enum.map(&String.trim/1) |> Enum.reject(&(&1 == ""))
end
