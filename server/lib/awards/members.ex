defmodule Awards.Members do
  import Ecto.Query

  alias Awards.Repo
  alias Awards.Members.{Member, Role, SyncRun}

  def get(id), do: Repo.get(Member, id)

  def roles do
    Role |> where([r], is_nil(r.deleted_at)) |> order_by(desc: :position) |> Repo.all()
  end

  def roles_by_id, do: Map.new(Repo.all(Role), &{&1.id, &1})

  def by_ids(ids) do
    Member |> where([m], m.id in ^Enum.uniq(ids)) |> Repo.all() |> Map.new(&{&1.id, &1})
  end

  def search(params) do
    limit = params |> Map.get("limit", "50") |> to_int(50) |> min(200)
    offset = params |> Map.get("offset", "0") |> to_int(0)

    query =
      Member
      |> where([m], m.in_guild and not m.is_bot)
      |> filter_q(params["q"])
      |> filter_role(params["role"])

    total = Repo.aggregate(query, :count)

    members =
      query
      |> order_by([m], asc: fragment("lower(coalesce(?, ?, ?))", m.nick, m.global_name, m.username))
      |> limit(^limit)
      |> offset(^offset)
      |> Repo.all()

    {members, total}
  end

  defp filter_q(query, q) when q in [nil, ""], do: query

  defp filter_q(query, q) do
    like = "%" <> String.replace(String.downcase(q), ~w(% _ \\), &("\\" <> &1)) <> "%"

    where(
      query,
      [m],
      m.id == ^q or
        fragment("lower(coalesce(?,'') || ' ' || coalesce(?,'') || ' ' || ?) LIKE ?", m.nick, m.global_name, m.username, ^like)
    )
  end

  defp filter_role(query, role) when role in [nil, ""], do: query
  defp filter_role(query, role), do: where(query, [m], ^role in m.role_ids)

  def role_member_counts do
    Member
    |> where([m], m.in_guild and not m.is_bot)
    |> select([m], fragment("unnest(?)", m.role_ids))
    |> Repo.all()
    |> Enum.frequencies()
  end

  def sync_runs(limit \\ 20) do
    SyncRun |> order_by(desc: :id) |> limit(^limit) |> Repo.all()
  end

  @doc "Upserts one member from a Discord guild member payload (used at login)."
  def upsert_from_payload(payload) do
    now = DateTime.utc_now()
    attrs = Awards.Members.Sync.attrs(payload, now)

    Repo.insert!(struct(Member, Map.put(attrs, :first_seen_at, now)),
      on_conflict: {:replace, Map.keys(attrs) -- [:id]},
      conflict_target: :id,
      returning: true
    )
  end

  defp to_int(v, _d) when is_integer(v), do: v

  defp to_int(v, d) do
    case Integer.parse(to_string(v)) do
      {n, _} when n >= 0 -> n
      _ -> d
    end
  end
end
