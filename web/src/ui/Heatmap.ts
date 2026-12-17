import type { Html } from "effect/ui/html"
import { count, plural } from "./format.ts"
import "./heatmap.css"

/** From nearly the panel's own colour up to a tint lighter than the accent, for the busiest cells. */
const RAMP = [
  [28, 26, 58],
  [74, 63, 184],
  [122, 107, 255],
  [190, 182, 255]
] as const

const shade = (fraction: number) => {
  const at = Math.min(0.9999, Math.max(0, fraction)) * (RAMP.length - 1)
  const from = RAMP[Math.floor(at)]!
  const to = RAMP[Math.floor(at) + 1]!
  const mix = at - Math.floor(at)
  return `rgb(${from.map((channel, i) => Math.round(channel + (to[i]! - channel) * mix)).join(" ")})`
}

/** A grid of cells, each coloured by how much happened in it: actions by day and hour. */
export const Heatmap = <M>(h: Html.H<M>, options: {
  readonly rows: ReadonlyArray<string>
  readonly columns: ReadonlyArray<string>
  readonly values: ReadonlyArray<ReadonlyArray<number>>
  readonly unit?: string
  readonly every?: number
  readonly label: string
}) => {
  const every = options.every ?? 6
  const most = Math.max(1, ...options.values.flat())
  const amount = (value: number) => (options.unit === undefined ? count(value) : plural(value, options.unit))
  const template = `repeat(${options.columns.length}, minmax(0, 1fr))`
  return h.figure.class("ui-heatmap").attr("aria-label", options.label).children(
    h.div.class("ui-heatmap-rows").attr("aria-hidden", "true").children(
      options.rows.map((name) => h.span.key(name).class("ui-heatmap-name").children(name))
    ),
    h.div.class("ui-heatmap-plot").children(
      h.div.class("ui-heatmap-grid").attr("role", "grid").style({ gridTemplateColumns: template }).children(
        options.rows.flatMap((rowName, row) =>
          options.columns.map((columnName, column) => {
            const value = options.values[row]?.[column] ?? 0
            return h.span.key(`${row}-${column}`).class("ui-heatmap-cell").attrs({
              role: "gridcell",
              tabindex: value > 0 ? "0" : undefined,
              "aria-label": `${rowName}, ${columnName}: ${amount(value)}`
            }).style({ backgroundColor: value > 0 ? shade(value / most) : "transparent" }).children(
              value > 0 &&
                h.span.class("ui-heatmap-tip").attr("aria-hidden", "true").children(
                  h.span.class("ui-heatmap-when").children(`${rowName}, ${columnName}`),
                  amount(value)
                )
            )
          })
        )
      ),
      h.div.class("ui-heatmap-columns").attr("aria-hidden", "true").style({ gridTemplateColumns: template }).children(
        options.columns.map((name, i) => h.span.key(name).class("ui-heatmap-column").children(i % every === 0 ? name : ""))
      )
    )
  )
}
