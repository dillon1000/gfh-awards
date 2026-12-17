defmodule Awards.Rules.Context do
  @moduledoc "Builds the map a member exposes to rule expressions."

  alias Awards.Members.Member

  @discord_epoch 1_420_070_400_000

  def member(nil, _roles_by_id, _extras), do: nil

  def member(%Member{} = m, roles_by_id, extras) do
    now = DateTime.utc_now()

    %{
      "id" => m.id,
      "kind" => "member",
      "text" => nil,
      "username" => m.username,
      "display_name" => Member.display_name(m),
      "nick" => m.nick,
      "roles" =>
        m.role_ids |> Enum.map(&roles_by_id[&1]) |> Enum.reject(&is_nil/1) |> Enum.map(& &1.name),
      "role_ids" => m.role_ids,
      "member_ids" => [m.id],
      "channel" => nil,
      "posted_at" => nil,
      "joined_at" => m.joined_at && DateTime.to_iso8601(m.joined_at),
      "days_in_server" => days(m.joined_at, now),
      "account_age_days" => days(created_at(m.id), now),
      "is_bot" => m.is_bot,
      "is_booster" => not is_nil(m.premium_since),
      "boosting_days" => days(m.premium_since, now) || 0,
      "in_guild" => m.in_guild,
      "nominations" => Map.get(extras, :nominations, 0),
      "nominations_season" => Map.get(extras, :nominations_season, 0),
      "ballots_cast" => Map.get(extras, :ballots_cast, 0),
      "logins" => Map.get(extras, :logins, 0)
    }
  end

  @member_keys ~w(username display_name nick joined_at days_in_server account_age_days is_bot is_booster
                  in_guild ballots_cast logins)

  def entry(entry, extras) do
    message = entry.message

    @member_keys
    |> Map.new(&{&1, nil})
    |> Map.merge(%{
      "id" => Awards.Seasons.Entry.nominee_id(entry),
      "kind" => if(message, do: "message", else: "entry"),
      "text" => if(message, do: message["content"], else: entry.text),
      "channel" => message && message["channel_name"],
      "posted_at" => message && message["timestamp"],
      "roles" => [],
      "role_ids" => [],
      "member_ids" => entry.member_ids || [],
      "boosting_days" => 0,
      "nominations" => Map.get(extras, :nominations, 0),
      "nominations_season" => Map.get(extras, :nominations_season, 0)
    })
  end

  def created_at(id) do
    case Integer.parse(id) do
      {n, ""} -> DateTime.from_unix!(Bitwise.bsr(n, 22) + @discord_epoch, :millisecond)
      _ -> nil
    end
  end

  defp days(nil, _now), do: nil
  defp days(t, now), do: div(DateTime.diff(now, t), 86_400)
end
