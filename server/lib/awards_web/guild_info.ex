defmodule AwardsWeb.GuildInfo do
  @moduledoc "Caches the guild's name and icon for a few minutes."

  @ttl_ms 10 * 60 * 1000

  def get do
    key = {__MODULE__, :guild}
    now = System.monotonic_time(:millisecond)

    case :persistent_term.get(key, nil) do
      {at, value} when now - at < @ttl_ms ->
        value

      cached ->
        case fetch() do
          {:ok, value} ->
            :persistent_term.put(key, {now, value})
            value

          _ ->
            if cached, do: elem(cached, 1), else: fallback()
        end
    end
  end

  defp fetch do
    if Awards.Discord.config(:bot_token) do
      with {:ok, g} <- Awards.Discord.guild() do
        {:ok,
         %{
           id: g["id"],
           name: g["name"],
           icon_url: g["icon"] && "https://cdn.discordapp.com/icons/#{g["id"]}/#{g["icon"]}.png?size=128",
           member_count: g["approximate_member_count"]
         }}
      end
    else
      :error
    end
  end

  defp fallback, do: %{id: Awards.Discord.config(:guild_id), name: "GFH", icon_url: nil, member_count: nil}
end
