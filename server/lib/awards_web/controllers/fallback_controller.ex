defmodule AwardsWeb.FallbackController do
  use AwardsWeb, :controller

  def call(conn, :not_found), do: call(conn, {:error, :not_found})

  def call(conn, {:error, %Ecto.Changeset{} = cs}) do
    details = AwardsWeb.Serial.errors(cs)

    position =
      Enum.find_value(cs.errors, fn
        {:expression, {_, opts}} -> opts[:position]
        _ -> nil
      end)

    message =
      details
      |> Enum.map(fn {field, msgs} ->
        "#{Phoenix.Naming.humanize(field)} #{Enum.join(msgs, ", ")}"
      end)
      |> Enum.join(". ")

    error(
      conn,
      422,
      "invalid",
      message,
      if(position, do: Map.put(details, :position, position), else: details)
    )
  end

  def call(conn, {:error, :not_found}), do: error(conn, 404, "not_found", "Not found.")
  def call(conn, {:error, :forbidden}), do: error(conn, 403, "forbidden", "Not allowed.")

  def call(conn, {:error, code, message})
      when code in [
             :invalid,
             :ineligible,
             :closed,
             :not_found,
             :forbidden,
             :rate_limited,
             :unavailable
           ] do
    status =
      %{
        invalid: 422,
        ineligible: 403,
        closed: 409,
        not_found: 404,
        forbidden: 403,
        rate_limited: 429,
        unavailable: 502
      }[
        code
      ]

    error(conn, status, Atom.to_string(code), message)
  end

  def call(conn, nil), do: call(conn, {:error, :not_found})

  defp error(conn, status, code, message, details \\ nil) do
    body = %{code: code, message: message}
    body = if details, do: Map.put(body, :details, details), else: body
    conn |> put_status(status) |> json(%{error: body})
  end
end
