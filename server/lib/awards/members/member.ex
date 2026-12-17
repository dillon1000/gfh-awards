defmodule Awards.Members.Member do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: false}
  schema "guild_members" do
    field :username, :string
    field :global_name, :string
    field :nick, :string
    field :avatar, :string
    field :guild_avatar, :string
    field :role_ids, {:array, :string}, default: []
    field :joined_at, :utc_datetime_usec
    field :premium_since, :utc_datetime_usec
    field :is_bot, :boolean, default: false
    field :in_guild, :boolean, default: true
    field :left_at, :utc_datetime_usec
    field :first_seen_at, :utc_datetime_usec
    field :last_synced_at, :utc_datetime_usec
    field :raw, :map
    timestamps(type: :utc_datetime_usec)
  end

  def display_name(%__MODULE__{} = m), do: m.nick || m.global_name || m.username

  def avatar_url(%__MODULE__{} = m) do
    guild = Application.get_env(:awards, :discord)[:guild_id]

    cond do
      m.guild_avatar -> "https://cdn.discordapp.com/guilds/#{guild}/users/#{m.id}/avatars/#{m.guild_avatar}.png?size=128"
      m.avatar -> "https://cdn.discordapp.com/avatars/#{m.id}/#{m.avatar}.png?size=128"
      true -> nil
    end
  end
end
