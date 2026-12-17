defmodule AwardsWeb.Plugs.ServerHeaders do
  @moduledoc """
  Stamps every response with what served it: the stack and its versions, the deploy,
  the BEAM it ran on, how long the request took and how much of that was the database.
  """

  import Plug.Conn

  @db_key {__MODULE__, :db}
  @static_key {__MODULE__, :static}

  def init(opts), do: opts

  def call(conn, _opts) do
    started = System.monotonic_time()
    Process.put(@db_key, {0, 0})

    conn
    |> merge_resp_headers(static_headers())
    |> register_before_send(&stamp(&1, started))
  end

  @doc "Counts Ecto queries run by the request process and notes the boot time. Called once at boot."
  def attach do
    :persistent_term.erase(@static_key)
    static()

    :telemetry.attach(
      "awards-server-headers-db",
      [:awards, :repo, :query],
      &__MODULE__.handle_query/4,
      nil
    )
  end

  def handle_query(_event, measurements, _meta, _config) do
    case Process.get(@db_key) do
      {count, time} -> Process.put(@db_key, {count + 1, time + (measurements[:total_time] || 0)})
      nil -> :ok
    end
  end

  defp stamp(conn, started) do
    total = ms(System.monotonic_time() - started)
    {queries, db_native} = Process.get(@db_key) || {0, 0}
    db = ms(db_native)
    memory = :erlang.memory(:total)

    merge_resp_headers(conn, [
      {"server-timing",
       "db;dur=#{db};desc=\"#{queries} queries\", app;dur=#{Float.round(max(total - db, 0.0), 2)}, total;dur=#{total}"},
      {"x-response-time", "#{total}ms"},
      {"x-db-time", "#{db}ms"},
      {"x-db-queries", Integer.to_string(queries)},
      {"x-route", route(conn)},
      {"x-viewer", viewer(conn)},
      {"x-uptime", "#{div(System.monotonic_time(:second) - boot_second(), 1)}s"},
      {"x-beam-processes", Integer.to_string(:erlang.system_info(:process_count))},
      {"x-beam-memory", "#{Float.round(memory / 1_048_576, 1)}MB"},
      {"x-beam-run-queue", Integer.to_string(:erlang.statistics(:total_run_queue_lengths))}
    ])
  end

  defp route(conn) do
    case {conn.private[:phoenix_controller], conn.private[:phoenix_action]} do
      {nil, _} ->
        if conn.status == 404, do: "none", else: "static"

      {controller, action} ->
        "#{controller |> Module.split() |> Enum.drop(1) |> Enum.join(".")}##{action}"
    end
  end

  defp viewer(conn) do
    cond do
      conn.assigns[:is_admin] -> "admin"
      conn.assigns[:is_member] -> "member"
      conn.assigns[:user] -> "user"
      true -> "guest"
    end
  end

  defp ms(native),
    do: Float.round(System.convert_time_unit(native, :native, :microsecond) / 1000, 2)

  defp boot_second do
    {_, %{boot: boot}} = static()
    boot
  end

  defp static_headers do
    {headers, _} = static()
    headers
  end

  defp static do
    case :persistent_term.get(@static_key, nil) do
      nil ->
        value = {build_static(), %{boot: System.monotonic_time(:second)}}
        :persistent_term.put(@static_key, value)
        value

      value ->
        value
    end
  end

  defp build_static do
    vsn = fn app -> app |> Application.spec(:vsn) |> to_string() end
    env = fn name -> System.get_env(name) |> blank() end
    commit = env.("RAILWAY_GIT_COMMIT_SHA")

    [
      {"x-powered-by", "Phoenix/#{vsn.(:phoenix)} Elixir/#{System.version()}"},
      {"x-runtime", "Erlang/OTP #{System.otp_release()} (ERTS #{:erlang.system_info(:version)})"},
      {"x-http-server", "Bandit/#{vsn.(:bandit)}"},
      {"x-database", "PostgreSQL via Ecto/#{vsn.(:ecto_sql)} Postgrex/#{vsn.(:postgrex)}"},
      {"x-jobs", "Oban/#{vsn.(:oban)}"},
      {"x-app", "gfh-awards/#{vsn.(:awards)}"},
      {"x-commit", commit && String.slice(commit, 0, 7)},
      {"x-branch", env.("RAILWAY_GIT_BRANCH")},
      {"x-deployment-id", env.("RAILWAY_DEPLOYMENT_ID")},
      {"x-replica-id", env.("RAILWAY_REPLICA_ID")},
      {"x-region", env.("RAILWAY_REPLICA_REGION")},
      {"x-environment", env.("RAILWAY_ENVIRONMENT_NAME")},
      {"x-node", Atom.to_string(node())},
      {"x-schedulers", Integer.to_string(:erlang.system_info(:schedulers_online))},
      {"x-content-type-options", "nosniff"},
      {"x-frame-options", "DENY"},
      {"referrer-policy", "strict-origin-when-cross-origin"},
      {"x-permitted-cross-domain-policies", "none"}
    ]
    |> Enum.reject(fn {_, v} -> v in [nil, ""] end)
  end

  defp blank(nil), do: nil
  defp blank(value), do: if(String.trim(value) == "", do: nil, else: value)
end
