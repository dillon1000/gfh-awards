defmodule Awards.Wrapped.Title do
  @moduledoc """
  A title for a member's year and a one-line roast to go with it, written by a language model from
  their Wrapped numbers and a handful of their own messages. Written once and kept, so it reads the
  same every time they come back. Without a model set up, or when it fails, there is no title.
  """

  alias Awards.{Expand, Repo, Wrapped}

  @system """
  You write the title card for one person's year in review on a Discord server of close friends, like
  the last card of Spotify Wrapped. From their numbers and some of their own messages, reply with JSON
  only: {"title": "...", "line": "..."}.
  "title": 2 to 5 words naming who they were this year, like a mock award or an archetype, specific to
  them and not something that would fit anyone.
  "line": one sentence of at most 28 words, said to them as "you": a roast a friend would laugh at, built
  on specifics from the numbers or the messages.
  Write in sentence case with ordinary punctuation. No all caps, emoji, hashtags or quotation marks.
  Tease habits, hours, obsessions and turns of phrase. Leave out slurs, sex, health, looks, and anyone's
  race, religion, gender or sexuality. Don't name other people.
  """

  @doc "The title kept for a member's year, if one has been written."
  def get(user_id, year) do
    case Repo.query!("SELECT data FROM wrapped_titles WHERE user_id = $1 AND year = $2", [
           user_id,
           year
         ]).rows do
      [[%{"title" => title, "line" => line}]] -> %{title: title, line: line}
      _ -> nil
    end
  end

  @doc "The kept title, or a newly written one. Nil when there's nothing to go on or the model fails."
  def fetch(user_id, name, year, perms) do
    get(user_id, year) || write(user_id, name, year, perms)
  end

  defp write(user_id, name, year, perms) do
    me = Wrapped.member(user_id, year, perms)

    with true <- me.messages >= 50,
         {:ok, json} <- Expand.ask(@system, brief(me, name, user_id, perms), 45_000),
         {:ok, title} <- clean(json["title"], 60),
         {:ok, line} <- clean(json["line"], 260) do
      Repo.query!(
        "INSERT INTO wrapped_titles (user_id, year, data) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        [user_id, year, %{title: title, line: line}]
      )

      get(user_id, year)
    else
      _ -> nil
    end
  end

  defp clean(text, most) when is_binary(text) do
    text = text |> String.trim() |> String.trim("\"") |> String.replace(~r/\s+/, " ")
    text = if text == String.upcase(text), do: String.capitalize(text), else: text
    if text != "" and String.length(text) <= most, do: {:ok, text}, else: :error
  end

  defp clean(_, _), do: :error

  # What the model is told: the numbers that make up their Wrapped, and the messages most their own.
  defp brief(me, name, user_id, perms) do
    hours = Enum.map(Enum.zip_with(me.heatmap, &Enum.sum/1), & &1)
    peak = Enum.find_index(hours, &(&1 == Enum.max(hours)))
    late = (Enum.take(hours, 5) |> Enum.sum()) / max(Enum.sum(hours), 1)
    bot = me.bot || %{}

    months =
      me.eras.months
      |> Enum.reject(&(&1.words == []))
      |> Enum.map_join("; ", &"#{&1.month}: #{Enum.join(&1.words, ", ")}")

    [
      "Name: #{name}",
      "Messages: #{me.messages} (number #{me.rank} of #{me.authors} people), on #{me.active_days} days of the year",
      me.streak && "Longest run of days in a row: #{me.streak.days}",
      "Busiest hour: #{peak}:00 Central; #{round(late * 100)}% of messages sent between midnight and 5am",
      "Channels: " <> Enum.map_join(me.channels, ", ", &"##{&1.name} (#{&1.count})"),
      "Words they use far more than anyone else: " <>
        Enum.map_join(me.vocabulary.signature, ", ", & &1.word),
      months != "" && "Words that marked each month (by month number): #{months}",
      "Times they swore: #{me.vocabulary.swears}",
      me.sparks &&
        "Conversations they started after a quiet spell: #{me.sparks.opened} (rank #{me.sparks.rank} of #{me.sparks.of}); times they had the last word: #{me.sparks.closed}",
      me.replies &&
        "Replies sent: #{me.replies.sent}; replies received: #{me.replies.received}; usual time to reply: #{me.replies.seconds}s",
      bot["typing"] &&
        "Times they started typing and sent nothing: #{bot["typing"]["dropped"]} of #{bot["typing"]["started"]}",
      bot["edits"] && "Messages edited: #{bot["edits"]}; deleted: #{bot["deletes"] || 0}",
      bot["voice_minutes"] && "Hours in voice chat: #{div(bot["voice_minutes"], 60)}",
      bot["listening"] &&
        "Music: #{div(bot["listening"]["minutes"], 60)} hours; top artists: " <>
          Enum.map_join(bot["listening"]["artists"], ", ", & &1["name"]),
      bot["activities"] &&
        "Apps and games open the longest: " <>
          Enum.map_join(bot["activities"], ", ", &"#{&1["name"]} (#{div(&1["minutes"], 60)}h)"),
      "Messages most their own:",
      user_id
      |> Wrapped.own(me.year, perms, 24)
      |> Enum.map_join("\n", &"- #{String.slice(&1.content, 0, 240)}")
    ]
    |> Enum.filter(&is_binary/1)
    |> Enum.join("\n")
  end
end
