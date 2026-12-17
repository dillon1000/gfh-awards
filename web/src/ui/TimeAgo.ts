import type { Html } from "effect/ui/html"
import { preciseAge, relative } from "./format.ts"
import { Icon } from "./Icon.ts"
import "./timeago.css"

const formats = {
  UTC: {
    date: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }),
    time: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit", second: "2-digit" })
  },
  local: {
    date: new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }),
    time: new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" })
  }
}
const zoneFormat = new Intl.DateTimeFormat("en-US", { timeZoneName: "short" })
const zoneName = (date: Date) => zoneFormat.formatToParts(date).find((p) => p.type === "timeZoneName")?.value ?? "Local"

/** A relative time that shows the exact moment in UTC and the viewer's zone on hover. */
export const TimeAgo = <M>(h: Html.H<M>, date: string, options: {
  readonly icon?: boolean
  readonly side?: "top" | "bottom"
  /** Mid-sentence, so "voting closes in 7 days" rather than "In 7 days". */
  readonly inline?: boolean
} = {}) => {
  const d = new Date(date)
  const text = relative(d)
  const local = zoneName(d)
  const rows = local === "UTC"
    ? [{ zone: "UTC", format: formats.UTC }]
    : [{ zone: "UTC", format: formats.UTC }, { zone: local, format: formats.local }]
  return h.time.class("ui-timeago").attrs({
    datetime: d.toISOString(),
    tabindex: "0",
    "data-side": options.side ?? "top"
  }).children(
    options.icon === true && h.span.class("ui-timeago-icon").children(Icon(h, "clock", { size: 13, weight: "bold" })),
    options.inline === true ? text.replace(/^./, (c) => c.toLowerCase()) : text,
    h.span.class("ui-timeago-card").attr("role", "tooltip").children(
      h.span.class("ui-timeago-age").children(preciseAge(d)),
      rows.map((row) =>
        h.span.key(row.zone).class("ui-timeago-row").children(
          h.span.class("ui-timeago-zone").children(row.zone),
          h.span(row.format.date.format(d)),
          h.span.class("ui-timeago-time").children(row.format.time.format(d))
        )
      )
    )
  )
}
