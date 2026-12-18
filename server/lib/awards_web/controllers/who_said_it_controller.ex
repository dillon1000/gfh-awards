defmodule AwardsWeb.WhoSaidItController do
  use AwardsWeb, :controller

  alias Awards.{Members, Messages, WhoSaidIt}
  alias AwardsWeb.Serial

  @max_seen 200

  @doc "A new round from the channels I can read, skipping the comma-separated `seen` ids."
  def round(conn, params) do
    user_id = conn.assigns.user.id

    seen =
      (params["seen"] || "")
      |> String.split(",", trim: true)
      |> Enum.take(@max_seen)

    case WhoSaidIt.round(user_id, perms(user_id), seen) do
      nil ->
        json(conn, %{round: nil})

      round ->
        roles = Members.roles_by_id()
        people = Members.by_ids(round.options)

        options =
          Enum.map(round.options, fn id ->
            Serial.member(people[id], roles) ||
              %{id: id, display_name: "Someone", avatar_url: nil}
          end)

        json(conn, %{round: %{round | options: options}})
    end
  end

  @doc "Whether `pick` said the round's message."
  def guess(conn, %{"token" => token, "pick" => pick})
      when is_binary(token) and is_binary(pick) do
    case WhoSaidIt.guess(conn.assigns.user.id, token, pick) do
      {:ok, result} ->
        json(conn, result)

      {:error, _} ->
        conn
        |> put_status(422)
        |> json(%{error: %{code: "invalid", message: "That round expired. Try the next one."}})
    end
  end

  def guess(conn, _params) do
    conn
    |> put_status(422)
    |> json(%{error: %{code: "invalid", message: "Pick someone first."}})
  end

  defp perms(user_id) do
    all = Messages.channels()

    user_id
    |> Messages.readable_ids(all)
    |> MapSet.reject(&(all[&1]["nsfw"] == true))
    |> MapSet.to_list()
  end
end
