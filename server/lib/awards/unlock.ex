defmodule Awards.Unlock do
  @moduledoc """
  Wrapped and Who said it open once a member has voted on most of the awards they can vote on in
  the latest season that has reached voting. Awards built from nominations don't count, since
  their voting waits for nominations to close. Unlocks are cached for ten minutes; a locked result is
  checked fresh each time so a new ballot opens things straight away.
  """

  import Ecto.Query

  alias Awards.{Repo, Seasons, Voting}
  alias Awards.Seasons.{Ballot, Season}

  @share 0.75
  @cache __MODULE__
  @ttl_ms 10 * 60 * 1000

  def init do
    if :ets.whereis(@cache) == :undefined,
      do: :ets.new(@cache, [:named_table, :public, :set, read_concurrency: true])

    :ok
  end

  def share, do: @share

  @doc "Whether `user_id` has voted enough, with the counts behind it."
  def progress(user_id) do
    now = System.monotonic_time(:millisecond)

    case :ets.whereis(@cache) != :undefined && :ets.lookup(@cache, user_id) do
      [{_, at, value}] when now - at < @ttl_ms ->
        value

      _ ->
        value = compute(user_id)

        if value.required and value.unlocked and :ets.whereis(@cache) != :undefined,
          do: :ets.insert(@cache, {user_id, now, value})

        value
    end
  end

  def unlocked?(user_id), do: progress(user_id).unlocked

  defp compute(user_id) do
    case season() do
      nil ->
        %{required: false, unlocked: true, voted: 0, needed: 0, total: 0, season: nil}

      season ->
        awards = Enum.reject(Seasons.awards(season.id), &(&1.nominee_source == "nominations"))

        votable =
          if season.status == "voting",
            do: Enum.filter(awards, &Voting.status(user_id, Voting.scope(&1)).can_vote),
            else: awards

        ids = Enum.map(votable, & &1.id)

        voted =
          from(b in Ballot,
            where: b.voter_id == ^user_id and b.award_id in ^ids,
            select: count(b.id)
          )
          |> Repo.one()

        total = length(ids)
        needed = ceil(total * @share)

        %{
          required: true,
          unlocked: voted >= needed,
          voted: voted,
          needed: needed,
          total: total,
          season: %{slug: season.slug, title: season.title, status: season.status}
        }
    end
  end

  defp season do
    from(s in Season,
      where: s.status in ["voting", "closed", "published"],
      order_by: [desc: s.id],
      limit: 1
    )
    |> Repo.one()
  end
end
