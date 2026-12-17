defmodule Awards.RulesTest do
  use ExUnit.Case, async: true

  alias Awards.Rules

  defp env(voter \\ %{}, nominee \\ nil) do
    base = %{"id" => "1", "roles" => ["Regular"], "role_ids" => ["10"], "days_in_server" => 40, "is_booster" => false,
      "is_bot" => false, "kind" => "member", "text" => nil}

    %{"voter" => Map.merge(base, voter), "nominee" => nominee, "award" => nil, "season" => nil,
      "now" => "2026-12-17T00:00:00Z"}
  end

  test "evaluates comparisons, logic and functions" do
    assert {:ok, true} = Rules.evaluate("voter.days_in_server >= 30 and has_role(voter, \"regular\")", env())
    assert {:ok, false} = Rules.evaluate("not (voter.days_in_server > 30)", env())
    assert {:ok, 1.5} = Rules.evaluate("if voter.days_in_server > 30 then 1.5 else 1", env())
    assert {:ok, true} = Rules.evaluate("\"Regular\" in voter.roles && !voter.is_bot", env())
    assert {:ok, true} = Rules.evaluate("\"Muted\" not in voter.roles", env())
    assert {:ok, 2} = Rules.evaluate("clamp(voter.days_in_server / 10, 0.5, 2)", env())
    assert {:ok, 3} = Rules.evaluate("len([1, 2, 3]) # comment", env())
  end

  test "involves matches a member or a write-in linked to them" do
    couple = %{"id" => "entry:7", "kind" => "entry", "member_ids" => ["1", "2"]}
    assert {:ok, true} = Rules.evaluate("involves(nominee, voter)", env(%{}, couple))
    assert {:ok, false} = Rules.evaluate("involves(nominee, voter)", env(%{"id" => "3"}, couple))
    assert {:ok, true} = Rules.evaluate("involves(nominee, voter)", env(%{}, %{"id" => "1", "member_ids" => ["1"]}))
    assert {:ok, true} = Rules.evaluate("involves(nominee, \"2\")", env(%{}, couple))
    assert {:ok, false} = Rules.evaluate("involves(nominee, voter)", env())
    assert {:ok, true} = Rules.evaluate("voter.id in nominee.member_ids", env(%{}, couple))
  end

  test "reports parse errors with positions" do
    assert {:error, %{position: 17}} = Rules.parse("voter.days_in >= )")
    assert {:error, %{message: "Unclosed string"}} = Rules.parse("has_role(voter, \"x)")
  end

  test "reports runtime errors" do
    assert {:error, %{message: "Unknown variable 'nobody'"}} = Rules.evaluate("nobody.id", env())
    assert {:error, %{message: "Division by zero"}} = Rules.evaluate("1 / 0", env())
    assert {:error, %{message: "Unknown function 'boom'"}} = Rules.evaluate("boom()", env())
  end

  test "entry nominees expose kind and text" do
    nominee = %{"kind" => "entry", "text" => "the cheese incident", "days_in_server" => nil}
    assert {:ok, true} = Rules.evaluate("nominee.kind == \"member\" or len(nominee.text) <= 120", env(%{}, nominee))
    assert {:ok, false} = Rules.evaluate("nominee.days_in_server >= 30", env(%{}, nominee))
  end

  test "check and weight combine rules" do
    rules = [
      %{enabled: true, kind: "voter", name: "Tenure", expression: "voter.days_in_server >= 60", message: "Need 60 days."},
      %{enabled: true, kind: "weight", name: "Boost", expression: "2", message: ""},
      %{enabled: true, kind: "weight", name: "Half", expression: "0.5", message: ""},
      %{enabled: false, kind: "voter", name: "Off", expression: "false", message: "off"}
    ]

    assert {:error, ["Need 60 days."]} = Rules.check(rules, "voter", env())
    assert 1.0 == Rules.weight(rules, env())
  end
end
