defmodule Awards.Members.MemberChange do
  use Ecto.Schema

  schema "member_changes" do
    field :member_id, :string
    field :sync_run_id, :id
    field :kind, :string
    field :before, :map
    field :after, :map
    field :at, :utc_datetime_usec
  end
end
