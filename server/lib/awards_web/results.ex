defmodule AwardsWeb.Results do
  @moduledoc "Tallies an award and shapes the Results JSON, respecting visibility."

  alias Awards.{Members, Seasons, Tally, Voting}
  alias AwardsWeb.Serial

  def build(award, season, admin?, roles \\ nil) do
    if Seasons.results_visible?(season, admin?) do
      roles = roles || Members.roles_by_id()
      tally = Tally.count(award, Voting.ballots(award))

      resolved =
        Voting.resolve(Enum.map(tally.standings, & &1.nominee_id), award.id) |> refresh_messages()

      creators =
        resolved
        |> Map.values()
        |> Enum.flat_map(fn
          %Awards.Seasons.Entry{} = e -> Enum.reject([e.created_by | e.member_ids], &is_nil/1)
          _ -> []
        end)
        |> Members.by_ids()

      standings =
        tally.standings
        |> Enum.filter(&resolved[&1.nominee_id])
        |> Enum.map(fn st ->
          st.nominee_id
          |> Serial.subject(resolved[st.nominee_id], creators, roles)
          |> Map.delete(:id)
          |> Map.merge(%{
            nominee_id: st.nominee_id,
            points: st.points,
            votes: st.votes,
            share: st.share,
            rank: st.rank,
            tiers: Map.get(st, :tiers),
            average_tier: Map.get(st, :average_tier)
          })
        end)

      %{
        award_id: award.id,
        method: award.method,
        visible: true,
        admin_only: not Seasons.results_visible?(season, false),
        reveal: reveal(season),
        total_ballots: tally.total_ballots,
        total_weight: tally.total_weight,
        standings: standings,
        winners: tally.winners,
        rounds: tally.rounds,
        answers: tally.answers
      }
    else
      %{award_id: award.id, visible: false, reveal: reveal(season)}
    end
  end

  defp refresh_messages(resolved) do
    messages =
      for {_, %Awards.Seasons.Entry{message_id: id} = e} <- resolved, is_binary(id), do: e

    fresh =
      messages |> Awards.Messages.refresh() |> Map.new(&{Awards.Seasons.Entry.nominee_id(&1), &1})

    Map.merge(resolved, fresh)
  end

  defp reveal(season),
    do: if(season.results_visibility == "published", do: "published", else: "after_close")
end
