defmodule Awards.Seasons.Season do
  use Ecto.Schema
  import Ecto.Changeset

  @statuses ~w(draft nominating voting closed published)
  @visibility ~w(live after_close published)

  schema "seasons" do
    field :slug, :string
    field :title, :string
    field :description, :string, default: ""
    field :status, :string, default: "draft"
    field :banner_emoji, :string, default: "🏆"
    field :results_visibility, :string, default: "after_close"
    field :nominations_open_at, :utc_datetime_usec
    field :nominations_close_at, :utc_datetime_usec
    field :voting_open_at, :utc_datetime_usec
    field :voting_close_at, :utc_datetime_usec
    field :created_by, :string
    has_many :awards, Awards.Seasons.Award, preload_order: [asc: :position, asc: :id]
    timestamps(type: :utc_datetime_usec)
  end

  def statuses, do: @statuses

  def changeset(season, attrs) do
    season
    |> cast(attrs, [:slug, :title, :description, :status, :banner_emoji, :results_visibility,
      :nominations_open_at, :nominations_close_at, :voting_open_at, :voting_close_at])
    |> Awards.Slug.drop_nils([:status, :banner_emoji, :results_visibility])
    |> blank_description()
    |> Awards.Slug.ensure(:title)
    |> validate_required([:slug, :title, :status])
    |> validate_length(:title, max: 120)
    |> validate_format(:slug, ~r/^[a-z0-9][a-z0-9-]{0,62}$/)
    |> validate_inclusion(:status, @statuses)
    |> validate_inclusion(:results_visibility, @visibility)
    |> unique_constraint(:slug)
  end

  defp blank_description(cs) do
    if is_nil(get_field(cs, :description)), do: put_change(cs, :description, ""), else: cs
  end
end
