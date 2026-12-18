defmodule Awards.Rules do
  @moduledoc """
  Dynamically evaluated rules. A rule is an expression in a small, safe language
  evaluated against `voter`, `nominee`, `award`, `season` and `now`.

    * `voter` rules must be truthy for someone to vote or nominate.
    * `nominee` rules must be truthy for a member to be nominated or receive votes.
    * `weight` rules return numbers that multiply a ballot's weight.
  """

  alias Awards.Rules.{Evaluator, Parser}

  def parse(expression) when is_binary(expression) do
    if byte_size(expression) > 2000,
      do: {:error, %{message: "Expression is too long", position: 2000}},
      else: Parser.parse(expression)
  end

  def evaluate(expression, env) when is_binary(expression) do
    with {:ok, ast} <- parse(expression), do: Evaluator.eval(ast, env)
  end

  @doc "Runs every enabled rule of `kind`; returns :ok or {:error, [message]}."
  def check(rules, kind, env) do
    failures =
      rules
      |> Enum.filter(&(&1.enabled and &1.kind == kind))
      |> Enum.flat_map(fn rule ->
        case evaluate(rule.expression, env) do
          {:ok, v} -> if Evaluator.truthy?(v), do: [], else: [message(rule)]
          {:error, _} -> [message(rule)]
        end
      end)

    if failures == [], do: :ok, else: {:error, failures}
  end

  @doc "Product of all enabled weight rules, never below zero."
  def weight(rules, env) do
    rules
    |> Enum.filter(&(&1.enabled and &1.kind == "weight"))
    |> Enum.reduce(1.0, fn rule, acc ->
      case evaluate(rule.expression, env) do
        {:ok, n} when is_number(n) -> acc * n
        {:ok, true} -> acc
        {:ok, v} when v in [false, nil] -> 0.0
        _ -> acc
      end
    end)
    |> max(0.0)
    |> Float.round(4)
  end

  defp message(%{message: m, name: n}),
    do: if(m in [nil, ""], do: "Rule \"#{n}\" not met.", else: m)

  def env(voter, nominee, award, season) do
    %{
      "voter" => voter,
      "nominee" => nominee,
      "award" =>
        award &&
          %{
            "id" => award.id,
            "slug" => award.slug,
            "title" => award.title,
            "method" => award.method,
            "nominee_type" => award.nominee_type
          },
      "season" =>
        season &&
          %{
            "id" => season.id,
            "slug" => season.slug,
            "title" => season.title,
            "status" => season.status
          },
      "now" => DateTime.utc_now() |> DateTime.to_iso8601()
    }
  end

  def reference do
    member_fields = [
      {"id", "text", "Discord user id, or entry:<id> for a write-in or message."},
      {"kind", "text", "member, entry (write-in) or message."},
      {"text", "text", "Write-in text, or a message's content; null for members."},
      {"channel", "text", "The channel a message was posted in; null otherwise."},
      {"posted_at", "timestamp", "When a message was posted; null otherwise."},
      {"username", "text", "Discord username."},
      {"display_name", "text", "Server nickname, else global name, else username."},
      {"nick", "text", "Server nickname or null."},
      {"roles", "list", "Role names."},
      {"role_ids", "list", "Role ids."},
      {"joined_at", "timestamp", "When they joined the server."},
      {"days_in_server", "number", "Whole days since joining."},
      {"account_age_days", "number", "Whole days since the Discord account was created."},
      {"is_bot", "boolean", "Bot account."},
      {"is_booster", "boolean", "Currently boosting the server."},
      {"boosting_days", "number", "Days boosting, 0 if not."},
      {"in_guild", "boolean", "Still in the server."},
      {"nominations", "number", "Nominations received for this award."},
      {"nominations_season", "number", "Nominations received this season."},
      {"ballots_cast", "number", "Ballots cast this season."},
      {"logins", "number", "Times logged in to the site (0 if never)."},
      {"member_ids", "list",
       "Members this is about: a member's own id, the members linked to a write-in, or a message's author."}
    ]

    variables =
      for(
        who <- ["voter", "nominee"],
        {f, t, d} <- member_fields,
        do: %{name: "#{who}.#{f}", type: t, doc: d}
      ) ++
        [
          %{name: "award.title", type: "text", doc: "Award title."},
          %{name: "award.slug", type: "text", doc: "Award slug."},
          %{
            name: "award.method",
            type: "text",
            doc: "plurality, star, ranked, approval, score, tier or text."
          },
          %{name: "award.nominee_type", type: "text", doc: "member, entry, mixed or message."},
          %{name: "season.slug", type: "text", doc: "Season slug."},
          %{
            name: "season.status",
            type: "text",
            doc: "draft, nominating, voting, closed or published."
          },
          %{name: "now", type: "timestamp", doc: "Current time (UTC)."}
        ]

    %{
      variables: variables,
      functions: Awards.Rules.Functions.docs(),
      examples: [
        %{
          kind: "voter",
          expression: "voter.days_in_server >= 30",
          doc: "Only members who joined 30+ days ago vote."
        },
        %{
          kind: "voter",
          expression: "not has_role(voter, \"Muted\")",
          doc: "Muted members can't vote."
        },
        %{
          kind: "nominee",
          expression: "not nominee.is_bot and nominee.in_guild",
          doc: "Only current, human members."
        },
        %{kind: "nominee", expression: "nominee.id != voter.id", doc: "No voting for yourself."},
        %{
          kind: "nominee",
          expression: "not involves(nominee, voter)",
          doc: "Nobody votes for a write-in they're linked to, like their own relationship."
        },
        %{
          kind: "nominee",
          expression: "nominee.nominations >= 2",
          doc: "Needs two nominations to be on the ballot."
        },
        %{
          kind: "nominee",
          expression: "nominee.kind != \"message\" or nominee.channel != \"bot-commands\"",
          doc: "No messages from one channel."
        },
        %{
          kind: "nominee",
          expression: "nominee.kind == \"member\" or len(nominee.text) <= 120",
          doc: "Keep write-ins short."
        },
        %{
          kind: "nominee",
          expression: "not matches(lower(coalesce(nominee.text, \"\")), \"slur|nsfw\")",
          doc: "Filter write-ins by pattern."
        },
        %{
          kind: "weight",
          expression: "if voter.is_booster then 1.5 else 1",
          doc: "Boosters' votes count 1.5x."
        },
        %{
          kind: "weight",
          expression: "clamp(voter.days_in_server / 365, 0.5, 2)",
          doc: "Weight by tenure, 0.5x to 2x."
        }
      ]
    }
  end
end
