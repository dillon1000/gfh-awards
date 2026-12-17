import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import "./barlist.css"
import { count, plural } from "./format.ts"

export interface BarListRow<M> {
  readonly key: string
  readonly label: View.Input<M>
  readonly value: number
  /** Shown instead of the counted value, such as "41%". */
  readonly display?: string
  /** A quieter aside before the value, dropped when the list is narrow. */
  readonly detail?: string
  readonly href?: string
  readonly highlight?: boolean
  readonly muted?: boolean
}

/** Milliseconds between one row starting to change and the next. */
const STAGGER = 40

/** Ranked rows, each with a bar behind it scaled to the largest. Pass the rows already in order. */
export const BarList = <M>(h: Html.H<M>, options: {
  readonly rows: ReadonlyArray<BarListRow<M>>
  readonly unit?: string
  readonly empty?: string
  readonly max?: number
}) => {
  if (options.rows.length === 0) {
    return h.p.class("ui-bar-empty").children(options.empty ?? "Nothing recorded yet.")
  }
  const most = Math.max(1, options.max ?? 0, ...options.rows.map((row) => row.value))
  return h.ul.class("ui-bar-list").children(
    options.rows.map((row, place) => {
      const inner = [
        h.span.class("ui-bar-fill").attr("aria-hidden", "true").style({
          width: `${Math.max(1.5, (row.value / most) * 100)}%`
        }),
        h.span.class("ui-bar-text").children(h.span.class("ui-bar-label").children(row.label)),
        row.detail !== undefined && h.span.class("ui-bar-detail").children(row.detail),
        h.span.class("ui-bar-value").attr("aria-label", options.unit === undefined ? undefined : plural(row.value, options.unit))
          .children(row.display ?? count(row.value))
      ]
      const style = { "--delay": `${Math.min(place, 12) * STAGGER}ms` }
      const flags = {
        "data-highlight": row.highlight === true ? "" : undefined,
        "data-muted": row.muted === true ? "" : undefined
      }
      return h.li.key(row.key).children(
        row.href === undefined
          ? h.div.class("ui-bar-row").attrs(flags).style(style).children(inner)
          : h.a.class("ui-bar-row").attrs({ ...flags, href: row.href }).style(style).children(inner)
      )
    })
  )
}
