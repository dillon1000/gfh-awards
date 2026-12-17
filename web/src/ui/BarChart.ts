import type { Html } from "effect/ui/html"
import "./barchart.css"
import { count, plural } from "./format.ts"

export interface Bar {
  readonly label: string
  readonly value: number
}

/**
 * One series as thin bars: one colour and no legend. Each column is a hit target the full height
 * of the plot, and the hovered bar's value is shown above it.
 */
export const BarChart = <M>(h: Html.H<M>, options: {
  readonly data: ReadonlyArray<Bar>
  readonly unit?: string
  readonly ticks?: number
  readonly label: string
}) => {
  const { data } = options
  const ticks = options.ticks ?? 5
  const max = Math.max(...data.map((d) => d.value), 1)
  const step = 10 ** Math.floor(Math.log10(max))
  const top = Math.ceil(max / step) * step
  const amount = (value: number) => (options.unit === undefined ? count(value) : plural(value, options.unit))
  const last = data.length - 1
  const marks = [...new Set(Array.from({ length: ticks }, (_, i) => Math.round((i * last) / Math.max(1, ticks - 1))))]
  return h.figure.class("ui-bar-chart").attr("aria-label", options.label).children(
    h.div.class("ui-bar-chart-plot").children(
      h.div.class("ui-bar-chart-grid").attr("aria-hidden", "true").children(
        [1, 0.5, 0].map((fraction) =>
          h.span.key(String(fraction)).class("ui-bar-chart-gridline").children(
            h.span.class("ui-bar-chart-gridlabel").children(count(Math.round(top * fraction)))
          )
        )
      ),
      h.ol.class("ui-bar-chart-bars").children(
        data.map((bar, index) =>
          h.li.key(`${index}`).class("ui-bar-chart-column").attrs({
            tabindex: "0",
            "aria-label": `${bar.label}: ${amount(bar.value)}`
          }).children(
            h.span.class("ui-bar-chart-bar").attr("data-zero", bar.value === 0 ? "" : undefined)
              .style({ height: `${(bar.value / top) * 100}%` }),
            h.span.class("ui-bar-chart-tip").attr("role", "tooltip").children(
              h.strong.class("ui-bar-chart-tip-value").children(amount(bar.value)),
              h.span.class("ui-bar-chart-tip-label").children(bar.label)
            )
          )
        )
      )
    ),
    h.div.class("ui-bar-chart-axis").attr("aria-hidden", "true").children(
      marks.map((index) => h.span.key(String(index)).children(data[index]?.label ?? ""))
    )
  )
}
