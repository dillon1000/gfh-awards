defmodule Awards.Accounts do
  import Ecto.Query
  import Bitwise

  alias Awards.Repo
  alias Awards.Accounts.User
  alias Awards.Members.{Member, Role}

  def get_user(nil), do: nil
  def get_user(id), do: Repo.get(User, id)

  def upsert_login(discord_user) do
    now = DateTime.utc_now()

    attrs = %{
      id: discord_user["id"],
      username: discord_user["username"],
      global_name: discord_user["global_name"],
      avatar: discord_user["avatar"],
      locale: discord_user["locale"],
      first_login_at: now,
      last_login_at: now,
      login_count: 1,
      inserted_at: now,
      updated_at: now
    }

    Repo.insert!(struct(User, attrs),
      on_conflict: [
        set: [username: attrs.username, global_name: attrs.global_name, avatar: attrs.avatar, locale: attrs.locale,
          last_login_at: now, updated_at: now],
        inc: [login_count: 1]
      ],
      conflict_target: :id,
      returning: true
    )
  end

  def list_users do
    User |> order_by(desc: :last_login_at) |> Repo.all()
  end

  def login_counts(ids) do
    User |> where([u], u.id in ^ids) |> select([u], {u.id, u.login_count}) |> Repo.all() |> Map.new()
  end

  @administrator 0x8
  @manage_guild 0x20

  @doc "Admins: ADMIN_DISCORD_IDS, plus members whose roles grant Administrator or Manage Server."
  def admin?(nil, _member), do: false

  def admin?(user_id, member) do
    user_id in (Awards.Discord.config(:admin_ids) || []) or role_admin?(member)
  end

  defp role_admin?(%Member{in_guild: true, role_ids: ids}) do
    guild = Awards.Discord.config(:guild_id)

    Role
    |> where([r], (r.id in ^ids or r.id == ^guild) and is_nil(r.deleted_at))
    |> select([r], r.permissions)
    |> Repo.all()
    |> Enum.any?(fn p ->
      perms = String.to_integer(p)
      (perms &&& @administrator) != 0 or (perms &&& @manage_guild) != 0
    end)
  end

  defp role_admin?(_), do: false
end
