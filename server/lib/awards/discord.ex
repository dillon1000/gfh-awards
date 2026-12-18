defmodule Awards.Discord do
  @moduledoc "Discord REST: bot calls for guild data, and the OAuth2 code exchange."

  @api "https://discord.com/api/v10"

  def config(key), do: Application.get_env(:awards, :discord, [])[key]

  defp bot do
    Req.new(
      [
        base_url: @api,
        headers: [authorization: "Bot #{config(:bot_token)}"],
        retry: :transient,
        max_retries: 3
      ] ++
        (config(:http_options) || [])
    )
  end

  defp bearer(token),
    do:
      Req.new(
        [base_url: @api, headers: [authorization: "Bearer #{token}"]] ++
          (config(:http_options) || [])
      )

  def guild do
    get(bot(), "/guilds/#{config(:guild_id)}", params: [with_counts: true])
  end

  def roles, do: get(bot(), "/guilds/#{config(:guild_id)}/roles")

  def member(user_id) do
    case Req.get(bot(), url: "/guilds/#{config(:guild_id)}/members/#{user_id}") do
      {:ok, %{status: 200, body: body}} -> {:ok, body}
      {:ok, %{status: 404}} -> {:error, :not_found}
      other -> error(other)
    end
  end

  @doc "Every guild member, following Discord's `after` pagination."
  def members do
    Stream.resource(
      fn -> "0" end,
      fn
        :done ->
          {:halt, :done}

        after_id ->
          case get(bot(), "/guilds/#{config(:guild_id)}/members",
                 params: [limit: 1000, after: after_id]
               ) do
            {:ok, []} -> {:halt, :done}
            {:ok, page} when length(page) < 1000 -> {page, :done}
            {:ok, page} -> {page, List.last(page)["user"]["id"]}
            {:error, reason} -> raise "Discord members fetch failed: #{inspect(reason)}"
          end
      end,
      fn _ -> :ok end
    )
  end

  def authorize_url(redirect_uri, state) do
    query =
      URI.encode_query(%{
        client_id: config(:client_id),
        redirect_uri: redirect_uri,
        response_type: "code",
        scope: "identify",
        state: state,
        prompt: "none"
      })

    "https://discord.com/oauth2/authorize?" <> query
  end

  def exchange_code(code, redirect_uri) do
    req = Req.new([base_url: @api] ++ (config(:http_options) || []))

    case Req.post(req,
           url: "/oauth2/token",
           auth: {:basic, "#{config(:client_id)}:#{config(:client_secret)}"},
           form: [grant_type: "authorization_code", code: code, redirect_uri: redirect_uri]
         ) do
      {:ok, %{status: 200, body: %{"access_token" => token}}} -> {:ok, token}
      other -> error(other)
    end
  end

  def current_user(token), do: get(bearer(token), "/users/@me")

  def channels, do: get(bot(), "/guilds/#{config(:guild_id)}/channels")

  def channel(id), do: get(bot(), "/channels/#{id}")

  def emojis, do: get(bot(), "/guilds/#{config(:guild_id)}/emojis")

  def message(channel_id, id), do: get(bot(), "/channels/#{channel_id}/messages/#{id}")

  @doc """
  Searches the guild's messages. `params` is a keyword list; repeat a key for an array parameter.
  Returns `{:indexing, retry_after}` while Discord is still indexing the guild.
  """
  def search_messages(params) do
    case Req.get(bot(),
           url: "/guilds/#{config(:guild_id)}/messages/search",
           params: params,
           retry: false
         ) do
      {:ok, %{status: 200, body: body}} ->
        {:ok, body}

      {:ok, %{status: 202, body: body}} ->
        {:indexing, (is_map(body) && body["retry_after"]) || 2}

      {:ok, %{status: 429, body: body}} ->
        {:rate_limited, (is_map(body) && body["retry_after"]) || 2}

      other ->
        error(other)
    end
  end

  defp get(req, url, opts \\ []) do
    case Req.get(req, [url: url] ++ opts) do
      {:ok, %{status: 200, body: body}} -> {:ok, body}
      other -> error(other)
    end
  end

  defp error({:ok, %{status: status, body: body}}), do: {:error, {:http, status, body}}
  defp error({:error, reason}), do: {:error, reason}
end
