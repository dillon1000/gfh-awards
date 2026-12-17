defmodule Awards.Analytics.Datasets do
  @moduledoc "Every table as a downloadable dataset, streamed as CSV or NDJSON."

  alias Awards.Repo

  @datasets [
    {"members", "guild_members", "Every server member ever seen, with roles and join dates."},
    {"member_changes", "member_changes", "Joins, leaves, renames, role and boost changes detected by each sync."},
    {"member_snapshots", "member_snapshots", "One row per member per day: roles, name, boosting."},
    {"roles", "guild_roles", "Server roles, colours, positions and permissions."},
    {"sync_runs", "sync_runs", "Each member sync from Discord."},
    {"users", "users", "Site logins."},
    {"seasons", "seasons", "Award seasons."},
    {"awards", "awards", "Award categories and their voting settings."},
    {"rules", "rules", "Eligibility and weight rules."},
    {"nominations", "nominations", "Every nomination with its reason."},
    {"ballots", "ballots", "Current ballots: choices, ranks, scores and weight."},
    {"ballot_revisions", "ballot_revisions", "Every cast, change and retraction of a ballot."},
    {"events", "events", "Server and client analytics events."}
  ]

  def list do
    Enum.map(@datasets, fn {name, table, doc} ->
      %{rows: rows} = Repo.query!("SELECT count(*) FROM #{table}")
      [[count]] = rows
      %{name: name, rows: count, description: doc, columns: columns(table)}
    end)
  end

  def table(name) do
    Enum.find_value(@datasets, fn {n, t, _} -> if n == name, do: t end)
  end

  defp columns(table) do
    %{rows: rows} =
      Repo.query!(
        "SELECT column_name, data_type FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position",
        [table]
      )

    Enum.map(rows, fn [n, t] -> %{name: n, type: t} end)
  end

  @doc "Streams rows of a table to `fun` in chunks, inside a transaction."
  def stream(table, fun) do
    Repo.transaction(
      fn ->
        %{columns: cols} = Repo.query!("SELECT * FROM #{table} LIMIT 0")
        fun.({:columns, cols})

        Ecto.Adapters.SQL.stream(Repo, "SELECT * FROM #{table} ORDER BY 1", [], max_rows: 1000)
        |> Enum.each(fn %{rows: rows} -> fun.({:rows, rows}) end)
      end,
      timeout: :infinity
    )
  end

  def csv_value(nil), do: ""
  def csv_value(%DateTime{} = t), do: DateTime.to_iso8601(t)
  def csv_value(%NaiveDateTime{} = t), do: NaiveDateTime.to_iso8601(t)
  def csv_value(%Date{} = d), do: Date.to_iso8601(d)
  def csv_value(v) when is_map(v) or is_list(v), do: Jason.encode!(v)
  def csv_value(v), do: to_string(v)

  def json_value(%NaiveDateTime{} = t), do: NaiveDateTime.to_iso8601(t)
  def json_value(v), do: v
end
