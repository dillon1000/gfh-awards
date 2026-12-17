defmodule Awards.Analytics do
  @moduledoc "Append-only event log for server actions and client analytics."

  require Logger
  alias Awards.Repo
  alias Awards.Analytics.Event

  @client_types ~r/^[a-z][a-z0-9_.:-]{0,63}$/

  def track_server(type, actor_id, props \\ %{}, meta \\ %{}) do
    Repo.insert_all(Event, [
      Map.merge(
        %{at: DateTime.utc_now(), type: type, source: "server", actor_id: actor_id, props: stringify(props)},
        Map.take(meta, [:session_id, :path, :user_agent, :ip_hash, :referrer])
      )
    ])

    :ok
  rescue
    e ->
      Logger.warning("Event insert failed: #{Exception.message(e)}")
      :ok
  end

  @doc "Stores up to 100 client events; anything malformed is dropped."
  def ingest(events, meta) when is_list(events) do
    now = DateTime.utc_now()

    rows =
      events
      |> Enum.take(100)
      |> Enum.filter(&(is_map(&1) and is_binary(&1["type"]) and Regex.match?(@client_types, &1["type"])))
      |> Enum.map(fn e ->
        %{
          at: client_time(e["at"], now),
          type: e["type"],
          source: "client",
          actor_id: meta[:actor_id],
          session_id: meta[:session_id],
          path: e["path"] |> to_string() |> String.slice(0, 500),
          referrer: meta[:referrer],
          user_agent: meta[:user_agent],
          ip_hash: meta[:ip_hash],
          props: if(is_map(e["props"]), do: trim_props(e["props"]), else: %{})
        }
      end)

    if rows != [], do: Repo.insert_all(Event, rows)
    length(rows)
  end

  def ingest(_, _), do: 0

  defp client_time(at, now) when is_binary(at) do
    case DateTime.from_iso8601(at) do
      {:ok, t, _} -> if abs(DateTime.diff(now, t)) < 86_400, do: Awards.Members.Sync.usec(t), else: now
      _ -> now
    end
  end

  defp client_time(_, now), do: now

  defp trim_props(props) do
    encoded = Jason.encode!(props)
    if byte_size(encoded) > 4000, do: %{"truncated" => true}, else: props
  end

  defp stringify(map), do: map |> Jason.encode!() |> Jason.decode!()

  def ip_hash(nil), do: nil

  def ip_hash(ip) do
    salt = Application.get_env(:awards, AwardsWeb.Endpoint)[:secret_key_base] || ""
    :crypto.hash(:sha256, salt <> ip) |> Base.url_encode64(padding: false) |> binary_part(0, 16)
  end
end
