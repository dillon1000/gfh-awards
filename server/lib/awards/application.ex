defmodule Awards.Application do
  # See https://elixir.hexdocs.pm/Application.html
  # for more information on OTP Applications
  @moduledoc false

  use Application

  @impl true
  def start(_type, _args) do
    AwardsWeb.Plugs.ServerHeaders.attach()
    Awards.Embeddings.init()
    Awards.Wrapped.init()
    Awards.WhoSaidIt.init()
    Awards.Unlock.init()

    children = [
      AwardsWeb.Telemetry,
      Awards.Repo,
      {DNSCluster, query: Application.get_env(:awards, :dns_cluster_query) || :ignore},
      {Phoenix.PubSub, name: Awards.PubSub},
      {Oban, Application.fetch_env!(:awards, Oban)},
      # Start a worker by calling: Awards.Worker.start_link(arg)
      # {Awards.Worker, arg},
      # Start to serve requests, typically the last entry
      AwardsWeb.Endpoint
    ]

    # See https://elixir.hexdocs.pm/Supervisor.html
    # for other strategies and supported options
    opts = [strategy: :one_for_one, name: Awards.Supervisor]
    Supervisor.start_link(children, opts)
  end

  # Tell Phoenix to update the endpoint configuration
  # whenever the application is updated.
  @impl true
  def config_change(changed, _new, removed) do
    AwardsWeb.Endpoint.config_change(changed, removed)
    :ok
  end
end
