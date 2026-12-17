defmodule Awards.Seasons.Entry do
  @moduledoc "A free-text write-in nominee: a quote, meme, moment or anything that isn't a member."

  use Ecto.Schema

  schema "award_entries" do
    field :award_id, :id
    field :text, :string
    field :normalized, :string
    field :created_by, :string
    field :hidden, :boolean, default: false
    field :member_ids, {:array, :string}, default: []
    timestamps(type: :utc_datetime_usec)
  end

  def nominee_id(%__MODULE__{id: id}), do: "entry:#{id}"

  def parse_id("entry:" <> rest) do
    case Integer.parse(rest) do
      {n, ""} -> {:ok, n}
      _ -> :error
    end
  end

  def parse_id(_), do: :error

  @doc "Case, accent, punctuation and whitespace-insensitive key used to merge duplicate text."
  def normalize(text) do
    text
    |> String.downcase()
    |> String.normalize(:nfd)
    |> String.replace(~r/\p{Mn}/u, "")
    |> String.replace(~r/[^\p{L}\p{N}\s]/u, "")
    |> String.replace(~r/\s+/u, " ")
    |> String.trim()
    |> String.slice(0, 250)
  end
end
