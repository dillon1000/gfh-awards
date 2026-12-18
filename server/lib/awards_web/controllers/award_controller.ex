defmodule AwardsWeb.AwardController do
  use AwardsWeb, :controller

  alias Awards.{Members, Seasons, Voting}
  alias AwardsWeb.{Results, Serial}

  action_fallback AwardsWeb.FallbackController

  def show(conn, %{"id" => id}) do
    with {:ok, award, season} <- load(conn, id) do
      user_id = conn.assigns.user && conn.assigns.user.id
      scope = Voting.scope(award)
      roles = scope.roles
      nominees = scope |> Voting.nominees(user_id) |> visible_to(conn) |> refresh_messages()
      members = people(nominees)

      me =
        if user_id do
          Serial.me(
            Voting.status(user_id, scope),
            Voting.my_ballot(award.id, user_id),
            Voting.my_nominations(award.id, user_id)
          )
        end

      json(conn, %{
        award:
          Serial.award(
            award,
            Seasons.award_stats([award.id])[award.id],
            me,
            conn.assigns.is_admin
          ),
        season: Serial.season(season, nil),
        nominees: Enum.map(nominees, &Serial.nominee(&1, members, roles)),
        rules: Enum.map(scope.rules, &Serial.rule/1)
      })
    end
  end

  def results(conn, %{"id" => id}) do
    with {:ok, award, season} <- load(conn, id) do
      json(conn, Results.build(award, season, conn.assigns.is_admin))
    end
  end

  def nominate(conn, %{"id" => id} = params) do
    with {:ok, award, _season} <- load(conn, id),
         {:ok, nomination} <-
           Voting.nominate(conn.assigns.user.id, award, Map.drop(params, ["id"])) do
      render_nominee(conn, award, nomination.nominee_id)
    end
  end

  def unnominate(conn, %{"id" => id, "nominee_id" => nominee_id}) do
    with {:ok, award, _} <- load(conn, id),
         :ok <- Voting.unnominate(conn.assigns.user.id, award, nominee_id) do
      send_resp(conn, 204, "")
    end
  end

  def vote(conn, %{"id" => id} = params) do
    with {:ok, award, _} <- load(conn, id),
         {:ok, ballot} <- Voting.cast(conn.assigns.user.id, award, params["choices"]) do
      json(conn, %{ballot: Serial.ballot(ballot)})
    end
  end

  def retract(conn, %{"id" => id}) do
    with {:ok, award, _} <- load(conn, id),
         :ok <- Voting.retract(conn.assigns.user.id, award) do
      send_resp(conn, 204, "")
    end
  end

  def render_nominee(conn, award, nominee_id) do
    scope = Voting.scope(award)
    nominees = Voting.nominees(scope, conn.assigns.user && conn.assigns.user.id)

    case Enum.find(nominees, &(&1.id == nominee_id)) do
      nil -> json(conn, %{nominee: nil})
      n -> json(conn, %{nominee: Serial.nominee(n, people([n]), scope.roles)})
    end
  end

  defp refresh_messages(nominees) do
    fresh =
      nominees
      |> Enum.map(& &1.nominee)
      |> Enum.filter(&match?(%Awards.Seasons.Entry{message_id: id} when is_binary(id), &1))
      |> Awards.Messages.refresh()
      |> Map.new(&{&1.id, &1})

    Enum.map(nominees, fn
      %{nominee: %Awards.Seasons.Entry{id: id}} = n when is_map_key(fresh, id) ->
        %{n | nominee: fresh[id]}

      n ->
        n
    end)
  end

  defp visible_to(nominees, conn) do
    if conn.assigns.is_member or conn.assigns.is_admin,
      do: nominees,
      else:
        Enum.reject(
          nominees,
          &(match?(%Awards.Members.Member{}, &1.nominee) and &1.nominations == 0)
        )
  end

  def people(nominees) do
    nominees
    |> Enum.flat_map(fn
      %{nominee: %Awards.Seasons.Entry{} = e} ->
        Enum.reject([e.created_by | e.member_ids], &is_nil/1)

      _ ->
        []
    end)
    |> Members.by_ids()
  end

  @doc "Suggested messages for a message award, from channels the member can read."
  def suggestions(conn, %{"id" => id}) do
    with {:ok, award, _season} <- load(conn, id) do
      messages =
        cond do
          award.nominee_type != "message" or not Awards.Archive.available?() ->
            []

          not Awards.Archive.suggested?(award.id) ->
            Awards.Archive.SuggestWorker.enqueue(award.season_id)
            []

          true ->
            Awards.Archive.suggestions(award, conn.assigns.user.id, Voting.message_ids(award.id))
        end

      json(conn, %{messages: messages})
    end
  end

  defp load(conn, id) do
    with %{} = award <- Seasons.get_award(id),
         %{} = season <- Seasons.get_season(award.season_id),
         true <- season.status != "draft" or conn.assigns.is_admin do
      {:ok, award, season}
    else
      _ -> {:error, :not_found}
    end
  end
end
