defmodule Awards.Rules.Parser do
  @moduledoc """
  Pratt parser for rule expressions.

  AST nodes:
    {:lit, value} | {:list, [ast]} | {:var, name, pos} | {:get, ast, field, pos}
    {:index, ast, ast, pos} | {:call, name, [ast], pos} | {:bin, op, ast, ast, pos}
    {:not, ast} | {:neg, ast, pos} | {:if, cond, then, else}
  """

  alias Awards.Rules.Lexer

  @max_depth 64

  def parse(source) do
    with {:ok, tokens} <- Lexer.tokenize(source) do
      try do
        {ast, rest} = expression(tokens, 0, 0)

        case rest do
          [{:eof, _, _}] -> {:ok, ast}
          [{_, v, pos} | _] -> {:error, %{message: "Unexpected #{show(v)}", position: pos}}
        end
      catch
        {:parse_error, msg, pos} -> {:error, %{message: msg, position: pos}}
      end
    end
  end

  defp fail(msg, pos), do: throw({:parse_error, msg, pos})

  defp show(nil), do: "end of expression"
  defp show(v), do: "'#{v}'"

  defp binding_power({:kw, "or", _}), do: {1, :or}
  defp binding_power({:kw, "and", _}), do: {2, :and}
  defp binding_power({:op, o, _}) when o in ["==", "!=", "<", "<=", ">", ">="], do: {4, String.to_atom(o)}
  defp binding_power({:kw, "in", _}), do: {4, :in}
  defp binding_power({:op, o, _}) when o in ["+", "-"], do: {5, String.to_atom(o)}
  defp binding_power({:op, o, _}) when o in ["*", "/", "%"], do: {6, String.to_atom(o)}
  defp binding_power(_), do: nil

  defp expression(_tokens, _min, depth) when depth > @max_depth, do: fail("Expression is nested too deeply", 0)

  defp expression(tokens, min_bp, depth) do
    {left, rest} = prefix(tokens, depth)
    infix_loop(left, rest, min_bp, depth)
  end

  defp infix_loop(left, [{:kw, "not", pos}, {:kw, "in", _} | rest] = tokens, min_bp, depth) do
    if 4 > min_bp do
      {right, rest} = expression(rest, 4, depth + 1)
      infix_loop({:not, {:bin, :in, left, right, pos}}, rest, min_bp, depth)
    else
      {left, tokens}
    end
  end

  defp infix_loop(left, [tok | rest] = tokens, min_bp, depth) do
    case binding_power(tok) do
      {bp, op} when bp > min_bp ->
        {right, rest} = expression(rest, bp, depth + 1)
        infix_loop({:bin, op, left, right, elem(tok, 2)}, rest, min_bp, depth)

      _ ->
        {left, tokens}
    end
  end

  defp prefix([{:number, n, _} | rest], depth), do: postfix({:lit, n}, rest, depth)
  defp prefix([{:string, s, _} | rest], depth), do: postfix({:lit, s}, rest, depth)
  defp prefix([{:kw, "true", _} | rest], depth), do: postfix({:lit, true}, rest, depth)
  defp prefix([{:kw, "false", _} | rest], depth), do: postfix({:lit, false}, rest, depth)
  defp prefix([{:kw, "null", _} | rest], depth), do: postfix({:lit, nil}, rest, depth)

  defp prefix([{:kw, "not", _} | rest], depth) do
    {expr, rest} = expression(rest, 3, depth + 1)
    {{:not, expr}, rest}
  end

  defp prefix([{:op, "-", pos} | rest], depth) do
    {expr, rest} = expression(rest, 7, depth + 1)
    {{:neg, expr, pos}, rest}
  end

  defp prefix([{:kw, "if", _} | rest], depth) do
    {cond_ast, rest} = expression(rest, 0, depth + 1)
    rest = expect(rest, {:kw, "then"})
    {then_ast, rest} = expression(rest, 0, depth + 1)
    rest = expect(rest, {:kw, "else"})
    {else_ast, rest} = expression(rest, 0, depth + 1)
    {{:if, cond_ast, then_ast, else_ast}, rest}
  end

  defp prefix([{:op, "(", _} | rest], depth) do
    {expr, rest} = expression(rest, 0, depth + 1)
    rest = expect(rest, {:op, ")"})
    postfix(expr, rest, depth)
  end

  defp prefix([{:op, "[", _} | rest], depth) do
    {items, rest} = list_items(rest, "]", depth)
    postfix({:list, items}, rest, depth)
  end

  defp prefix([{:ident, name, pos}, {:op, "(", _} | rest], depth) do
    {args, rest} = list_items(rest, ")", depth)
    postfix({:call, name, args, pos}, rest, depth)
  end

  defp prefix([{:ident, name, pos} | rest], depth), do: postfix({:var, name, pos}, rest, depth)

  defp prefix([{_, v, pos} | _], _depth), do: fail("Expected a value but found #{show(v)}", pos)

  defp postfix(expr, [{:op, ".", _}, {:ident, field, pos} | rest], depth),
    do: postfix({:get, expr, field, pos}, rest, depth)

  defp postfix(_expr, [{:op, ".", pos} | _], _depth), do: fail("Expected a field name after '.'", pos)

  defp postfix(expr, [{:op, "[", pos} | rest], depth) do
    {idx, rest} = expression(rest, 0, depth + 1)
    rest = expect(rest, {:op, "]"})
    postfix({:index, expr, idx, pos}, rest, depth)
  end

  defp postfix(expr, rest, _depth), do: {expr, rest}

  defp list_items([{:op, close, _} | rest], close, _depth), do: {[], rest}

  defp list_items(tokens, close, depth) do
    {item, rest} = expression(tokens, 0, depth + 1)

    case rest do
      [{:op, ",", _} | rest] ->
        {items, rest} = list_items(rest, close, depth)
        {[item | items], rest}

      [{:op, ^close, _} | rest] ->
        {[item], rest}

      [{_, v, pos} | _] ->
        fail("Expected ',' or '#{close}' but found #{show(v)}", pos)
    end
  end

  defp expect([{type, value, _} | rest], {type, value}), do: rest
  defp expect([{_, v, pos} | _], {_, want}), do: fail("Expected '#{want}' but found #{show(v)}", pos)
end
