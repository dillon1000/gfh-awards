defmodule Awards.Accounts.User do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: false}
  schema "users" do
    field :username, :string
    field :global_name, :string
    field :avatar, :string
    field :locale, :string
    field :first_login_at, :utc_datetime_usec
    field :last_login_at, :utc_datetime_usec
    field :login_count, :integer, default: 0
    timestamps(type: :utc_datetime_usec)
  end
end
