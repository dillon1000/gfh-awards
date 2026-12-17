import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import "./meta.css"

type Item<M> = View.Input<M>

/** A line of facts with small drawn dots between them. Falsy items are skipped; the first gives up space. */
export const Meta = <M>(h: Html.H<M>, items: ReadonlyArray<Item<M>>, shrink = 0) => {
  const shown = items.filter((item) => item !== false && item !== null && item !== undefined && item !== "")
  return h.span.class("ui-meta").children(
    shown.flatMap((item, i) => [
      i > 0 ? h.span.class("ui-meta-dot").attr("aria-hidden", "true") : null,
      h.span.class(i === shrink ? "ui-meta-first" : "ui-meta-item").children(item)
    ])
  )
}
