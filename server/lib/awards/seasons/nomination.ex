defmodule Awards.Seasons.Nomination do
  use Ecto.Schema

  schema "nominations" do
    field :award_id, :id
    field :nominee_id, :string
    field :nominator_id, :string
    field :source, :string, default: "member"
    field :reason, :string
    timestamps(type: :utc_datetime_usec)
  end
end
