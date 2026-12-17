defmodule Awards.IngestTest do
  use Awards.DataCase, async: true

  alias Awards.Members.{Member, Sync}

  test "client events with millisecond timestamps are stored" do
    at = DateTime.utc_now() |> DateTime.truncate(:millisecond) |> DateTime.to_iso8601()
    assert 1 == Awards.Analytics.ingest([%{"type" => "page_view", "path" => "/", "at" => at}], %{})
  end

  test "Discord member payloads with millisecond timestamps upsert" do
    payload = %{
      "user" => %{"id" => "900", "username" => "zed"},
      "roles" => [],
      "joined_at" => "2024-03-01T12:00:00.355000+00:00",
      "premium_since" => "2025-01-01T00:00:00.1Z"
    }

    member = Awards.Members.upsert_from_payload(payload)
    assert %Member{id: "900"} = member
    assert Sync.attrs(payload, DateTime.utc_now()).joined_at.microsecond == {355_000, 6}
  end
end
