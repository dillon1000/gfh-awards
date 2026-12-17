defmodule Awards.Seasons.BallotRevision do
  use Ecto.Schema

  schema "ballot_revisions" do
    field :award_id, :id
    field :season_id, :id
    field :voter_id, :string
    field :action, :string
    field :choices, {:array, :map}, default: []
    field :weight, :float, default: 1.0
    field :at, :utc_datetime_usec
  end
end
