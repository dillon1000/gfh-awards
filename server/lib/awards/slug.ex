defmodule Awards.Slug do
  import Ecto.Changeset

  def ensure(cs, from) do
    case get_field(cs, :slug) do
      s when s in [nil, ""] -> put_change(cs, :slug, slugify(get_field(cs, from) || ""))
      _ -> update_change(cs, :slug, &slugify/1)
    end
  end

  def slugify(text) do
    text
    |> String.downcase()
    |> String.normalize(:nfd)
    |> String.replace(~r/[^a-z0-9\s-]/u, "")
    |> String.replace(~r/[\s-]+/, "-")
    |> String.trim("-")
    |> String.slice(0, 60)
    |> case do
      "" -> "item-#{System.unique_integer([:positive])}"
      s -> s
    end
  end
end
