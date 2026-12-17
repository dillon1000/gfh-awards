defmodule Awards.Analytics.Event do
  use Ecto.Schema

  schema "events" do
    field :at, :utc_datetime_usec
    field :type, :string
    field :source, :string, default: "server"
    field :actor_id, :string
    field :session_id, :string
    field :path, :string
    field :referrer, :string
    field :user_agent, :string
    field :ip_hash, :string
    field :props, :map, default: %{}
  end
end
