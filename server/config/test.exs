import Config

# Configure your database
#
# The MIX_TEST_PARTITION environment variable can be used
# to provide built-in test partitioning in CI environment.
# Run `mix help test` for more information.
config :awards, Awards.Repo,
  username: "postgres",
  password: "postgres",
  hostname: System.get_env("DB_HOST", "localhost"),
  database: "awards_test#{System.get_env("MIX_TEST_PARTITION")}",
  pool: Ecto.Adapters.SQL.Sandbox,
  pool_size: System.schedulers_online() * 2

# We don't run a server during test. If one is required,
# you can enable the server option below.
config :awards, AwardsWeb.Endpoint,
  http: [ip: {127, 0, 0, 1}, port: 4002],
  secret_key_base: "RA5ArHvgUquYV1DUp12R9ItvxmrKE9OEvXVi9HjMezhtNbSBfHMsCdRbn7QeqqHl",
  server: false

# Print only warnings and errors during test
config :logger, level: :warning

# Initialize plugs at runtime for faster test compilation
config :phoenix, :plug_init_mode, :runtime

# Sort query params output of verified routes for robust url comparisons
config :phoenix,
  sort_verified_routes_query_params: true

config :awards, Oban, testing: :manual

config :awards, :discord, http_options: [plug: {Req.Test, Awards.Discord}]
config :awards, :rerank, http_options: [plug: {Req.Test, Awards.Rerank}]
config :awards, :embeddings, http_options: [plug: {Req.Test, Awards.Embeddings}]
config :awards, :expand, http_options: [plug: {Req.Test, Awards.Expand}]
