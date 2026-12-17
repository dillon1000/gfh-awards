defmodule AwardsWeb.Admin.RuleController do
  use AwardsWeb, :controller

  import Ecto.Query
  alias Awards.{Members, Repo, Rules, Seasons, Voting}
  alias Awards.Members.Member
  alias Awards.Rules.Evaluator
  alias AwardsWeb.Serial

  action_fallback AwardsWeb.FallbackController

  def index(conn, %{"season_id" => season_id}) do
    json(conn, %{rules: season_id |> Seasons.all_rules() |> Enum.map(&Serial.rule/1)})
  end

  def index(_conn, _params), do: {:error, :invalid, "season_id is required."}

  def reference(conn, _params), do: json(conn, Rules.reference())

  def create(conn, params) do
    with {:ok, rule} <- Seasons.create_rule(params) do
      conn |> put_status(201) |> json(%{rule: Serial.rule(rule)})
    end
  end

  def update(conn, %{"id" => id} = params) do
    with %{} = rule <- Seasons.get_rule(id),
         {:ok, rule} <- Seasons.update_rule(rule, Map.drop(params, ["id"])) do
      json(conn, %{rule: Serial.rule(rule)})
    end
  end

  def delete(conn, %{"id" => id}) do
    with %{} = rule <- Seasons.get_rule(id),
         {:ok, _} <- Seasons.delete_rule(rule) do
      send_resp(conn, 204, "")
    end
  end

  @doc "Evaluates an expression against real members (and write-ins for nominee rules)."
  def test(conn, params) do
    kind = params["kind"] || "voter"
    expression = params["expression"] || ""

    case Rules.parse(expression) do
      {:error, err} ->
        json(conn, %{ok: false, error: err, summary: %{evaluated: 0, passed: 0, failed: 0, errors: 0}, results: []})

      {:ok, ast} ->
        with {:ok, scope} <- scope(params) do
          roles = Members.roles_by_id()
          voter_id = params["voter_id"] || conn.assigns.user.id
          voter = voter_id |> Members.get() |> Voting.context(scope)

          subjects =
            from(m in Member, where: m.in_guild and not m.is_bot, order_by: [desc: m.joined_at], limit: 2000)
            |> Repo.all()
            |> then(fn members ->
              entries =
                if kind == "nominee" and scope.award do
                  from(e in Awards.Seasons.Entry, where: e.award_id == ^scope.award.id and not e.hidden) |> Repo.all()
                else
                  []
                end

              members ++ entries
            end)

          results =
            Enum.map(subjects, fn subject ->
              ctx = Voting.context(subject, scope)
              env = if kind == "nominee", do: Voting.env(voter, ctx, scope), else: Voting.env(ctx, nil, scope)

              case Evaluator.eval(ast, env) do
                {:ok, v} -> {subject, v, passed?(kind, v), nil}
                {:error, e} -> {subject, nil, false, e.message}
              end
            end)

          json(conn, %{
            ok: true,
            error: nil,
            summary: %{
              evaluated: length(results),
              passed: Enum.count(results, &elem(&1, 2)),
              failed: Enum.count(results, &(not elem(&1, 2) and is_nil(elem(&1, 3)))),
              errors: Enum.count(results, &elem(&1, 3))
            },
            results:
              results
              |> Enum.take(200)
              |> Enum.map(fn {subject, v, passed, err} ->
                %{member: subject_json(subject, roles), entry: entry_json(subject), value: v, passed: passed, error: err}
              end)
          })
        end
    end
  end

  defp passed?("weight", v), do: is_number(v) or v == true
  defp passed?(_, v), do: Evaluator.truthy?(v)

  defp subject_json(%Member{} = m, roles), do: Serial.member(m, roles)
  defp subject_json(_, _), do: nil
  defp entry_json(%Awards.Seasons.Entry{} = e), do: %{id: e.id, text: e.text}
  defp entry_json(_), do: nil

  defp scope(params) do
    award = params["award_id"] && Seasons.get_award(params["award_id"])

    cond do
      award ->
        {:ok, Voting.scope(award)}

      season = params["season_id"] && Seasons.get_season(params["season_id"]) ->
        {:ok,
         %Voting.Scope{
           award: nil,
           season: season,
           rules: [],
           roles: Members.roles_by_id(),
           counts: Voting.counts(season.id, -1)
         }}

      true ->
        {:error, :invalid, "Send award_id or season_id."}
    end
  end
end
