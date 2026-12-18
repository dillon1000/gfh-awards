defmodule Awards.WhoSaidIt do
  @moduledoc """
  Who said it: one message the classifier was very sure about, and four people who could have
  said it. Messages come only from channels the viewer can read (the caller leaves nsfw ones out)
  and only from regulars, members still in the server with at least 500 messages that year. Decoys are regulars from the same year, preferring ones who talk in the same channel.
  """

  import Ecto.Query

  alias Awards.Repo
  alias Awards.Members.Member

  @zone "America/Chicago"
  @labels ~w(racist antisemitic homophobic transphobic sexist ableist shameful harassment violent cancellable slur)
  @min_score 0.85
  @max_quoting 0.3
  @channel_messages 100
  @cache __MODULE__
  @ttl_ms 6 * 60 * 60 * 1000
  @salt "who-said-it"
  @token_age 60 * 60

  def init do
    if :ets.whereis(@cache) == :undefined,
      do: :ets.new(@cache, [:named_table, :public, :set, read_concurrency: true])

    :ok
  end

  @doc """
  A round for `user_id`, who can read `perms`, skipping message ids in `seen`. The answer travels
  only inside a signed token, so the page can't read it before guessing.
  """
  def round(user_id, perms, seen \\ []) do
    perms = MapSet.new(perms)
    seen = MapSet.new(seen)
    %{years: years, channels: channels} = regulars()

    pool =
      Enum.filter(pool(), fn m ->
        regulars = Map.get(years, m.year, MapSet.new())

        MapSet.member?(perms, m.perm) and not MapSet.member?(seen, m.id) and
          MapSet.member?(regulars, m.author_id) and MapSet.size(regulars) >= 4
      end)

    case pool do
      [] ->
        nil

      _ ->
        m = Enum.random(pool)
        others = years |> Map.fetch!(m.year) |> MapSet.delete(m.author_id)
        near = channels |> Map.get({m.year, m.perm}, MapSet.new()) |> MapSet.intersection(others)
        picked = near |> MapSet.to_list() |> Enum.take_random(3)

        decoys =
          picked ++
            (others
             |> MapSet.difference(MapSet.new(picked))
             |> MapSet.to_list()
             |> Enum.take_random(3 - length(picked)))

        %{
          id: m.id,
          text: m.text,
          options: Enum.shuffle([m.author_id | decoys]),
          token: sign(user_id, m)
        }
    end
  end

  @doc "Checks a guess against a round's token."
  def guess(user_id, token, pick) do
    case Phoenix.Token.verify(AwardsWeb.Endpoint, @salt, token, max_age: @token_age) do
      {:ok, %{"u" => ^user_id, "m" => id, "a" => answer}} ->
        {:ok, %{id: id, answer: answer, correct: pick == answer}}

      _ ->
        {:error, :invalid}
    end
  end

  defp sign(user_id, m),
    do:
      Phoenix.Token.sign(AwardsWeb.Endpoint, @salt, %{
        "u" => user_id,
        "m" => m.id,
        "a" => m.author_id
      })

  @doc false
  def pool do
    cached(:pool, fn ->
      score =
        Enum.map_join(@labels, ", ", &"coalesce((scores->>'score_#{&1}')::float, 0)")

      %{rows: rows} =
        Repo.query!(
          """
          SELECT id, author_id, permission_channel_id, text,
                 extract(year FROM sent_at AT TIME ZONE '#{@zone}')::int
          FROM archive_messages
          WHERE author_id IS NOT NULL
            AND greatest(#{score}) >= $1
            AND coalesce((scores->>'score_quoting')::float, 0) < $2
            AND char_length(text) BETWEEN 15 AND 280
            AND text !~* 'https?://'
            AND position('```' IN text) = 0
          """,
          [@min_score, @max_quoting],
          timeout: 60_000
        )

      Enum.map(rows, fn [id, author, perm, text, year] ->
        %{id: id, author_id: author, perm: perm, text: text, year: year}
      end)
    end)
  end

  @doc false
  def regulars do
    cached(:regulars, fn ->
      people =
        from(m in Member, where: m.in_guild and not m.is_bot, select: m.id)
        |> Repo.all()
        |> MapSet.new()

      %{rows: rows} =
        Repo.query!(
          """
          SELECT extract(year FROM sent_at AT TIME ZONE '#{@zone}')::int, permission_channel_id, author_id, count(*)
          FROM archive_messages
          WHERE author_id IS NOT NULL
          GROUP BY 1, 2, 3
          """,
          [],
          timeout: 60_000
        )

      rows = Enum.filter(rows, fn [_, _, author, _] -> MapSet.member?(people, author) end)

      years =
        rows
        |> Enum.group_by(fn [year, _, author, _] -> {year, author} end, fn [_, _, _, n] -> n end)
        |> Enum.filter(fn {_, ns} -> Enum.sum(ns) >= min_messages() end)
        |> Enum.group_by(fn {{year, _}, _} -> year end, fn {{_, author}, _} -> author end)
        |> Map.new(fn {year, ids} -> {year, MapSet.new(ids)} end)

      channels =
        rows
        |> Enum.filter(fn [_, _, _, n] -> n >= @channel_messages end)
        |> Enum.group_by(fn [year, perm, _, _] -> {year, perm} end, fn [_, _, author, _] ->
          author
        end)
        |> Map.new(fn {key, ids} -> {key, MapSet.new(ids)} end)

      %{years: years, channels: channels}
    end)
  end

  defp min_messages, do: Application.get_env(:awards, :who_said_it_min_messages, 500)

  defp cached(key, fun) do
    now = System.monotonic_time(:millisecond)

    case :ets.whereis(@cache) != :undefined && :ets.lookup(@cache, key) do
      [{_, at, value}] when now - at < @ttl_ms ->
        value

      _ ->
        value = fun.()
        if :ets.whereis(@cache) != :undefined, do: :ets.insert(@cache, {key, now, value})
        value
    end
  end
end
