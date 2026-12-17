defmodule Awards.Rules.Evaluator do
  @moduledoc "Evaluates a parsed rule against an environment map with string keys."

  @max_list 10_000

  def eval(ast, env) do
    try do
      {:ok, ev(ast, env)}
    catch
      {:eval_error, msg, pos} -> {:error, %{message: msg, position: pos}}
    end
  end

  def truthy?(v), do: v not in [nil, false]

  defp fail(msg, pos), do: throw({:eval_error, msg, pos})

  defp ev({:lit, v}, _env), do: v
  defp ev({:list, items}, env), do: Enum.map(items, &ev(&1, env))

  defp ev({:var, name, pos}, env) do
    case Map.fetch(env, name) do
      {:ok, v} -> v
      :error -> fail("Unknown variable '#{name}'", pos)
    end
  end

  defp ev({:get, expr, field, pos}, env) do
    case ev(expr, env) do
      nil -> nil
      %{} = map -> fetch_field(map, field, pos)
      other -> fail("Can't read '#{field}' from #{type_name(other)}", pos)
    end
  end

  defp ev({:index, expr, idx, pos}, env) do
    case {ev(expr, env), ev(idx, env)} do
      {list, i} when is_list(list) and is_integer(i) -> Enum.at(list, i)
      {%{} = map, k} when is_binary(k) -> fetch_field(map, k, pos)
      {nil, _} -> nil
      {a, _} -> fail("Can't index #{type_name(a)}", pos)
    end
  end

  defp ev({:not, expr}, env), do: not truthy?(ev(expr, env))

  defp ev({:neg, expr, pos}, env) do
    case ev(expr, env) do
      n when is_number(n) -> -n
      other -> fail("Can't negate #{type_name(other)}", pos)
    end
  end

  defp ev({:if, c, a, b}, env), do: if(truthy?(ev(c, env)), do: ev(a, env), else: ev(b, env))

  defp ev({:bin, :and, a, b, _}, env), do: truthy?(ev(a, env)) and truthy?(ev(b, env))
  defp ev({:bin, :or, a, b, _}, env), do: truthy?(ev(a, env)) or truthy?(ev(b, env))

  defp ev({:bin, op, a, b, pos}, env), do: binary(op, ev(a, env), ev(b, env), pos)

  defp ev({:call, name, args, pos}, env) do
    Awards.Rules.Functions.call(name, Enum.map(args, &ev(&1, env)), pos, env)
  catch
    {:function_error, msg} -> fail(msg, pos)
  end

  defp fetch_field(map, field, pos) do
    case Map.fetch(map, field) do
      {:ok, v} -> v
      :error -> fail("Unknown field '#{field}'", pos)
    end
  end

  defp binary(:==, a, b, _), do: equal?(a, b)
  defp binary(:!=, a, b, _), do: not equal?(a, b)

  defp binary(op, a, b, pos) when op in [:<, :<=, :>, :>=] do
    cond do
      is_number(a) and is_number(b) -> compare(op, a, b)
      is_binary(a) and is_binary(b) -> compare(op, a, b)
      is_nil(a) or is_nil(b) -> false
      true -> fail("Can't compare #{type_name(a)} with #{type_name(b)}", pos)
    end
  end

  defp binary(:in, a, list, _) when is_list(list), do: Enum.any?(list, &equal?(a, &1))
  defp binary(:in, a, s, _) when is_binary(a) and is_binary(s), do: String.contains?(String.downcase(s), String.downcase(a))
  defp binary(:in, _a, nil, _), do: false
  defp binary(:in, _a, b, pos), do: fail("Right side of 'in' must be a list or text, got #{type_name(b)}", pos)

  defp binary(:+, a, b, _) when is_number(a) and is_number(b), do: a + b
  defp binary(:+, a, b, _) when is_binary(a) and is_binary(b), do: a <> b
  defp binary(:+, a, b, _) when is_list(a) and is_list(b), do: Enum.take(a ++ b, @max_list)
  defp binary(:-, a, b, _) when is_number(a) and is_number(b), do: a - b
  defp binary(:*, a, b, _) when is_number(a) and is_number(b), do: a * b
  defp binary(:/, _a, b, pos) when b == 0, do: fail("Division by zero", pos)
  defp binary(:/, a, b, _) when is_number(a) and is_number(b), do: a / b
  defp binary(:%, _a, b, pos) when b == 0, do: fail("Division by zero", pos)
  defp binary(:%, a, b, _) when is_integer(a) and is_integer(b), do: rem(a, b)

  defp binary(op, a, b, pos),
    do: fail("Can't use '#{op}' on #{type_name(a)} and #{type_name(b)}", pos)

  defp compare(:<, a, b), do: a < b
  defp compare(:<=, a, b), do: a <= b
  defp compare(:>, a, b), do: a > b
  defp compare(:>=, a, b), do: a >= b

  defp equal?(a, b) when is_number(a) and is_number(b), do: a == b
  defp equal?(a, b), do: a === b

  def type_name(nil), do: "null"
  def type_name(v) when is_boolean(v), do: "a boolean"
  def type_name(v) when is_number(v), do: "a number"
  def type_name(v) when is_binary(v), do: "text"
  def type_name(v) when is_list(v), do: "a list"
  def type_name(%{}), do: "an object"
  def type_name(_), do: "a value"
end
