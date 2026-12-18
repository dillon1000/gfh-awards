defmodule Awards.Repo.Migrations.RankedToStar do
  use Ecto.Migration

  # Ranked choice gives way to STAR. Each ranking becomes stars that keep its order:
  # 1st 5, 2nd 4, 3rd 3, 4th 2, anything lower 1. Unranked nominees stay at 0.
  def up do
    execute """
    UPDATE ballots AS b
    SET choices = ARRAY(
      SELECT jsonb_set(
               jsonb_set(c, '{score}', to_jsonb(GREATEST(1, 6 - COALESCE((c->>'rank')::int, 5)))),
               '{rank}', 'null'::jsonb)
      FROM unnest(b.choices) WITH ORDINALITY AS t(c, i)
      ORDER BY i
    )
    FROM awards AS a
    WHERE a.id = b.award_id AND a.method = 'ranked'
    """

    execute "UPDATE awards SET method = 'star', score_max = 5, updated_at = now() WHERE method = 'ranked'"
  end

  def down, do: :ok
end
