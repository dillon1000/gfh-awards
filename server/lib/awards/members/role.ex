defmodule Awards.Members.Role do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: false}
  schema "guild_roles" do
    field :name, :string
    field :color, :string
    field :position, :integer, default: 0
    field :permissions, :string, default: "0"
    field :managed, :boolean, default: false
    field :deleted_at, :utc_datetime_usec
    field :raw, :map
    timestamps(type: :utc_datetime_usec)
  end
end
