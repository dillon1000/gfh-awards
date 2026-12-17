defmodule Awards.Seasons.Entry do
  @moduledoc """
  A nominee that isn't a member: a free-text write-in, or a Discord message. A message entry keeps
  a snapshot of the message in `message` and links its author in `member_ids`.
  """

  use Ecto.Schema

  schema "award_entries" do
    field :award_id, :id
    field :text, :string
    field :normalized, :string
    field :created_by, :string
    field :hidden, :boolean, default: false
    field :member_ids, {:array, :string}, default: []
    field :message_id, :string
    field :message, :map
    timestamps(type: :utc_datetime_usec)
  end

  def nominee_id(%__MODULE__{id: id}), do: "entry:#{id}"

  def message?(%__MODULE__{message_id: id}), do: is_binary(id)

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
