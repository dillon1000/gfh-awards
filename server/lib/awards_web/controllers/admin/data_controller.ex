defmodule AwardsWeb.Admin.DataController do
  use AwardsWeb, :controller

  alias Awards.{Accounts, Members}
  alias Awards.Analytics.Datasets
  alias AwardsWeb.Serial

  action_fallback AwardsWeb.FallbackController

  def sync_runs(conn, _params) do
    json(conn, %{
      runs:
        Enum.map(Members.sync_runs(), &Map.take(&1, [:id, :started_at, :finished_at, :status, :trigger, :members_seen,
          :joins, :leaves, :changes, :error]))
    })
  end

  def sync(conn, _params) do
    %{"trigger" => "manual"} |> Awards.Members.SyncWorker.new() |> Oban.insert()
    send_resp(conn, 202, "")
  end

  def datasets(conn, _params), do: json(conn, %{datasets: Datasets.list()})

  def export(conn, %{"file" => file}) do
    {name, format} =
      case Path.extname(file) do
        ".csv" -> {Path.rootname(file), :csv}
        ".ndjson" -> {Path.rootname(file), :ndjson}
        _ -> {file, nil}
      end

    case {Datasets.table(name), format} do
      {nil, _} ->
        {:error, :not_found}

      {_, nil} ->
        {:error, :not_found}

      {table, format} ->
        Awards.Analytics.track_server("dataset_export", conn.assigns.user.id, %{dataset: name, format: format})

        conn =
          conn
          |> put_resp_content_type(if(format == :csv, do: "text/csv", else: "application/x-ndjson"))
          |> put_resp_header("content-disposition", ~s(attachment; filename="#{file}"))
          |> send_chunked(200)

        Process.put(:export_cols, [])

        Datasets.stream(table, fn
          {:columns, cols} ->
            Process.put(:export_cols, cols)
            if format == :csv, do: chunk(conn, NimbleCSV.RFC4180.dump_to_iodata([cols]))

          {:rows, rows} ->
            cols = Process.get(:export_cols)

            data =
              if format == :csv do
                rows |> Enum.map(fn r -> Enum.map(r, &Datasets.csv_value/1) end) |> NimbleCSV.RFC4180.dump_to_iodata()
              else
                Enum.map(rows, fn r ->
                  [cols |> Enum.zip(Enum.map(r, &Datasets.json_value/1)) |> Map.new() |> Jason.encode_to_iodata!(), "\n"]
                end)
              end

            chunk(conn, data)
        end)

        conn
    end
  end

  def users(conn, _params) do
    roles = Members.roles_by_id()
    users = Accounts.list_users()
    members = Members.by_ids(Enum.map(users, & &1.id))

    json(conn, %{
      users:
        Enum.map(users, fn u ->
          m = members[u.id]

          u
          |> Serial.user(m, roles)
          |> Map.merge(%{last_login_at: u.last_login_at, login_count: u.login_count, is_admin: Accounts.admin?(u.id, m)})
        end)
    })
  end
end
