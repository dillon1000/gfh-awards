defmodule Awards.Members.Sync do
  @moduledoc """
  Pulls roles and members from Discord, upserts them, records every difference as a
  `member_changes` row, and writes one `member_snapshots` row per member per day.
  """

  import Ecto.Query
  require Logger

  alias Awards.{Discord, Repo}
  alias Awards.Members.{Member, MemberChange, Role, SyncRun}

  def run(trigger \\ "cron") do
    now = DateTime.utc_now()
    run = Repo.insert!(%SyncRun{started_at: now, trigger: trigger})

    try do
      sync_roles(now)
      stats = sync_members(run, now)
      snapshot(Date.utc_today())

      run
      |> Ecto.Changeset.change(Map.merge(stats, %{status: "ok", finished_at: DateTime.utc_now()}))
      |> Repo.update!()
      |> tap(&Awards.Analytics.track_server("member_sync", nil, Map.take(&1, [:members_seen, :joins, :leaves, :changes])))
    rescue
      e ->
        Logger.error("Member sync failed: " <> Exception.format(:error, e, __STACKTRACE__))

        run
        |> Ecto.Changeset.change(status: "error", error: Exception.message(e), finished_at: DateTime.utc_now())
        |> Repo.update!()
    end
  end

  defp sync_roles(now) do
    {:ok, roles} = Discord.roles()
    seen = Enum.map(roles, & &1["id"])

    entries =
      Enum.map(roles, fn r ->
        %{
          id: r["id"],
          name: r["name"],
          color: color(r["color"]),
          position: r["position"] || 0,
          permissions: to_string(r["permissions"] || "0"),
          managed: r["managed"] || false,
          deleted_at: nil,
          raw: r,
          inserted_at: now,
          updated_at: now
        }
      end)

    Repo.insert_all(Role, entries,
      on_conflict: {:replace, [:name, :color, :position, :permissions, :managed, :deleted_at, :raw, :updated_at]},
      conflict_target: :id
    )

    from(r in Role, where: r.id not in ^seen and is_nil(r.deleted_at)) |> Repo.update_all(set: [deleted_at: now])
  end

  defp color(0), do: nil
  defp color(nil), do: nil
  defp color(n), do: "#" <> String.pad_leading(Integer.to_string(n, 16), 6, "0")

  def attrs(payload, now) do
    user = payload["user"]

    %{
      id: user["id"],
      username: user["username"],
      global_name: user["global_name"],
      nick: payload["nick"],
      avatar: user["avatar"],
      guild_avatar: payload["avatar"],
      role_ids: payload["roles"] || [],
      joined_at: parse_time(payload["joined_at"]),
      premium_since: parse_time(payload["premium_since"]),
      is_bot: user["bot"] || false,
      in_guild: true,
      left_at: nil,
      last_synced_at: now,
      raw: payload,
      updated_at: now
    }
  end

  defp sync_members(run, now) do
    existing = Member |> Repo.all() |> Map.new(&{&1.id, &1})

    {seen, changes, joins} =
      Discord.members()
      |> Stream.chunk_every(500)
      |> Enum.reduce({MapSet.new(), 0, 0}, fn page, {seen, changes, joins} ->
        rows = Enum.map(page, &attrs(&1, now))
        diffs = Enum.flat_map(rows, &diff(existing[&1.id], &1, run.id, now))
        rows = Enum.map(rows, fn r -> Map.merge(r, %{first_seen_at: first_seen(existing[r.id], now), inserted_at: now}) end)

        Repo.transaction(fn ->
          Repo.insert_all(Member, rows,
            on_conflict: {:replace_all_except, [:id, :first_seen_at, :inserted_at]},
            conflict_target: :id
          )

          diffs |> Enum.chunk_every(1000) |> Enum.each(&Repo.insert_all(MemberChange, &1))
        end)

        new = Enum.count(rows, &(is_nil(existing[&1.id]) or not existing[&1.id].in_guild))
        {Enum.reduce(rows, seen, &MapSet.put(&2, &1.id)), changes + length(diffs), joins + new}
      end)

    gone = existing |> Map.values() |> Enum.filter(&(&1.in_guild and not MapSet.member?(seen, &1.id)))

    if gone != [] do
      ids = Enum.map(gone, & &1.id)
      from(m in Member, where: m.id in ^ids) |> Repo.update_all(set: [in_guild: false, left_at: now, updated_at: now])

      Repo.insert_all(
        MemberChange,
        Enum.map(gone, &%{member_id: &1.id, sync_run_id: run.id, kind: "leave", before: nil, after: nil, at: now})
      )
    end

    %{members_seen: MapSet.size(seen), joins: joins, leaves: length(gone), changes: changes + length(gone)}
  end

  defp first_seen(nil, now), do: now
  defp first_seen(m, _now), do: m.first_seen_at

  @tracked [:username, :global_name, :nick, :avatar, :guild_avatar, :role_ids, :premium_since, :joined_at]

  defp diff(nil, row, run_id, now), do: [change(row.id, "join", nil, Map.take(row, [:username, :joined_at]), run_id, now)]

  defp diff(%Member{} = old, row, run_id, now) do
    rejoin = if old.in_guild, do: [], else: [change(row.id, "rejoin", nil, %{joined_at: row.joined_at}, run_id, now)]

    fields =
      for f <- @tracked, not same?(Map.get(old, f), Map.get(row, f)), not (f == :joined_at and is_nil(Map.get(old, f))) do
        kind =
          case f do
            :role_ids -> "roles"
            :premium_since -> if(is_nil(row.premium_since), do: "boost_end", else: "boost_start")
            other -> Atom.to_string(other)
          end

        {before, aft} =
          if f == :role_ids do
            {%{removed: old.role_ids -- row.role_ids}, %{added: row.role_ids -- old.role_ids}}
          else
            {%{value: Map.get(old, f)}, %{value: Map.get(row, f)}}
          end

        change(row.id, kind, before, aft, run_id, now)
      end

    rejoin ++ fields
  end

  defp same?(%DateTime{} = a, %DateTime{} = b), do: DateTime.compare(a, b) == :eq
  defp same?(a, b), do: a == b

  defp change(id, kind, before, aft, run_id, now),
    do: %{member_id: id, sync_run_id: run_id, kind: kind, before: before, after: aft, at: now}

  defp snapshot(date) do
    exists = from(s in "member_snapshots", where: s.snapshot_date == ^date, select: 1, limit: 1) |> Repo.one()

    unless exists do
      Repo.query!(
        """
        INSERT INTO member_snapshots (snapshot_date, member_id, username, display_name, role_ids, premium, in_guild)
        SELECT $1::date, id, username, coalesce(nick, global_name, username), role_ids, premium_since IS NOT NULL, in_guild
        FROM guild_members
        ON CONFLICT DO NOTHING
        """,
        [date]
      )
    end
  end

  def usec(%DateTime{microsecond: {us, _}} = dt), do: %{dt | microsecond: {us, 6}}

  defp parse_time(nil), do: nil

  defp parse_time(s) do
    case DateTime.from_iso8601(s) do
      {:ok, dt, _} -> usec(dt)
      _ -> nil
    end
  end
end
