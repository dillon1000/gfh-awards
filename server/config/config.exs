# This file is responsible for configuring your application
# and its dependencies with the aid of the Config module.
#
# This configuration file is loaded before any dependency and
# is restricted to this project.

# General application configuration
import Config

config :awards,
  ecto_repos: [Awards.Repo],
  generators: [timestamp_type: :utc_datetime]

# Configure the endpoint
config :awards, AwardsWeb.Endpoint,
  url: [host: "localhost"],
  adapter: Bandit.PhoenixAdapter,
  render_errors: [
    formats: [json: AwardsWeb.ErrorJSON],
    layout: false
  ],
  pubsub_server: Awards.PubSub,
  live_view: [signing_salt: "staOtEB9"]

config :awards, Oban,
  engine: Oban.Engines.Basic,
  repo: Awards.Repo,
  queues: [default: 10, sync: 1],
  plugins: [
    {Oban.Plugins.Pruner, max_age: 7 * 24 * 60 * 60},
    {Oban.Plugins.Cron,
     crontab: [
       {"*/10 * * * *", Awards.Members.SyncWorker},
       {"* * * * *", Awards.Seasons.PhaseWorker}
     ]}
  ]

config :awards, :discord, http_options: []

# Configure Elixir's Logger
config :logger, :default_formatter,
  format: "$time $metadata[$level] $message\n",
  metadata: [:request_id]

# Use Jason for JSON parsing in Phoenix
config :phoenix, :json_library, Jason

# Import environment specific config. This must remain at the bottom
# of this file so it overrides the configuration defined above.
import_config "#{config_env()}.exs"
