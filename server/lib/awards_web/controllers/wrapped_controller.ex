defmodule AwardsWeb.WrappedController do
  use AwardsWeb, :controller

  alias Awards.{Members, Messages, Wrapped}
  alias Awards.Members.Member
  alias AwardsWeb.Serial

  @year 2026
  @left_out ~w(wordle)

  @doc "My 2026 and the server's 2026, from the channels I can read."
  def show(conn, _params) do
    user_id = conn.assigns.user.id
    year = if @year in Wrapped.years(), do: @year

    if is_nil(year) do
      json(conn, %{year: nil, years: [], me: nil, server: nil, members: %{}, sources: %{}})
    else
      perms = readable(user_id)
      me = Wrapped.member(user_id, year, perms)
      server = Wrapped.server(year, perms)
      ids = [user_id | member_ids(me) ++ member_ids(server)]
      roles = Members.roles_by_id()

      members =
        ids |> Members.by_ids() |> Map.new(fn {id, m} -> {id, Serial.member(m, roles)} end)

      json(conn, %{
        year: year,
        years: [year],
        me: me,
        server: server,
        members: members,
        sources: Wrapped.sources()
      })
    end
  end

  @doc "A title and a one-line roast for my year, written once by a model and kept. Nil without one."
  def title(conn, _params) do
    user_id = conn.assigns.user.id

    title =
      if @year in Wrapped.years() do
        name =
          case Members.get(user_id) do
            %Member{} = m -> Member.display_name(m)
            _ -> conn.assigns.user.global_name || conn.assigns.user.username
          end

        Wrapped.Title.fetch(user_id, name, @year, readable(user_id))
      end

    json(conn, %{title: title})
  end

  # The channels I can read, leaving out the age-restricted ones and game channels like #wordle,
  # whose pasted results swamp words, emoji and counts.
  defp readable(user_id) do
    all = Messages.channels()

    user_id
    |> Messages.readable_ids(all)
    |> MapSet.reject(&(all[&1]["nsfw"] == true or all[&1]["name"] in @left_out))
    |> MapSet.to_list()
  end

  defp member_ids(%{} = data) do
    bot = data[:bot] || %{}
    polls = bot["polls"] || %{}
    twin = data[:twin] || %{}
    voices = data[:voices] || %{}

    [
      Enum.map(data[:people] || [], & &1.id),
      Enum.map(data[:posters] || [], & &1.id),
      Enum.map(data[:most_cancellable] || [], & &1.id),
      Enum.map(get_in(data, [:reactions, :fans]) || [], & &1.id),
      Enum.map(get_in(data, [:reactions, :favorites]) || [], & &1.id),
      Enum.map(get_in(data, [:replies, :people]) || [], & &1.id),
      Enum.map(twin[:around] || [], & &1.id),
      twin[:id],
      Enum.map(voices[:people] || [], & &1.id),
      Enum.map(data[:openers] || [], & &1.id),
      Enum.map(data[:closers] || [], & &1.id),
      get_in(polls, ["twin", "id"]),
      get_in(polls, ["rival", "id"]),
      get_in(bot, ["voice_buddy", "id"])
    ]
    |> List.flatten()
    |> Enum.reject(&is_nil/1)
  end
end
