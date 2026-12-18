defmodule Awards.Expand do
  @moduledoc """
  Turns an award into more ways to search for it: short search phrases about what winning
  messages are about, and made-up example messages a winner might look like. Searching with all
  of them finds far better candidates than the title alone.
  """

  @url "https://openrouter.ai/api/v1/chat/completions"
  @default_model "openai/gpt-6-luna"

  @system """
  You help find Discord messages for a friend group's joke awards. The server is friends chatting about
  anything: politics, dating, games, food, memes and server drama. Given an award, reply with JSON only:
  {"phrases": [5 short search phrases for what winning messages are about],
   "examples": [5 short made-up chat messages, typed the way people in a casual Discord group chat type, that would win]}.
  Match the award's tone, including edgy or crude awards. Cover different kinds of winners rather than five versions of one.
  Keep each under 25 words.
  """

  def config(key), do: Application.get_env(:awards, :expand, [])[key]
  def enabled?, do: Awards.Embeddings.enabled?()

  @doc "Search phrases and example messages for an award's text."
  def award(text) when is_binary(text) do
    with {:ok, json} <- chat(@system, text, 60_000) do
      {:ok, %{phrases: strings(json["phrases"]), examples: strings(json["examples"])}}
    end
  end

  @judge """
  You judge nominees for a Discord friend group's joke awards. Given an award and numbered chat messages
  (with the conversation around some of them), score each message 0 to 10 for how strong a nominee it is
  on its own: would people in the server actually vote for it? A message that merely talks about the
  award's topic, a reply that makes no sense alone, or plain small talk scores low. Match the award's
  tone, including edgy or crude awards. Reply with JSON only: {"scores": {"<number>": <score>, ...}}.
  """

  @doc "Scores each candidate message 0..10 for the award, as a map of id to score."
  def judge(award_text, messages) when is_binary(award_text) and is_list(messages) do
    numbered = Enum.with_index(messages, 1)

    listing =
      Enum.map_join(numbered, "\n\n", fn {m, i} ->
        context = m.context |> to_string() |> String.slice(0, 400) |> String.replace("\n", " / ")
        line = "#{i}. #{m.author}: #{String.slice(m.text, 0, 400)}"
        if context == "", do: line, else: line <> "\n   (around it: #{context})"
      end)

    with {:ok, json} <- chat(@judge, "Award: #{award_text}\n\nMessages:\n#{listing}", 90_000),
         %{} = scores <- json["scores"] do
      found =
        for {m, i} <- numbered,
            score = number(scores[Integer.to_string(i)]),
            score != nil,
            into: %{},
            do: {m.id, score}

      {:ok, found}
    else
      {:error, _, _} = e -> e
      _ -> {:error, :unavailable, "Judging failed."}
    end
  end

  @doc "Asks the model one question and decodes its JSON answer. Providers may not keep what's sent."
  def ask(system, user, timeout \\ 60_000), do: chat(system, user, timeout)

  defp number(n) when is_number(n), do: n * 1.0

  defp number(n) when is_binary(n) do
    case Float.parse(n) do
      {f, _} -> f
      :error -> nil
    end
  end

  defp number(_), do: nil

  defp chat(system, user, timeout) do
    req =
      Req.new(
        [
          url: @url,
          headers: [authorization: "Bearer #{Awards.Embeddings.config(:api_key)}"],
          retry: :transient,
          max_retries: 1,
          receive_timeout: timeout
        ] ++ (config(:http_options) || [])
      )

    body = %{
      model: config(:model) || @default_model,
      messages: [%{role: "system", content: system}, %{role: "user", content: user}],
      response_format: %{type: "json_object"},
      provider: %{data_collection: "deny", sort: "latency"}
    }

    with true <- enabled?() || {:error, :unavailable, "Not set up."},
         {:ok,
          %{status: 200, body: %{"choices" => [%{"message" => %{"content" => content}} | _]}}} <-
           Req.post(req, json: body),
         {:ok, %{} = json} <- content |> strip_fence() |> Jason.decode() do
      {:ok, json}
    else
      {:ok, %{status: status}} -> {:error, :unavailable, "The model failed (#{status})."}
      {:error, _, _} = e -> e
      other -> {:error, :unavailable, "The model failed: #{inspect(other)}"}
    end
  end

  defp strip_fence(s), do: s |> String.trim() |> String.replace(~r/^```(?:json)?\s*|\s*```$/, "")

  defp strings(list) when is_list(list),
    do:
      list
      |> Enum.filter(&is_binary/1)
      |> Enum.map(&String.trim/1)
      |> Enum.reject(&(&1 == ""))
      |> Enum.take(8)

  defp strings(_), do: []
end
