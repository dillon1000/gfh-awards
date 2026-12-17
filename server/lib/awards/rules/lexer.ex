defmodule Awards.Rules.Lexer do
  @moduledoc "Turns a rule expression into tokens of the form {type, value, position}."

  @keywords ~w(and or not in if then else true false null)
  @two ["==", "!=", "<=", ">=", "&&", "||"]
  @one ["<", ">", "+", "-", "*", "/", "%", "(", ")", "[", "]", ",", ".", "!"]

  def tokenize(source) when is_binary(source), do: do_tokenize(source, 0, [])

  defp do_tokenize(<<>>, pos, acc), do: {:ok, Enum.reverse([{:eof, nil, pos} | acc])}

  defp do_tokenize(<<c, rest::binary>>, pos, acc) when c in [?\s, ?\t, ?\n, ?\r],
    do: do_tokenize(rest, pos + 1, acc)

  defp do_tokenize(<<"#", rest::binary>>, pos, acc) do
    {comment, rest} =
      case String.split(rest, "\n", parts: 2) do
        [c, r] -> {c <> "\n", r}
        [c] -> {c, ""}
      end

    do_tokenize(rest, pos + 1 + byte_size(comment), acc)
  end

  defp do_tokenize(<<a, b, rest::binary>>, pos, acc) when <<a, b>> in @two do
    op =
      case <<a, b>> do
        "&&" -> {:kw, "and"}
        "||" -> {:kw, "or"}
        o -> {:op, o}
      end

    {type, value} = op
    do_tokenize(rest, pos + 2, [{type, value, pos} | acc])
  end

  defp do_tokenize(<<"=", rest::binary>>, pos, acc), do: do_tokenize(rest, pos + 1, [{:op, "==", pos} | acc])

  defp do_tokenize(<<c, rest::binary>>, pos, acc) when <<c>> in @one do
    case <<c>> do
      "!" -> do_tokenize(rest, pos + 1, [{:kw, "not", pos} | acc])
      o -> do_tokenize(rest, pos + 1, [{:op, o, pos} | acc])
    end
  end

  defp do_tokenize(<<q, rest::binary>>, pos, acc) when q in [?", ?'] do
    case read_string(rest, q, []) do
      {:ok, str, consumed, rest} -> do_tokenize(rest, pos + 1 + consumed, [{:string, str, pos} | acc])
      :error -> {:error, %{message: "Unclosed string", position: pos}}
    end
  end

  defp do_tokenize(<<c, _::binary>> = src, pos, acc) when c in ?0..?9 do
    [num | _] = Regex.run(~r/^\d+(\.\d+)?/, src)
    value = if String.contains?(num, "."), do: String.to_float(num), else: String.to_integer(num)
    <<_::binary-size(byte_size(num)), rest::binary>> = src
    do_tokenize(rest, pos + byte_size(num), [{:number, value, pos} | acc])
  end

  defp do_tokenize(<<c, _::binary>> = src, pos, acc) when c in ?a..?z or c in ?A..?Z or c == ?_ do
    [word] = Regex.run(~r/^[A-Za-z_][A-Za-z0-9_]*/, src)
    <<_::binary-size(byte_size(word)), rest::binary>> = src
    token = if word in @keywords, do: {:kw, word, pos}, else: {:ident, word, pos}
    do_tokenize(rest, pos + byte_size(word), [token | acc])
  end

  defp do_tokenize(<<c::utf8, _::binary>>, pos, _acc),
    do: {:error, %{message: "Unexpected character #{<<c::utf8>>}", position: pos}}

  defp read_string(src, q, acc, consumed \\ 0)
  defp read_string(<<>>, _q, _acc, _consumed), do: :error

  defp read_string(<<"\\", c, rest::binary>>, q, acc, consumed) do
    ch =
      case c do
        ?n -> "\n"
        ?t -> "\t"
        other -> <<other>>
      end

    read_string(rest, q, [ch | acc], consumed + 2)
  end

  defp read_string(<<c, rest::binary>>, q, acc, consumed) when c == q,
    do: {:ok, acc |> Enum.reverse() |> IO.iodata_to_binary(), consumed + 1, rest}

  defp read_string(<<c, rest::binary>>, q, acc, consumed), do: read_string(rest, q, [<<c>> | acc], consumed + 1)
end
