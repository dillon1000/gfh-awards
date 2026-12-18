defmodule Awards.Voting do
  @moduledoc "Eligibility, nominations and ballots, with every rule evaluated at request time."

  import Ecto.Query

  alias Awards.{Accounts, Analytics, Members, Messages, Repo, Rules, Seasons}
  alias Awards.Members.Member
  alias Awards.Rules.Context
  alias Awards.Seasons.{Award, Ballot, BallotRevision, Entry, Nomination}

  defmodule Scope do
    @moduledoc "Everything needed to evaluate rules for one award."
    defstruct [:award, :season, :rules, :roles, :counts]
  end

  def scope(%Award{} = award) do
    season = Seasons.get_season(award.season_id)

    %Scope{
      award: award,
      season: season,
      rules: Seasons.rules_for(season.id, award.id),
      roles: Members.roles_by_id(),
      counts: counts(season.id, award.id)
    }
  end

  @doc "Counters exposed to rules: nominations (award and season), ballots cast and logins."
  def counts(season_id, award_id) do
    award_noms =
      from(n in Nomination,
        where: n.award_id == ^award_id and n.source == "member",
        group_by: n.nominee_id,
        select: {n.nominee_id, count(n.id)}
      )
      |> Repo.all()
      |> Map.new()

    season_noms =
      from(n in Nomination,
        join: a in Award,
        on: a.id == n.award_id,
        where: a.season_id == ^season_id and n.source == "member",
        group_by: n.nominee_id,
        select: {n.nominee_id, count(n.id)}
      )
      |> Repo.all()
      |> Map.new()

    ballots =
      from(b in Ballot,
        join: a in Award,
        on: a.id == b.award_id,
        where: a.season_id == ^season_id,
        group_by: b.voter_id,
        select: {b.voter_id, count(b.id)}
      )
      |> Repo.all()
      |> Map.new()

    logins = from(u in Accounts.User, select: {u.id, u.login_count}) |> Repo.all() |> Map.new()

    %{award_noms: award_noms, season_noms: season_noms, ballots: ballots, logins: logins}
  end

  def context(nil, _scope), do: nil

  def context(%Member{} = m, %Scope{} = s) do
    Context.member(m, s.roles, %{
      nominations: Map.get(s.counts.award_noms, m.id, 0),
      nominations_season: Map.get(s.counts.season_noms, m.id, 0),
      ballots_cast: Map.get(s.counts.ballots, m.id, 0),
      logins: Map.get(s.counts.logins, m.id, 0)
    })
  end

  def context(%Entry{} = e, %Scope{} = s) do
    id = Entry.nominee_id(e)
    Context.entry(e, %{nominations: Map.get(s.counts.award_noms, id, 0)})
  end

  def env(voter, nominee, %Scope{} = s), do: Rules.env(voter, nominee, s.award, s.season)

  @doc "Resolves nominee ids (Discord ids or entry:<id>) to members and entries of this award."
  def resolve(ids, award_id) do
    {entry_ids, member_ids} =
      ids
      |> Enum.uniq()
      |> Enum.split_with(&String.starts_with?(&1, "entry:"))

    entries =
      entry_ids
      |> Enum.flat_map(fn id ->
        case Entry.parse_id(id),
          do: (
            {:ok, n} -> [n]
            _ -> []
          )
      end)
      |> then(&from(e in Entry, where: e.id in ^&1 and e.award_id == ^award_id))
      |> Repo.all()
      |> Map.new(&{Entry.nominee_id(&1), &1})

    Map.merge(Members.by_ids(member_ids), entries)
  end

  def resolve_one(id, award_id), do: resolve([id], award_id)[id]

  def display(%Member{} = m), do: Member.display_name(m)

  def display(%Entry{message: %{} = m}),
    do: "#{get_in(m, ["author", "display_name"]) || "That"}'s message"

  def display(%Entry{} = e), do: "\"#{String.slice(e.text, 0, 40)}\""
  def display(_), do: "That nominee"

  @doc "What a user may do on an award, with reasons when they can't."
  def status(nil, _scope),
    do: %{
      can_vote: false,
      can_nominate: false,
      can_add_entry: false,
      reasons: ["Log in to vote."],
      weight: 0.0
    }

  def status(user_id, %Scope{} = s) do
    member = Members.get(user_id)

    base =
      cond do
        is_nil(member) or not member.in_guild -> ["Only members of the server can take part."]
        member.is_bot -> ["Bots can't vote."]
        true -> []
      end

    voter = context(member, s)
    env = env(voter, nil, s)

    rule_reasons =
      if base == [] do
        case Rules.check(s.rules, "voter", env) do
          :ok -> []
          {:error, msgs} -> msgs
        end
      else
        []
      end

    allowed = base == [] and rule_reasons == []
    takes_nominations = s.award.nominee_source == "nominations" and s.award.method != "text"
    awaiting = takes_nominations and nominations_scheduled?(s.season)
    voting = s.season.status == "voting" and not awaiting

    nominating =
      s.season.status in ["nominating", "voting"] and takes_nominations and
        nominations_open?(s.season)

    phase =
      cond do
        voting or nominating ->
          []

        awaiting and s.season.status == "voting" ->
          ["Voting on this one opens when nominations close."]

        s.season.status in ["closed", "published"] ->
          ["Voting has closed."]

        s.season.status == "nominating" ->
          ["Voting opens after nominations."]

        true ->
          ["This season hasn't opened yet."]
      end

    %{
      can_vote: allowed and voting,
      can_nominate: allowed and nominating,
      can_add_entry:
        allowed and voting and s.award.nominee_source == "open" and Award.entries?(s.award),
      reasons: base ++ rule_reasons ++ phase,
      weight: if(allowed, do: Rules.weight(s.rules, env), else: 0.0)
    }
  end

  defp nominations_open?(%{nominations_close_at: nil}), do: true
  defp nominations_open?(season), do: nominations_scheduled?(season)

  # Nominations have a close time that hasn't passed yet, so awards built from them wait to be voted on.
  defp nominations_scheduled?(%{nominations_close_at: nil}), do: false

  defp nominations_scheduled?(%{nominations_close_at: at}),
    do: DateTime.compare(DateTime.utc_now(), at) == :lt

  @doc "Checks whether a member or entry may be nominated or voted for by `voter_id`."
  def nominee_check(nil, _voter_id, _scope, _action), do: {:error, "That nominee doesn't exist."}

  def nominee_check(%Member{} = nominee, voter_id, %Scope{} = s, action) do
    self_allowed =
      if action == :vote, do: s.award.allow_self_vote, else: s.award.allow_self_nomination

    cond do
      not Award.members?(s.award) ->
        {:error, "This award is for write-ins, not members."}

      not nominee.in_guild ->
        {:error, "#{Member.display_name(nominee)} isn't in the server."}

      nominee.is_bot ->
        {:error, "Bots can't be nominated."}

      nominee.id == voter_id and not self_allowed ->
        {:error,
         if(action == :vote,
           do: "You can't vote for yourself.",
           else: "You can't nominate yourself."
         )}

      true ->
        run_nominee_rules(nominee, voter_id, s)
    end
  end

  def nominee_check(%Entry{} = entry, voter_id, %Scope{} = s, action) do
    self_allowed =
      if action == :vote, do: s.award.allow_self_vote, else: s.award.allow_self_nomination

    cond do
      not Award.entries?(s.award) ->
        {:error, "This award doesn't take write-ins."}

      Award.messages?(s.award) and not Entry.message?(entry) ->
        {:error, "This award is for Discord messages."}

      Entry.message?(entry) and not Award.messages?(s.award) ->
        {:error, "This award doesn't take messages."}

      entry.hidden ->
        {:error, "That entry was removed."}

      Entry.message?(entry) and voter_id != nil and voter_id in entry.member_ids and
          not self_allowed ->
        {:error,
         if(action == :vote,
           do: "You can't vote for your own message.",
           else: "You can't nominate your own message."
         )}

      true ->
        run_nominee_rules(entry, voter_id, s)
    end
  end

  defp run_nominee_rules(nominee, voter_id, s) do
    voter = voter_id && voter_id |> Members.get() |> context(s)

    case Rules.check(s.rules, "nominee", env(voter, context(nominee, s), s)) do
      :ok -> :ok
      {:error, [msg | _]} -> {:error, msg}
    end
  end

  @doc "Nominees with their nominations, reasons and eligibility for the viewer."
  def nominees(%Scope{} = s, viewer_id) do
    noms =
      Nomination
      |> where(award_id: ^s.award.id)
      |> order_by(asc: :inserted_at)
      |> Repo.all()

    ballot_entries =
      if s.award.nominee_source in ["open", "any_member"] and Award.entries?(s.award) do
        from(e in Entry, where: e.award_id == ^s.award.id and not e.hidden)
        |> Repo.all()
        |> Enum.map(&Entry.nominee_id/1)
      else
        []
      end

    ballot_members =
      if s.award.nominee_source in ["open", "any_member"] and Award.members?(s.award) do
        from(m in Member, where: m.in_guild and not m.is_bot, select: m.id, limit: 1000)
        |> Repo.all()
      else
        []
      end

    ids = Enum.map(noms, & &1.nominee_id) ++ ballot_entries ++ ballot_members
    resolved = resolve(ids, s.award.id)
    nominators = Members.by_ids(Enum.map(noms, & &1.nominator_id))
    by_nominee = Enum.group_by(noms, & &1.nominee_id)

    ids
    |> Enum.uniq()
    |> Enum.map(fn nominee_id ->
      list = Map.get(by_nominee, nominee_id, [])
      nominee = resolved[nominee_id]
      member_noms = Enum.filter(list, &(&1.source == "member"))
      eligible = nominee && nominee_check(nominee, viewer_id, s, :vote)

      on_ballot =
        case s.award.nominee_source do
          "fixed" -> Enum.any?(list, &(&1.source == "fixed"))
          "nominations" -> length(member_noms) >= s.award.min_nominations
          _ -> true
        end

      %{
        id: nominee_id,
        nominee: nominee,
        nominations: length(member_noms),
        on_ballot: on_ballot,
        eligible: eligible == :ok and on_ballot,
        ineligible_reason:
          cond do
            not on_ballot and s.award.nominee_source == "nominations" ->
              "Needs #{s.award.min_nominations} nominations."

            not on_ballot ->
              "Not on the ballot."

            eligible == :ok ->
              nil

            true ->
              elem(eligible, 1)
          end,
        reasons:
          member_noms
          |> Enum.filter(&(&1.reason not in [nil, ""]))
          |> Enum.map(&%{by: nominators[&1.nominator_id], text: &1.reason, at: &1.inserted_at})
      }
    end)
    |> Enum.reject(&(is_nil(&1.nominee) or match?(%Entry{hidden: true}, &1.nominee)))
    |> Enum.sort_by(&{-&1.nominations, String.downcase(display(&1.nominee))})
  end

  def my_nominations(award_id, user_id) do
    Nomination
    |> where([n], n.award_id == ^award_id and n.nominator_id == ^user_id and n.source == "member")
    |> select([n], n.nominee_id)
    |> Repo.all()
  end

  def my_ballot(_award_id, nil), do: nil
  def my_ballot(award_id, user_id), do: Repo.get_by(Ballot, award_id: award_id, voter_id: user_id)

  @max_linked 10

  @doc """
  Finds or creates the write-in entry whose text matches (ignoring case, accents and punctuation).
  `member_ids` links the entry to the members it's about, like the two people in a relationship.
  A write-in linked to exactly the same members as an existing one is the same entry, whatever
  its wording, and linking more members to an existing entry adds them.
  """
  def entry_for_text(%Award{} = award, text, user_id, member_ids \\ []) do
    text = text |> to_string() |> String.trim() |> String.replace(~r/\s+/u, " ")
    normalized = Entry.normalize(text)

    with {:ok, member_ids} <- linkable_members(member_ids) do
      cond do
        not Award.entries?(award) ->
          {:error, :invalid, "This award doesn't take write-ins."}

        Award.messages?(award) ->
          {:error, :invalid, "This award takes Discord messages, not write-ins."}

        normalized == "" ->
          {:error, :invalid, "Write something."}

        String.length(text) > award.text_max_length ->
          {:error, :invalid, "Keep it under #{award.text_max_length} characters."}

        true ->
          find_or_create_entry(award, text, normalized, user_id, member_ids)
      end
    end
  end

  defp find_or_create_entry(award, text, normalized, user_id, member_ids) do
    same_people =
      member_ids != [] &&
        Repo.one(
          from e in Entry,
            where: e.award_id == ^award.id and e.member_ids == ^member_ids,
            limit: 1
        )

    entry =
      case same_people do
        %Entry{} = entry ->
          entry

        _ ->
          Repo.insert(
            %Entry{
              award_id: award.id,
              text: text,
              normalized: normalized,
              created_by: user_id,
              member_ids: member_ids
            },
            on_conflict: :nothing,
            conflict_target: [:award_id, :normalized]
          )

          award.id
          |> then(&Repo.get_by!(Entry, award_id: &1, normalized: normalized))
          |> link_members(member_ids)
      end

    if entry.hidden, do: {:error, :ineligible, "That entry was removed."}, else: {:ok, entry}
  end

  defp link_members(entry, []), do: entry

  defp link_members(%Entry{} = entry, member_ids) do
    merged = Enum.sort(Enum.uniq(entry.member_ids ++ member_ids))

    if merged == entry.member_ids,
      do: entry,
      else:
        entry
        |> Ecto.Changeset.change(member_ids: Enum.take(merged, @max_linked))
        |> Repo.update!()
  end

  @doc "Replaces the members an entry is linked to."
  def set_entry_members(id, member_ids, actor) do
    with %Entry{} = entry <- Repo.get(Entry, id) || {:error, :not_found},
         {:ok, member_ids} <- linkable_members(member_ids) do
      entry = entry |> Ecto.Changeset.change(member_ids: member_ids) |> Repo.update!()

      Analytics.track_server("entry_members_set", actor, %{
        award_id: entry.award_id,
        entry_id: entry.id,
        members: length(member_ids)
      })

      {:ok, entry}
    end
  end

  @doc "Ids of the messages already entered for an award, hidden ones included."
  def message_ids(award_id) do
    Repo.all(
      from e in Entry,
        where: e.award_id == ^award_id and not is_nil(e.message_id),
        select: e.message_id
    )
  end

  @doc """
  Finds or creates the entry for a Discord message on this award. A new one is fetched from
  Discord, which also checks that `user_id` can read the channel it's in.
  """
  def entry_for_message(%Award{} = award, message_id, channel_id, user_id) do
    message_id = to_string(message_id)

    cond do
      not Award.messages?(award) ->
        {:error, :invalid, "This award doesn't take messages."}

      entry = Repo.get_by(Entry, award_id: award.id, message_id: message_id) ->
        if entry.hidden,
          do: {:error, :ineligible, "That message was removed."},
          else: {:ok, entry}

      true ->
        with {:ok, snap} <- Messages.fetch_for(user_id, to_string(channel_id), message_id) do
          snap = Messages.stringify(snap)

          Repo.insert(
            %Entry{
              award_id: award.id,
              text: Messages.label(snap),
              normalized: "message " <> message_id,
              created_by: user_id,
              member_ids: Enum.reject([get_in(snap, ["author", "id"])], &is_nil/1),
              message_id: message_id,
              message: snap
            },
            on_conflict: :nothing
          )

          {:ok, Repo.get_by!(Entry, award_id: award.id, message_id: message_id)}
        end
    end
  end

  defp linkable_members(nil), do: {:ok, []}

  defp linkable_members(ids) when is_list(ids) do
    ids =
      ids
      |> Enum.map(&to_string/1)
      |> Enum.map(&String.trim/1)
      |> Enum.reject(&(&1 == ""))
      |> Enum.uniq()
      |> Enum.sort()

    found = Members.by_ids(ids)

    cond do
      length(ids) > @max_linked ->
        {:error, :invalid, "Link at most #{@max_linked} people."}

      Enum.any?(ids, &(not Map.has_key?(found, &1))) ->
        {:error, :invalid, "Someone you linked isn't in the server."}

      true ->
        {:ok, ids}
    end
  end

  defp linkable_members(_), do: {:error, :invalid, "member_ids must be a list."}

  def nominate(user_id, %Award{} = award, params) do
    s = scope(award)
    status = status(user_id, s)
    mine = my_nominations(award.id, user_id)

    with true <-
           status.can_nominate ||
             {:error, :ineligible, hd(status.reasons ++ ["You can't nominate."])},
         {:ok, nominee} <- nominee_from_params(award, params, user_id),
         nominee_id = nominee_id(nominee),
         true <- nominee_id not in mine || {:error, :invalid, "You already nominated that."},
         true <-
           length(mine) < award.nominations_per_voter ||
             {:error, :invalid, "You can nominate #{award.nominations_per_voter} for this award."},
         :ok <- tag(nominee_check(nominee, user_id, s, :nominate)) do
      reason =
        params["reason"] &&
          params["reason"] |> to_string() |> String.trim() |> String.slice(0, 500)

      nomination =
        Repo.insert!(%Nomination{
          award_id: award.id,
          nominee_id: nominee_id,
          nominator_id: user_id,
          reason: reason
        })

      Analytics.track_server("nomination_created", user_id, %{
        award_id: award.id,
        season_id: award.season_id,
        nominee_id: nominee_id,
        kind:
          case nominee do
            %Entry{message_id: id} when is_binary(id) -> "message"
            %Entry{} -> "entry"
            _ -> "member"
          end,
        has_reason: reason not in [nil, ""]
      })

      {:ok, nomination}
    end
  end

  defp nominee_from_params(award, %{"message_id" => id} = params, user_id) when is_binary(id),
    do: entry_for_message(award, id, params["channel_id"], user_id)

  defp nominee_from_params(award, %{"text" => text} = params, user_id)
       when is_binary(text) and not is_map_key(params, "nominee_id"),
       do: entry_for_text(award, text, user_id, params["member_ids"])

  defp nominee_from_params(award, %{"nominee_id" => id}, _user_id) when is_binary(id) do
    case resolve_one(id, award.id) do
      nil -> {:error, :not_found, "That nominee doesn't exist."}
      nominee -> {:ok, nominee}
    end
  end

  defp nominee_from_params(_award, _params, _user_id),
    do: {:error, :invalid, "Send nominee_id, text or message_id."}

  def nominee_id(%Member{id: id}), do: id
  def nominee_id(%Entry{} = e), do: Entry.nominee_id(e)

  def unnominate(user_id, %Award{} = award, nominee_id) do
    season = Seasons.get_season(award.season_id)

    cond do
      season.status not in ["nominating", "voting"] ->
        {:error, :closed, "Nominations are closed."}

      season.status == "voting" and voted_for?(award.id, nominee_id) ->
        {:error, :invalid, "People have already voted for that one, so your nomination stays."}

      true ->
        {n, _} =
          from(n in Nomination,
            where:
              n.award_id == ^award.id and n.nominator_id == ^user_id and
                n.nominee_id == ^nominee_id and
                n.source == "member"
          )
          |> Repo.delete_all()

        if n > 0,
          do:
            Analytics.track_server("nomination_removed", user_id, %{
              award_id: award.id,
              nominee_id: nominee_id
            })

        :ok
    end
  end

  defp voted_for?(award_id, nominee_id) do
    from(b in Ballot,
      where:
        b.award_id == ^award_id and
          fragment(
            "EXISTS (SELECT 1 FROM unnest(?) AS c WHERE c->>'nominee_id' = ?)",
            b.choices,
            ^nominee_id
          )
    )
    |> Repo.exists?()
  end

  def add_fixed_nominee(%Award{} = award, params, actor) do
    with {:ok, nominee} <- nominee_from_params(award, params, actor) do
      id = nominee_id(nominee)

      Repo.insert(
        %Nomination{award_id: award.id, nominee_id: id, nominator_id: actor, source: "fixed"},
        on_conflict: :nothing
      )

      {:ok, id}
    end
  end

  def remove_fixed_nominee(%Award{} = award, nominee_id) do
    from(n in Nomination,
      where: n.award_id == ^award.id and n.nominee_id == ^nominee_id and n.source == "fixed"
    )
    |> Repo.delete_all()

    :ok
  end

  def hide_entry(id, actor), do: set_entry_hidden(id, true, actor)
  def restore_entry(id, actor), do: set_entry_hidden(id, false, actor)

  defp set_entry_hidden(id, hidden, actor) do
    case Repo.get(Entry, id) do
      nil ->
        {:error, :not_found}

      entry ->
        entry |> Ecto.Changeset.change(hidden: hidden) |> Repo.update!()

        Analytics.track_server(if(hidden, do: "entry_hidden", else: "entry_restored"), actor, %{
          award_id: entry.award_id,
          entry_id: entry.id
        })

        :ok
    end
  end

  @doc "An award's hidden entries, most recently hidden first."
  def hidden_entries(award_id) do
    from(e in Entry, where: e.award_id == ^award_id and e.hidden, order_by: [desc: e.updated_at])
    |> Repo.all()
  end

  @doc "Validates and stores a ballot; every change is also kept in ballot_revisions."
  def cast(user_id, %Award{} = award, choices) when is_list(choices) do
    s = scope(award)
    status = status(user_id, s)

    with true <-
           status.can_vote || {:error, :ineligible, hd(status.reasons ++ ["You can't vote."])},
         {:ok, choices} <- normalize(choices, award, user_id),
         :ok <- check_nominees(choices, user_id, s) do
      existing = my_ballot(award.id, user_id)
      now = DateTime.utc_now()

      {:ok, ballot} =
        Repo.transaction(fn ->
          ballot =
            Repo.insert!(
              %Ballot{
                award_id: award.id,
                voter_id: user_id,
                choices: choices,
                weight: status.weight
              },
              on_conflict: [set: [choices: choices, weight: status.weight, updated_at: now]],
              conflict_target: [:award_id, :voter_id],
              returning: true
            )

          revise(ballot, award, if(existing, do: "change", else: "cast"), now)
          ballot
        end)

      Analytics.track_server(if(existing, do: "ballot_changed", else: "ballot_cast"), user_id, %{
        award_id: award.id,
        season_id: award.season_id,
        method: award.method,
        choices: length(choices),
        weight: status.weight
      })

      {:ok, ballot}
    end
  end

  def cast(_user_id, _award, _choices), do: {:error, :invalid, "choices must be a list."}

  def retract(user_id, %Award{} = award) do
    season = Seasons.get_season(award.season_id)

    cond do
      season.status != "voting" ->
        {:error, :closed, "Voting is closed."}

      ballot = my_ballot(award.id, user_id) ->
        Repo.transaction(fn ->
          Repo.delete!(ballot)
          revise(%{ballot | choices: []}, award, "retract", DateTime.utc_now())
        end)

        Analytics.track_server("ballot_retracted", user_id, %{
          award_id: award.id,
          season_id: award.season_id
        })

        :ok

      true ->
        :ok
    end
  end

  defp revise(ballot, award, action, now) do
    Repo.insert!(%BallotRevision{
      award_id: award.id,
      season_id: award.season_id,
      voter_id: ballot.voter_id,
      action: action,
      choices: ballot.choices,
      weight: ballot.weight,
      at: now
    })
  end

  defp normalize(choices, %Award{method: "text"} = award, _user_id) do
    texts =
      choices
      |> Enum.map(
        &(&1
          |> field("text")
          |> to_string()
          |> String.trim()
          |> String.replace(~r/\s+/u, " "))
      )
      |> Enum.reject(&(&1 == ""))

    cond do
      texts == [] ->
        {:error, :invalid, "Write an answer."}

      length(texts) > award.max_choices ->
        {:error, :invalid, "Up to #{award.max_choices} answers."}

      Enum.any?(texts, &(String.length(&1) > award.text_max_length)) ->
        {:error, :invalid, "Keep answers under #{award.text_max_length} characters."}

      length(Enum.uniq_by(texts, &Entry.normalize/1)) != length(texts) ->
        {:error, :invalid, "Each answer once."}

      true ->
        {:ok,
         Enum.map(
           texts,
           &%{"nominee_id" => nil, "rank" => nil, "score" => nil, "tier" => nil, "text" => &1}
         )}
    end
  end

  defp normalize(choices, award, user_id) do
    with {:ok, parsed} <- write_ins(choices, award, user_id) do
      ids = Enum.map(parsed, & &1["nominee_id"])

      cond do
        parsed == [] ->
          {:error, :invalid, "Pick someone."}

        Enum.any?(ids, &(&1 in [nil, ""])) ->
          {:error, :invalid, "Every choice needs a nominee_id."}

        length(Enum.uniq(ids)) != length(ids) ->
          {:error, :invalid, "Pick each one once."}

        true ->
          by_method(award.method, parsed, award)
      end
    end
  end

  defp write_ins(choices, award, user_id) do
    Enum.reduce_while(choices, {:ok, []}, fn c, {:ok, acc} ->
      id = field(c, "nominee_id")
      text = field(c, "text")
      message_id = field(c, "message_id")

      base = %{
        "rank" => field(c, "rank"),
        "score" => field(c, "score"),
        "tier" => field(c, "tier"),
        "text" => nil
      }

      cond do
        is_binary(id) and id != "" ->
          {:cont, {:ok, [Map.put(base, "nominee_id", id) | acc]}}

        is_binary(message_id) and award.nominee_source == "open" ->
          case entry_for_message(award, message_id, field(c, "channel_id"), user_id) do
            {:ok, entry} ->
              {:cont, {:ok, [Map.put(base, "nominee_id", Entry.nominee_id(entry)) | acc]}}

            {:error, msg} when is_binary(msg) ->
              {:halt, {:error, :invalid, msg}}

            error ->
              {:halt, error}
          end

        is_binary(text) and award.nominee_source == "open" ->
          case entry_for_text(award, text, user_id) do
            {:ok, entry} ->
              {:cont, {:ok, [Map.put(base, "nominee_id", Entry.nominee_id(entry)) | acc]}}

            error ->
              {:halt, error}
          end

        is_binary(text) ->
          {:halt, {:error, :invalid, "This award doesn't take write-ins on the ballot."}}

        true ->
          {:cont, {:ok, [Map.put(base, "nominee_id", nil) | acc]}}
      end
    end)
    |> case do
      {:ok, list} -> {:ok, Enum.reverse(list)}
      error -> error
    end
  end

  defp field(%{} = c, key), do: Map.get(c, key)
  defp field(_, _), do: nil

  defp clear(c, keep), do: Enum.reduce(~w(rank score tier text) -- keep, c, &Map.put(&2, &1, nil))

  defp by_method("plurality", [c], _), do: {:ok, [c |> clear([]) |> Map.put("rank", 1)]}
  defp by_method("plurality", _, _), do: {:error, :invalid, "Pick one."}

  defp by_method("approval", list, award) do
    if length(list) <= award.max_choices,
      do: {:ok, Enum.map(list, &clear(&1, []))},
      else: {:error, :invalid, "Pick up to #{award.max_choices}."}
  end

  defp by_method("ranked", list, award) do
    if length(list) <= award.max_choices do
      ranked =
        list
        |> Enum.with_index()
        |> Enum.sort_by(fn {c, i} ->
          {if(is_integer(c["rank"]), do: c["rank"], else: 1000 + i), i}
        end)
        |> Enum.with_index(1)
        |> Enum.map(fn {{c, _}, rank} -> c |> clear([]) |> Map.put("rank", rank) end)

      {:ok, ranked}
    else
      {:error, :invalid, "Rank up to #{award.max_choices}."}
    end
  end

  defp by_method("score", list, award) do
    if Enum.all?(
         list,
         &(is_integer(&1["score"]) and &1["score"] >= 1 and &1["score"] <= award.score_max)
       ),
       do: {:ok, Enum.map(list, &clear(&1, ["score"]))},
       else: {:error, :invalid, "Scores go from 1 to #{award.score_max}."}
  end

  defp by_method("star", list, award) do
    if Enum.all?(
         list,
         &(is_integer(&1["score"]) and &1["score"] >= 0 and &1["score"] <= award.score_max)
       ),
       do: {:ok, Enum.map(list, &clear(&1, ["score"]))},
       else: {:error, :invalid, "Stars go from 0 to #{award.score_max}."}
  end

  defp by_method("tier", list, award) do
    keys = award |> Award.tiers() |> Enum.map(& &1["key"])

    if Enum.all?(list, &(&1["tier"] in keys)),
      do: {:ok, Enum.map(list, &clear(&1, ["tier"]))},
      else: {:error, :invalid, "Put each one in a tier: #{Enum.join(keys, ", ")}."}
  end

  defp check_nominees(choices, user_id, s) do
    if s.award.method == "text" do
      :ok
    else
      resolved = resolve(Enum.map(choices, & &1["nominee_id"]), s.award.id)
      allowed = on_ballot_ids(s.award)

      Enum.reduce_while(choices, :ok, fn c, :ok ->
        id = c["nominee_id"]
        nominee = resolved[id]

        result =
          if allowed != :any and not MapSet.member?(allowed, id),
            do: {:error, "#{display(nominee)} isn't on the ballot."},
            else: nominee_check(nominee, user_id, s, :vote)

        case result do
          :ok -> {:cont, :ok}
          {:error, msg} -> {:halt, {:error, :ineligible, msg}}
        end
      end)
    end
  end

  def on_ballot_ids(%Award{nominee_source: source}) when source in ["any_member", "open"],
    do: :any

  def on_ballot_ids(%Award{nominee_source: "fixed"} = award) do
    from(n in Nomination,
      where: n.award_id == ^award.id and n.source == "fixed",
      select: n.nominee_id
    )
    |> Repo.all()
    |> MapSet.new()
  end

  def on_ballot_ids(%Award{} = award) do
    from(n in Nomination,
      where: n.award_id == ^award.id and n.source == "member",
      group_by: n.nominee_id,
      having: count(n.id) >= ^award.min_nominations,
      select: n.nominee_id
    )
    |> Repo.all()
    |> MapSet.new()
  end

  defp tag(:ok), do: :ok
  defp tag({:error, msg}), do: {:error, :ineligible, msg}

  @doc "Ballots for tallying; votes for hidden entries are dropped."
  def ballots(%Award{} = award) do
    hidden =
      from(e in Entry, where: e.award_id == ^award.id and e.hidden, select: e.id)
      |> Repo.all()
      |> MapSet.new(&"entry:#{&1}")

    Ballot
    |> where(award_id: ^award.id)
    |> Repo.all()
    |> Enum.map(fn b ->
      %{b | choices: Enum.reject(b.choices, &MapSet.member?(hidden, &1["nominee_id"]))}
    end)
  end
end
