import Config

# config/runtime.exs is executed for all environments, including
# during releases. It is executed after compilation and before the
# system starts, so it is typically used to load production configuration
# and secrets from environment variables or elsewhere. Do not define
# any compile-time configuration in here, as it won't be applied.
# The block below contains prod specific runtime configuration.

# ## Using releases
#
# If you use `mix release`, you need to explicitly enable the server
# by passing the PHX_SERVER=true when you start it:
#
#     PHX_SERVER=true bin/awards start
#
# Alternatively, you can use `mix phx.gen.release` to generate a `bin/server`
# script that automatically sets the env var above.
if System.get_env("PHX_SERVER") do
  config :awards, AwardsWeb.Endpoint, server: true
end

config :awards, AwardsWeb.Endpoint,
  http: [port: String.to_integer(System.get_env("PORT", "4000"))]

discord = Application.get_env(:awards, :discord, [])

config :awards,
       :discord,
       Keyword.merge(discord,
         bot_token: System.get_env("DISCORD_BOT_TOKEN") || System.get_env("DISCORD_TOKEN"),
         client_id: System.get_env("DISCORD_CLIENT_ID", "1486179023351713882"),
         client_secret: System.get_env("DISCORD_CLIENT_SECRET"),
         guild_id: System.get_env("DISCORD_GUILD_ID", "1195421459502334032"),
         admin_ids:
           System.get_env("ADMIN_DISCORD_IDS", "") |> String.split(~r/[\s,]+/, trim: true)
       )

embeddings = Application.get_env(:awards, :embeddings, [])

config :awards,
       :embeddings,
       Keyword.merge(embeddings, api_key: System.get_env("OPENROUTER_API_KEY"))

expand = Application.get_env(:awards, :expand, [])
config :awards, :expand, Keyword.merge(expand, model: System.get_env("EXPAND_MODEL"))

rerank = Application.get_env(:awards, :rerank, [])

config :awards,
       :rerank,
       Keyword.merge(rerank,
         api_key: System.get_env("OPENROUTER_API_KEY"),
         model: System.get_env("RERANK_MODEL")
       )

config :awards,
       :public_url,
       System.get_env("PUBLIC_URL") ||
         (System.get_env("RAILWAY_PUBLIC_DOMAIN") &&
            "https://" <> System.get_env("RAILWAY_PUBLIC_DOMAIN"))

if config_env() == :prod do
  database_url =
    System.get_env("DATABASE_URL") ||
      raise """
      environment variable DATABASE_URL is missing.
      For example: ecto://USER:PASS@HOST/DATABASE
      """

  maybe_ipv6 = if System.get_env("ECTO_IPV6") in ~w(true 1), do: [:inet6], else: []

  config :awards, Awards.Repo,
    # ssl: true,
    url: database_url,
    pool_size: String.to_integer(System.get_env("POOL_SIZE") || "10"),
    # For machines with several cores, consider starting multiple pools of `pool_size`
    # pool_count: 4,
    socket_options: maybe_ipv6

  # The secret key base is used to sign/encrypt cookies and other secrets.
  # A default value is used in config/dev.exs and config/test.exs but you
  # want to use a different value for prod and you most likely don't want
  # to check this value into version control, so we use an environment
  # variable instead.
  secret_key_base =
    System.get_env("SECRET_KEY_BASE") ||
      :crypto.hash(:sha512, "gfh-awards-secret-key-base:" <> database_url) |> Base.encode64()

  host =
    (System.get_env("PHX_HOST") || System.get_env("RAILWAY_PUBLIC_DOMAIN") ||
       (System.get_env("PUBLIC_URL") && URI.parse(System.get_env("PUBLIC_URL")).host) ||
       "localhost")
    |> String.trim()
    |> String.replace(~r{^[a-z]+://}i, "")
    |> String.trim_trailing("/")

  config :awards, :dns_cluster_query, System.get_env("DNS_CLUSTER_QUERY")

  config :awards, AwardsWeb.Endpoint,
    url: [host: host, port: 443, scheme: "https"],
    http: [
      # Enable IPv6 and bind on all interfaces.
      # Set it to  {0, 0, 0, 0, 0, 0, 0, 1} for local network only access.
      # See the documentation on https://bandit.hexdocs.pm/Bandit.html#t:options/0
      # for details about using IPv6 vs IPv4 and loopback vs public addresses.
      ip: {0, 0, 0, 0, 0, 0, 0, 0}
    ],
    secret_key_base: secret_key_base

  # ## SSL Support
  #
  # To get SSL working, you will need to add the `https` key
  # to your endpoint configuration:
  #
  #     config :awards, AwardsWeb.Endpoint,
  #       https: [
  #         ...,
  #         port: 443,
  #         cipher_suite: :strong,
  #         keyfile: System.get_env("SOME_APP_SSL_KEY_PATH"),
  #         certfile: System.get_env("SOME_APP_SSL_CERT_PATH")
  #       ]
  #
  # The `cipher_suite` is set to `:strong` to support only the
  # latest and more secure SSL ciphers. This means old browsers
  # and clients may not be supported. You can set it to
  # `:compatible` for wider support.
  #
  # `:keyfile` and `:certfile` expect an absolute path to the key
  # and cert in disk or a relative path inside priv, for example
  # "priv/ssl/server.key". For all supported SSL configuration
  # options, see https://plug.hexdocs.pm/Plug.SSL.html#configure/1
  #
  # We also recommend setting `force_ssl` in your config/prod.exs,
  # ensuring no data is ever sent via http, always redirecting to https:
  #
  #     config :awards, AwardsWeb.Endpoint,
  #       force_ssl: [hsts: true]
  #
  # Check `Plug.SSL` for all available options in `force_ssl`.
end
