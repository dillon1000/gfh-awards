defmodule Awards.Seasons.Award do
  use Ecto.Schema
  import Ecto.Changeset

  @methods ~w(plurality star ranked approval score tier text)
  @sources ~w(any_member nominations fixed open)
  @types ~w(member entry mixed message)

  @default_tiers [
    %{"key" => "S", "label" => "S", "points" => 5, "color" => "#ff7f7f"},
    %{"key" => "A", "label" => "A", "points" => 4, "color" => "#ffbf7f"},
    %{"key" => "B", "label" => "B", "points" => 3, "color" => "#ffdf7f"},
    %{"key" => "C", "label" => "C", "points" => 2, "color" => "#bfff7f"},
    %{"key" => "D", "label" => "D", "points" => 1, "color" => "#7fbfff"},
    %{"key" => "F", "label" => "F", "points" => 0, "color" => "#bf7fbf"}
  ]

  schema "awards" do
    belongs_to :season, Awards.Seasons.Season
    field :slug, :string
    field :title, :string
    field :description, :string, default: ""
    field :search_description, :string, default: ""
    field :emoji, :string, default: "🏅"
    field :position, :integer, default: 0
    field :method, :string, default: "plurality"
    field :ranked_mode, :string, default: "irv"
    field :max_choices, :integer, default: 1
    field :score_max, :integer, default: 5
    field :tiers, {:array, :map}, default: []
    field :text_max_length, :integer, default: 200
    field :nominee_type, :string, default: "member"
    field :nominee_source, :string, default: "nominations"
    field :min_nominations, :integer, default: 1
    field :nominations_per_voter, :integer, default: 3
    field :allow_self_vote, :boolean, default: false
    field :allow_self_nomination, :boolean, default: false
    timestamps(type: :utc_datetime_usec)
  end

  def methods, do: @methods
  def default_tiers, do: @default_tiers

  def tiers(%__MODULE__{tiers: []}), do: @default_tiers
  def tiers(%__MODULE__{tiers: tiers}), do: tiers

  def entries?(%__MODULE__{nominee_type: t}), do: t in ["entry", "mixed", "message"]
  def members?(%__MODULE__{nominee_type: t}), do: t in ["member", "mixed"]
  def messages?(%__MODULE__{nominee_type: t}), do: t == "message"

  def changeset(award, attrs) do
    award
    |> cast(attrs, [
      :slug,
      :title,
      :description,
      :search_description,
      :emoji,
      :position,
      :method,
      :ranked_mode,
      :max_choices,
      :score_max,
      :tiers,
      :text_max_length,
      :nominee_type,
      :nominee_source,
      :min_nominations,
      :nominations_per_voter,
      :allow_self_vote,
      :allow_self_nomination
    ])
    |> Awards.Slug.drop_nils([
      :emoji,
      :position,
      :method,
      :ranked_mode,
      :max_choices,
      :score_max,
      :tiers,
      :text_max_length,
      :nominee_type,
      :nominee_source,
      :min_nominations,
      :nominations_per_voter,
      :allow_self_vote,
      :allow_self_nomination
    ])
    |> blank_description()
    |> Awards.Slug.ensure(:title)
    |> validate_required([:slug, :title, :method, :nominee_source])
    |> validate_length(:title, max: 120)
    |> validate_length(:search_description, max: 2000)
    |> validate_format(:slug, ~r/^[a-z0-9][a-z0-9-]{0,62}$/)
    |> validate_inclusion(:method, @methods)
    |> validate_inclusion(:nominee_source, @sources)
    |> validate_inclusion(:nominee_type, @types)
    |> validate_inclusion(:ranked_mode, ~w(irv borda))
    |> validate_number(:text_max_length,
      greater_than_or_equal_to: 10,
      less_than_or_equal_to: 1000
    )
    |> validate_tiers()
    |> validate_source()
    |> validate_number(:max_choices, greater_than_or_equal_to: 1, less_than_or_equal_to: 25)
    |> validate_number(:score_max, greater_than_or_equal_to: 2, less_than_or_equal_to: 10)
    |> validate_number(:min_nominations, greater_than_or_equal_to: 0)
    |> validate_number(:nominations_per_voter,
      greater_than_or_equal_to: 0,
      less_than_or_equal_to: 25
    )
    |> normalize_choices()
    |> unique_constraint([:season_id, :slug])
  end

  defp validate_tiers(cs) do
    case get_field(cs, :tiers) do
      [] when cs.data.id == nil ->
        if get_field(cs, :method) == "tier", do: put_change(cs, :tiers, @default_tiers), else: cs

      tiers when is_list(tiers) ->
        cleaned = Enum.map(tiers, &clean_tier/1)
        keys = Enum.map(cleaned, & &1["key"])

        cond do
          tiers == [] ->
            cs

          length(tiers) > 12 ->
            add_error(cs, :tiers, "can have at most 12 tiers")

          Enum.any?(cleaned, &is_nil/1) ->
            add_error(cs, :tiers, "need a key, label and numeric points")

          length(Enum.uniq(keys)) != length(keys) ->
            add_error(cs, :tiers, "need unique keys")

          true ->
            put_change(cs, :tiers, cleaned)
        end
    end
  end

  defp clean_tier(%{} = t) do
    key = t["key"] || t[:key]
    label = t["label"] || t[:label] || key
    points = t["points"] || t[:points]
    color = t["color"] || t[:color]

    if is_binary(key) and key != "" and byte_size(key) <= 16 and is_binary(label) and
         is_number(points) do
      %{
        "key" => key,
        "label" => String.slice(label, 0, 40),
        "points" => points,
        "color" => if(is_binary(color) and color =~ ~r/^#[0-9a-fA-F]{6}$/, do: color, else: nil)
      }
    end
  end

  defp clean_tier(_), do: nil

  defp validate_source(cs) do
    case {get_field(cs, :nominee_type), get_field(cs, :nominee_source), get_field(cs, :method)} do
      {_, _, "text"} ->
        cs

      {"member", "open", _} ->
        add_error(cs, :nominee_source, "open needs write-in entries; use entry or mixed")

      {"entry", "any_member", _} ->
        add_error(cs, :nominee_source, "any_member needs member nominees")

      {"message", "any_member", _} ->
        add_error(cs, :nominee_source, "any_member needs member nominees")

      _ ->
        cs
    end
  end

  defp normalize_choices(cs) do
    if get_field(cs, :method) == "plurality", do: put_change(cs, :max_choices, 1), else: cs
  end

  defp blank_description(cs) do
    Enum.reduce([:description, :search_description], cs, fn f, cs ->
      if is_nil(get_field(cs, f)), do: put_change(cs, f, ""), else: cs
    end)
  end
end
