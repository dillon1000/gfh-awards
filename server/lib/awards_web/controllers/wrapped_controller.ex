defmodule AwardsWeb.WrappedController do
  use AwardsWeb, :controller

  alias Awards.{Members, Messages, Wrapped}
  alias AwardsWeb.Serial

  @doc "My year and the server's year, from the channels I can read."
  def show(conn, params) do
    user_id = conn.assigns.user.id
    years = Wrapped.years()
    year = year(params["year"], years)

    if is_nil(year) do
      json(conn, %{year: nil, years: [], me: nil, server: nil, members: %{}, sources: %{}})
    else
      all = Messages.channels()

      perms =
        user_id
        |> Messages.readable_ids(all)
        |> MapSet.reject(&(all[&1]["nsfw"] == true))
        |> MapSet.to_list()

      me = Wrapped.member(user_id, year, perms)
      server = Wrapped.server(year, perms)
      ids = [user_id | member_ids(me) ++ member_ids(server)]
      roles = Members.roles_by_id()

      members =
        ids |> Members.by_ids() |> Map.new(fn {id, m} -> {id, Serial.member(m, roles)} end)

      json(conn, %{
        year: year,
        years: years,
        me: me,
        server: server,
        members: members,
        sources: Wrapped.sources()
      })
    end
  end

  defp year(value, years) do
    case value && Integer.parse(to_string(value)) do
      {y, ""} -> if y in years, do: y, else: List.first(years)
      _ -> List.first(years)
    end
  end

  defp member_ids(%{} = data) do
    bot = data[:bot] || %{}
    polls = bot["polls"] || %{}

    [
      Enum.map(data[:people] || [], & &1.id),
      Enum.map(data[:posters] || [], & &1.id),
      Enum.map(data[:most_cancellable] || [], & &1.id),
      Enum.map(get_in(data, [:reactions, :fans]) || [], & &1.id),
      Enum.map(get_in(data, [:reactions, :favorites]) || [], & &1.id),
      get_in(polls, ["twin", "id"]),
      get_in(polls, ["rival", "id"]),
      get_in(bot, ["voice_buddy", "id"])
    ]
    |> List.flatten()
    |> Enum.reject(&is_nil/1)
  end
end
