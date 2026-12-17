defmodule Awards.Rules.Functions do
  @moduledoc "Built-in functions available to rule expressions."

  @docs [
    {"has_role", "has_role(member, \"Name\")",
     "True when the member has a role with this name (case-insensitive) or id."},
    {"has_any_role", "has_any_role(member, [\"A\", \"B\"])",
     "True when the member has at least one of the roles."},
    {"has_all_roles", "has_all_roles(member, [\"A\", \"B\"])",
     "True when the member has every role."},
    {"involves", "involves(nominee, member)",
     "True when the nominee is that member, or a write-in linked to them, like a relationship they're in."},
    {"len", "len(x)", "Length of a list or text."},
    {"lower", "lower(text)", "Lowercase text."},
    {"upper", "upper(text)", "Uppercase text."},
    {"contains", "contains(list_or_text, value)",
     "True when the list holds the value, or the text contains it."},
    {"starts_with", "starts_with(text, prefix)", "True when text starts with prefix."},
    {"ends_with", "ends_with(text, suffix)", "True when text ends with suffix."},
    {"matches", "matches(text, \"regex\")", "True when text matches the regular expression."},
    {"days_since", "days_since(timestamp)",
     "Whole days from an ISO timestamp to now. null stays null."},
    {"hours_since", "hours_since(timestamp)", "Whole hours from an ISO timestamp to now."},
    {"min", "min(a, b, ...)", "Smallest number."},
    {"max", "max(a, b, ...)", "Largest number."},
    {"abs", "abs(x)", "Absolute value."},
    {"round", "round(x)", "Round to the nearest whole number."},
    {"floor", "floor(x)", "Round down."},
    {"ceil", "ceil(x)", "Round up."},
    {"clamp", "clamp(x, lo, hi)", "Keep x between lo and hi."},
    {"coalesce", "coalesce(a, b, ...)", "First value that isn't null."},
    {"weekday", "weekday(timestamp)", "1 (Monday) to 7 (Sunday). Use weekday(now) for today."},
    {"hour", "hour(timestamp)", "Hour of day 0-23 in UTC."}
  ]

  def docs, do: Enum.map(@docs, fn {n, s, d} -> %{name: n, signature: s, doc: d} end)

  def call(name, args, _pos, env) do
    apply_fn(name, args, env)
  end

  defp err(msg), do: throw({:function_error, msg})

  defp apply_fn("has_role", [m, role], _), do: has_role?(m, role)

  defp apply_fn("has_any_role", [m, roles], _) when is_list(roles),
    do: Enum.any?(roles, &has_role?(m, &1))

  defp apply_fn("has_all_roles", [m, roles], _) when is_list(roles),
    do: Enum.all?(roles, &has_role?(m, &1))

  defp apply_fn("involves", [nominee, member], _) when nominee == nil or member == nil, do: false

  defp apply_fn("involves", [nominee, member], _) when is_map(nominee) do
    id = if is_map(member), do: member["id"], else: member
    is_binary(id) and (nominee["id"] == id or id in (nominee["member_ids"] || []))
  end

  defp apply_fn("len", [nil], _), do: 0
  defp apply_fn("len", [x], _) when is_list(x), do: length(x)
  defp apply_fn("len", [x], _) when is_binary(x), do: String.length(x)
  defp apply_fn("lower", [x], _) when is_binary(x), do: String.downcase(x)
  defp apply_fn("upper", [x], _) when is_binary(x), do: String.upcase(x)
  defp apply_fn(f, [nil | _], _) when f in ~w(lower upper starts_with ends_with matches), do: nil
  defp apply_fn("contains", [nil, _], _), do: false
  defp apply_fn("contains", [l, v], _) when is_list(l), do: v in l

  defp apply_fn("contains", [s, v], _) when is_binary(s) and is_binary(v),
    do: String.contains?(s, v)

  defp apply_fn("starts_with", [s, p], _) when is_binary(s) and is_binary(p),
    do: String.starts_with?(s, p)

  defp apply_fn("ends_with", [s, p], _) when is_binary(s) and is_binary(p),
    do: String.ends_with?(s, p)

  defp apply_fn("matches", [s, r], _) when is_binary(s) and is_binary(r) do
    if byte_size(r) > 200, do: err("Pattern is too long")

    case Regex.compile(r, "u") do
      {:ok, re} -> Regex.match?(re, String.slice(s, 0, 2000))
      {:error, {msg, _}} -> err("Bad pattern: #{msg}")
    end
  end

  defp apply_fn(f, [nil], _) when f in ~w(days_since hours_since weekday hour), do: nil
  defp apply_fn("days_since", [t], env), do: div(seconds_since(t, env), 86_400)
  defp apply_fn("hours_since", [t], env), do: div(seconds_since(t, env), 3_600)

  defp apply_fn("weekday", [t], _),
    do: t |> to_datetime() |> DateTime.to_date() |> Date.day_of_week()

  defp apply_fn("hour", [t], _), do: to_datetime(t).hour
  defp apply_fn("min", args, _) when args != [], do: args |> numbers() |> Enum.min()
  defp apply_fn("max", args, _) when args != [], do: args |> numbers() |> Enum.max()
  defp apply_fn("abs", [x], _) when is_number(x), do: abs(x)
  defp apply_fn("round", [x], _) when is_number(x), do: round(x)
  defp apply_fn("floor", [x], _) when is_number(x), do: floor(x)
  defp apply_fn("ceil", [x], _) when is_number(x), do: ceil(x)

  defp apply_fn("clamp", [x, lo, hi], _) when is_number(x) and is_number(lo) and is_number(hi),
    do: x |> max(lo) |> min(hi)

  defp apply_fn("coalesce", args, _), do: Enum.find(args, &(not is_nil(&1)))

  defp apply_fn(name, args, _) do
    if Enum.any?(@docs, fn {n, _, _} -> n == name end) do
      err(
        "Wrong arguments for #{name}(): got #{Enum.map_join(args, ", ", &Awards.Rules.Evaluator.type_name/1)}"
      )
    else
      err("Unknown function '#{name}'")
    end
  end

  defp has_role?(%{"roles" => roles, "role_ids" => ids}, role) when is_binary(role) do
    down = String.downcase(role)
    role in ids or Enum.any?(roles, &(String.downcase(&1) == down))
  end

  defp has_role?(nil, _), do: false
  defp has_role?(_, _), do: err("has_role needs a member and a role name")

  defp numbers(args) do
    if Enum.all?(args, &is_number/1), do: args, else: err("min/max need numbers")
  end

  defp seconds_since(t, env) do
    now = to_datetime(Map.get(env, "now") || DateTime.utc_now())
    DateTime.diff(now, to_datetime(t))
  end

  defp to_datetime(%DateTime{} = t), do: t

  defp to_datetime(t) when is_binary(t) do
    case DateTime.from_iso8601(t) do
      {:ok, dt, _} -> dt
      _ -> err("Not a timestamp: #{t}")
    end
  end

  defp to_datetime(other), do: err("Not a timestamp: #{Awards.Rules.Evaluator.type_name(other)}")
end
