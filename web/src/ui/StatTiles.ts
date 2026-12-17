import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Icon } from "./Icon.ts"
import "./stattiles.css"

/** A row of headline numbers, each on its own card inside one panel. */
export const StatTiles = <M>(h: Html.H<M>, label: string) =>
  h.section.class("ui-stat-tiles").attr("aria-label", label)

/** One number: what it counts, the number, and a line under it saying how it compares. */
export const StatTile = <M>(h: Html.H<M>, options: {
  readonly label: string
  readonly value: string
  /** The change from before, as a fraction: 0.29 is 29% up. */
  readonly delta?: number | null
  readonly points?: boolean
  readonly note?: View.Input<M>
}) => {
  const delta = options.delta
  const shown = delta !== undefined && delta !== null && Number.isFinite(delta)
  const size = Math.abs(delta ?? 0) * 100
  return h.div.class("ui-stat-tile").children(
    h.span.class("ui-stat-label").children(options.label),
    h.span.class("ui-stat-value").children(options.value),
    (shown || options.note !== undefined) &&
      h.span.class("ui-stat-note").children(
        shown &&
          h.span.class("ui-stat-delta").children(
            Icon(h, delta >= 0 ? "arrow-up-right" : "arrow-down-right", { size: 12, weight: "bold" }),
            options.points === true ? `${size.toFixed(1)} pts` : `${Math.round(size)}%`
          ),
        options.note ?? null
      )
  )
}
