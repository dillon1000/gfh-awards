defmodule Awards.Accounts do
  import Ecto.Query

  alias Awards.Repo
  alias Awards.Accounts.User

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
        set: [
          username: attrs.username,
          global_name: attrs.global_name,
          avatar: attrs.avatar,
          locale: attrs.locale,
          last_login_at: now,
          updated_at: now
        ],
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
    User
    |> where([u], u.id in ^ids)
    |> select([u], {u.id, u.login_count})
    |> Repo.all()
    |> Map.new()
  end

  @doc "Admins are exactly the users listed in ADMIN_DISCORD_IDS. Discord roles never make anyone an admin."
  def admin?(nil, _member), do: false
  def admin?(user_id, _member), do: user_id in (Awards.Discord.config(:admin_ids) || [])
end
