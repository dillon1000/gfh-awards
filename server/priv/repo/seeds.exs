# Demo data for local development: `mix run priv/repo/seeds.exs`. Never run against production.
alias Awards.{Repo, Seasons, Voting}
alias Awards.Members.{Member, Role}
alias Awards.Seasons.Nomination

now = DateTime.utc_now()
days_ago = &DateTime.add(now, -&1 * 86_400)

Repo.insert_all(Role, [
  %{id: "r1", name: "Regular", color: "#5865f2", position: 3, permissions: "0", managed: false, inserted_at: now, updated_at: now},
  %{id: "r2", name: "Veteran", color: "#e2c03a", position: 2, permissions: "0", managed: false, inserted_at: now, updated_at: now},
  %{id: "r3", name: "Mod", color: "#ed4245", position: 4, permissions: "8", managed: false, inserted_at: now, updated_at: now}
], on_conflict: :nothing)

names = ~w(basil iris dune xeno ember cricket nova yarrow wren harlow gale piper)

for {name, i} <- Enum.with_index(names, 1) do
  Repo.insert!(
    %Member{id: "10#{i}", username: name, global_name: String.capitalize(name), joined_at: days_ago.(30 * i),
      role_ids: if(rem(i, 3) == 0, do: ["r1", "r2"], else: ["r1"]), first_seen_at: now, last_synced_at: now},
    on_conflict: :nothing
  )
end

ids = Enum.map(1..length(names), &"10#{&1}")

{:ok, season} =
  Seasons.create_season(%{"title" => "GFH Awards 2026", "slug" => "gfh-2026", "status" => "voting",
    "results_visibility" => "live", "description" => "Demo season.", "voting_close_at" => DateTime.add(now, 3 * 86_400)}, "101")

mk = fn attrs -> {:ok, a} = Seasons.create_award(season, attrs); a end

funniest = mk.(%{"title" => "Funniest Member", "emoji" => "😂", "method" => "plurality", "nominee_source" => "any_member"})
mvp = mk.(%{"title" => "Server MVP", "emoji" => "👑", "method" => "ranked", "max_choices" => 4, "nominee_source" => "any_member"})
gamer = mk.(%{"title" => "Best Gamer", "emoji" => "🎮", "method" => "ranked", "ranked_mode" => "borda", "max_choices" => 3, "nominee_source" => "any_member"})
moment = mk.(%{"title" => "Best moment", "emoji" => "🎬", "method" => "tier", "nominee_type" => "entry", "nominee_source" => "open"})
quote = mk.(%{"title" => "Quote of the year", "emoji" => "💬", "method" => "text", "max_choices" => 2, "text_max_length" => 120})
meme = mk.(%{"title" => "Best Meme", "emoji" => "🖼️", "method" => "approval", "max_choices" => 3, "nominee_type" => "mixed", "nominee_source" => "nominations"})

{:ok, _} = Seasons.create_rule(%{"season_id" => season.id, "kind" => "voter", "name" => "Members 30+ days",
  "expression" => "voter.days_in_server >= 30 and not voter.is_bot", "message" => "You need 30 days in the server to vote."})
{:ok, _} = Seasons.create_rule(%{"season_id" => season.id, "kind" => "weight", "name" => "Veterans count 1.5x",
  "expression" => "if has_role(voter, \"Veteran\") then 1.5 else 1"})

moments = ["the 3am cheese incident", "when the bot banned itself", "the great emoji purge", "voice chat choir night"]
entries = Enum.map(moments, fn t -> {:ok, e} = Voting.entry_for_text(moment, t, "101"); e end)
meme_entry = elem(Voting.entry_for_text(meme, "the toaster screenshot", "102"), 1)

for nominee <- ["103", "104", "entry:#{meme_entry.id}"], by <- ["101", "102"] do
  Repo.insert!(%Nomination{award_id: meme.id, nominee_id: nominee, nominator_id: by, reason: "classic"})
end

tiers = ~w(S A B C D F)
answers = ["I AM THE CHEESE", "who unplugged the server", "skill issue", "i am the cheese!", "touch grass"]

for {voter, i} <- Enum.with_index(ids) do
  others = Enum.reject(ids, &(&1 == voter))
  pick = fn n -> others |> Enum.drop(rem(i, 3)) |> Enum.take(n) end

  Voting.cast(voter, funniest, [%{"nominee_id" => hd(pick.(1))}])
  Voting.cast(voter, mvp, pick.(3) |> Enum.with_index(1) |> Enum.map(fn {id, r} -> %{"nominee_id" => id, "rank" => r} end))
  Voting.cast(voter, gamer, pick.(3) |> Enum.reverse() |> Enum.with_index(1) |> Enum.map(fn {id, r} -> %{"nominee_id" => id, "rank" => r} end))

  Voting.cast(voter, moment,
    entries |> Enum.with_index() |> Enum.map(fn {e, j} -> %{"nominee_id" => "entry:#{e.id}", "tier" => Enum.at(tiers, rem(i + j * 2, 6))} end))

  Voting.cast(voter, quote, [%{"text" => Enum.at(answers, rem(i, 5))}])
  Voting.cast(voter, meme, [%{"nominee_id" => "103"}, %{"nominee_id" => "entry:#{meme_entry.id}"}])
end

IO.puts("Seeded #{length(ids)} members and season #{season.slug}.")
