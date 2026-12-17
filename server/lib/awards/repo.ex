defmodule Awards.Repo do
  use Ecto.Repo,
    otp_app: :awards,
    adapter: Ecto.Adapters.Postgres
end
