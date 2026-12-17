import type { Html } from "effect/ui/html"
import "./badge.css"

export type Tone = "neutral" | "accent" | "green" | "yellow" | "red"

/** A small toned label. Returns the `<span>` builder for its children. */
export const Badge = <M>(h: Html.H<M>, options: { readonly tone?: Tone; readonly mono?: boolean } = {}) =>
  h.span.class("ui-badge").attrs({
    "data-tone": options.tone ?? "neutral",
    "data-mono": options.mono === true ? "" : undefined
  })

/** A dot and a label: the quiet way to show a state in a table. */
export const Status = <M>(h: Html.H<M>, tone: Tone, label: string) =>
  h.span.class("ui-status").children(
    h.span.class("ui-status-dot").attrs({ "data-tone": tone, "aria-hidden": "true" }),
    label
  )
