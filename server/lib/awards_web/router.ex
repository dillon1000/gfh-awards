defmodule AwardsWeb.Router do
  use AwardsWeb, :router

  pipeline :api do
    plug :accepts, ["json"]
    plug :fetch_session
    plug AwardsWeb.Plugs.Session
    plug :protect_from_forgery
  end

  pipeline :beacon do
    plug :fetch_session
    plug AwardsWeb.Plugs.Session
  end

  pipeline :browser do
    plug :fetch_session
    plug AwardsWeb.Plugs.Session
  end

  pipeline :member do
    plug AwardsWeb.Plugs.Require, :user
  end

  pipeline :guild_member do
    plug AwardsWeb.Plugs.Require, :guild_member
  end

  pipeline :voted do
    plug AwardsWeb.Plugs.Require, :voted
  end

  pipeline :admin do
    plug AwardsWeb.Plugs.Require, :admin
  end

  scope "/auth", AwardsWeb do
    pipe_through :browser
    get "/discord", AuthController, :login
    get "/discord/callback", AuthController, :callback
  end

  scope "/auth", AwardsWeb do
    pipe_through :api
    post "/logout", AuthController, :logout
  end

  scope "/api", AwardsWeb do
    pipe_through :beacon
    post "/events", EventController, :create
  end

  scope "/api", AwardsWeb do
    pipe_through :api

    get "/health", HealthController, :show
    get "/me", MeController, :show
  end

  scope "/api", AwardsWeb do
    pipe_through [:api, :member]

    post "/awards/:id/nominations", AwardController, :nominate
    delete "/awards/:id/nominations/:nominee_id", AwardController, :unnominate
    put "/awards/:id/ballot", AwardController, :vote
    delete "/awards/:id/ballot", AwardController, :retract
  end

  scope "/api", AwardsWeb do
    pipe_through [:api, :guild_member]

    get "/seasons", SeasonController, :index
    get "/seasons/:slug", SeasonController, :show
    get "/seasons/:slug/results", SeasonController, :results
    get "/awards/:id", AwardController, :show
    get "/awards/:id/results", AwardController, :results
    get "/members", MemberController, :index
    get "/messages/search", MessageController, :search
    get "/messages/channels", MessageController, :channels
    post "/messages/rerank", MessageController, :rerank
    post "/messages/enrich", MessageController, :enrich
    get "/unlock", UnlockController, :show
    get "/awards/:id/suggestions", AwardController, :suggestions
    get "/members/:id", MemberController, :show
    get "/roles", MemberController, :roles
    get "/insights", InsightsController, :show
  end

  scope "/api", AwardsWeb do
    pipe_through [:api, :voted]

    get "/wrapped", WrappedController, :show
    get "/wrapped/title", WrappedController, :title
    get "/who-said-it", WhoSaidItController, :round
    post "/who-said-it/guess", WhoSaidItController, :guess
  end

  scope "/api/admin", AwardsWeb.Admin do
    pipe_through [:api, :admin]

    post "/seasons", SeasonController, :create
    patch "/seasons/:id", SeasonController, :update
    delete "/seasons/:id", SeasonController, :delete
    post "/seasons/:id/awards", AwardController, :create
    post "/seasons/:id/awards/order", AwardController, :reorder
    post "/seasons/:id/suggestions", AwardController, :suggest_season
    patch "/awards/:id", AwardController, :update
    delete "/awards/:id", AwardController, :delete
    post "/awards/:id/nominees", AwardController, :add_nominee
    delete "/awards/:id/nominees/:nominee_id", AwardController, :remove_nominee
    delete "/entries/:id", AwardController, :hide_entry
    post "/entries/:id/restore", AwardController, :restore_entry
    get "/awards/:id/hidden_entries", AwardController, :hidden_entries
    put "/entries/:id/members", AwardController, :set_entry_members
    get "/rules", RuleController, :index
    get "/rules/reference", RuleController, :reference
    post "/rules/test", RuleController, :test
    post "/rules", RuleController, :create
    patch "/rules/:id", RuleController, :update
    delete "/rules/:id", RuleController, :delete
    get "/sync", DataController, :sync_runs
    post "/sync", DataController, :sync
    get "/datasets", DataController, :datasets
    get "/export/:file", DataController, :export
    get "/users", DataController, :users
  end

  scope "/api", AwardsWeb do
    match :*, "/*path", FallbackController, :not_found
  end

  scope "/", AwardsWeb do
    get "/*path", SpaController, :index
  end
end
