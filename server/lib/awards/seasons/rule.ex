defmodule Awards.Seasons.Rule do
  use Ecto.Schema
  import Ecto.Changeset

  @kinds ~w(voter nominee weight)

  schema "rules" do
    field :season_id, :id
    field :award_id, :id
    field :kind, :string
    field :name, :string
    field :expression, :string
    field :message, :string, default: ""
    field :enabled, :boolean, default: true
    field :position, :integer, default: 0
    timestamps(type: :utc_datetime_usec)
  end

  def kinds, do: @kinds

  def changeset(rule, attrs) do
    rule
    |> cast(attrs, [:season_id, :award_id, :kind, :name, :expression, :message, :enabled, :position])
    |> Awards.Slug.drop_nils([:message, :enabled, :position])
    |> validate_required([:season_id, :kind, :name, :expression])
    |> validate_inclusion(:kind, @kinds)
    |> validate_length(:expression, max: 2000)
    |> validate_length(:name, max: 120)
    |> validate_expression()
  end

  defp validate_expression(cs) do
    case get_field(cs, :expression) do
      nil ->
        cs

      expr ->
        case Awards.Rules.parse(expr) do
          {:ok, _} -> cs
          {:error, %{message: msg, position: pos}} -> add_error(cs, :expression, msg, position: pos)
        end
    end
  end
end
