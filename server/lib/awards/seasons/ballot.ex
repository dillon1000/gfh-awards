defmodule Awards.Seasons.Ballot do
  use Ecto.Schema

  schema "ballots" do
    field :award_id, :id
    field :voter_id, :string
    field :choices, {:array, :map}, default: []
    field :weight, :float, default: 1.0
    timestamps(type: :utc_datetime_usec)
  end
end
