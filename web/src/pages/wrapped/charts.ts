import type { Html } from "effect/ui/html"
import { withTip } from "../../ui/Tooltip.ts"

/** The colours a slide can take. Each slide wears one; charts with several series take them in turn. */
export const TONES = {
  iris: "#8b7dff",
  lime: "#c5f04a",
  coral: "#ff6a5c",
  sky: "#45c2ff",
  amber: "#ffb72e",
  pink: "#ff78c4",
  mint: "#35d9b0",
  orange: "#ff8b3a",
  violet: "#b98cff"
} as const
export type Tone = keyof typeof TONES

export const SERIES: ReadonlyArray<string> = [TONES.lime, TONES.sky, TONES.pink, TONES.amber, TONES.mint, TONES.violet]
const OTHER = "rgba(255, 255, 255, 0.16)"
const EMPTY = "#232427"
const MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"]

const number = new Intl.NumberFormat("en-US")
const f = (v: number) => (Math.round(v * 100) / 100).toString()
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [hex(a), hex(b)]
  return `rgb(${x.map((v, i) => Math.round(v + (y[i]! - v) * t)).join(" ")})`
}

/** The colour of an hour: deep blue at night, warm at sunrise, bright through the day, pink at dusk. */
const SKY: ReadonlyArray<readonly [number, string]> = [
  [0, "#5a50e6"], [5, "#7a5cf0"], [7, "#ff8b3a"], [10, "#ffc23a"], [14, "#45c2ff"], [18, "#ff78c4"], [21, "#9a7dff"], [24, "#5a50e6"]
]
export const hourColor = (hour: number) => {
  const next = SKY.findIndex(([at]) => at > hour)
  const [from, a] = SKY[next - 1]!
  const [to, b] = SKY[next]!
  return mix(a, b, (hour - from) / (to - from))
}

/**
 * A year of days as a grid, a column a week, brighter the more was said. `ring` marks one day.
 */
export const Calendar = <M>(h: Html.H<M>, options: {
  readonly year: number
  readonly daily: ReadonlyArray<number>
  readonly ring?: number | undefined
  readonly tone: string
  readonly label: string
}) => {
  const first = new Date(Date.UTC(options.year, 0, 1))
  const offset = (first.getUTCDay() + 6) % 7
  // Shaded by where a day ranks among the others, so a few huge days don't flatten the rest.
  const sorted = options.daily.filter((v) => v > 0).sort((a, b) => a - b)
  const rank = new Map(sorted.map((v, i) => [v, i / Math.max(1, sorted.length - 1)]))
  const weeks = Math.ceil((options.daily.length + offset) / 7)
  const starts = Array.from({ length: 12 }, (_, m) => {
    const index = Math.round((Date.UTC(options.year, m, 1) - first.getTime()) / 86_400_000)
    return Math.floor((index + offset) / 7)
  })
  return h.figure.class("app-wr-cal").attr("aria-label", options.label).children(
    h.svg.attrs({ viewBox: `0 0 ${weeks * 10 - 2} 82`, role: "img", "aria-hidden": "true" }).children(
      options.daily.map((value, i) => {
        const column = Math.floor((i + offset) / 7)
        const level = value === 0 ? 0 : 0.14 + 0.86 * (rank.get(value) ?? 1) ** 1.7
        return h.rect.key(String(i)).class("app-wr-cal-day").attrs({
          x: String(column * 10),
          y: String(((i + offset) % 7) * 10),
          width: "8",
          height: "8",
          rx: "2",
          "data-ring": i === options.ring ? "" : undefined
        }).style({ "--c": String(column), fill: level === 0 ? EMPTY : mix(EMPTY, options.tone, level) })
      }),
      starts.map((column, m) =>
        h.svgText.key(`m${m}`).class("app-wr-cal-month").attrs({ x: String(column * 10), y: "80" }).children(MONTHS[m]!)
      )
    )
  )
}

/** The day as a clock face: a spoke for each hour, as long as it was busy, in that hour's colour. */
export const Clock = <M>(h: Html.H<M>, options: {
  readonly hours: ReadonlyArray<number>
  readonly centre: string
  readonly label: string
}) => {
  const most = Math.max(1, ...options.hours)
  const peak = options.hours.indexOf(Math.max(...options.hours))
  const at = (hour: number, r: number) => {
    const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2
    return [160 + Math.cos(angle) * r, 160 + Math.sin(angle) * r] as const
  }
  return h.figure.class("app-wr-clock").attr("aria-label", options.label).children(
    h.svg.attrs({ viewBox: "0 0 320 320", role: "img", "aria-hidden": "true" }).children(
      h.circle.class("app-wr-clock-face").attrs({ cx: "160", cy: "160", r: "44" }),
      options.hours.map((value, hour) => {
        const [x1, y1] = at(hour, 56)
        const [x2, y2] = at(hour, 56 + 4 + 76 * (value / most))
        return h.line.key(String(hour)).class("app-wr-clock-hour").attrs({
          x1: f(x1), y1: f(y1), x2: f(x2), y2: f(y2), pathLength: "1", "data-peak": hour === peak ? "" : undefined
        }).style({ stroke: hourColor(hour), "--i": String(hour) })
      }),
      ([[0, "12am"], [6, "6am"], [12, "12pm"], [18, "6pm"]] as const).map(([hour, name]) => {
        const [x, y] = at(hour, 150)
        return h.svgText.key(name).class("app-wr-clock-tick").attrs({ x: f(x), y: f(y + 4), "text-anchor": "middle" }).children(name)
      }),
      h.svgText.class("app-wr-clock-centre").attrs({ x: "160", y: "168", "text-anchor": "middle" }).children(options.centre)
    )
  )
}

/** Seven bars, Monday to Sunday. */
export const Week = <M>(h: Html.H<M>, days: ReadonlyArray<number>) => {
  const most = Math.max(1, ...days)
  const top = days.indexOf(Math.max(...days))
  return h.div.class("app-wr-week").attr("aria-hidden", "true").children(
    ["M", "T", "W", "T", "F", "S", "S"].map((name, i) =>
      h.span.key(String(i)).class("app-wr-week-day").attr("data-top", i === top ? "" : undefined).children(
        h.span.class("app-wr-week-bar").style({ height: `${Math.max(6, ((days[i] ?? 0) / most) * 100)}%` }),
        h.span(name)
      )
    )
  )
}

/** A smooth line through the points, as the body of an SVG path. */
const curve = (points: ReadonlyArray<readonly [number, number]>) =>
  points.slice(1).map(([x, y], i) => {
    const [px, py] = points[i]!
    const bend = (x - px) * 0.4
    return `C${f(px + bend)} ${f(py)} ${f(x - bend)} ${f(y)} ${f(x)} ${f(y)}`
  }).join(" ")

/**
 * The year as a river: a band for each channel, as thick as that month's messages there, with
 * everywhere else as the grey band on the outside.
 */
export const Stream = <M>(h: Html.H<M>, options: {
  readonly names: ReadonlyArray<string>
  readonly months: ReadonlyArray<ReadonlyArray<number>>
  readonly label: string
}) => {
  const [width, height] = [440, 150]
  const totals = options.months.map((m) => m.reduce((a, b) => a + b, 0))
  const scale = (height - 8) / Math.max(1, ...totals)
  const x = (i: number) => (i / (options.months.length - 1)) * width
  const layers = (options.months[0] ?? []).length
  const edges = Array.from({ length: layers + 1 }, (_, layer) =>
    options.months.map((m, i) => {
      const below = m.slice(0, layer).reduce((a, b) => a + b, 0)
      return [x(i), height / 2 + (totals[i]! * scale) / 2 - below * scale] as const
    })
  )
  return h.figure.class("app-wr-stream").attr("aria-label", options.label).children(
    h.svg.attrs({ viewBox: `0 0 ${width} ${height + 18}`, role: "img", "aria-hidden": "true" }).children(
      h.g.class("app-wr-stream-bands").children(
        Array.from({ length: layers }, (_, layer) => {
          const lower = edges[layer]!
          const upper = [...edges[layer + 1]!].reverse()
          return h.path.key(String(layer)).attrs({
            d: `M${f(lower[0]![0])} ${f(lower[0]![1])} ${curve(lower)} L${f(upper[0]![0])} ${f(upper[0]![1])} ${curve(upper)} Z`,
            fill: layer === layers - 1 ? OTHER : SERIES[layer % SERIES.length]!
          })
        })
      ),
      options.months.map((_, i) =>
        h.svgText.key(String(i)).class("app-wr-cal-month").attrs({
          x: f(x(i)), y: String(height + 14), "text-anchor": i === 0 ? "start" : i === options.months.length - 1 ? "end" : "middle"
        }).children(MONTHS[i] ?? "")
      )
    ),
    h.div.class("app-wr-legend").children(
      options.names.map((name, i) => h.span.key(name).children(h.i.style({ background: SERIES[i % SERIES.length]! }), name)),
      h.span.children(h.i.style({ background: OTHER }), "everywhere else")
    )
  )
}

interface Spot { readonly id: string; x: number; y: number; readonly size: number }

/** Nudges overlapping spots apart, keeping each as near where it started as it can. */
const spread = (spots: ReadonlyArray<Spot>, box: number, keep?: (spot: Spot, x: number, y: number) => readonly [number, number]) => {
  const home = spots.map((s) => [s.x, s.y] as const)
  for (let round = 0; round < 80; round++) {
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        const [a, b] = [spots[i]!, spots[j]!]
        const [dx, dy] = [b.x - a.x || 0.01, b.y - a.y || 0.01]
        const gap = Math.hypot(dx, dy)
        const need = ((a.size + b.size) / 2 + 3) / box
        if (gap >= need) continue
        const push = (need - gap) / 2
        a.x -= (dx / gap) * push; a.y -= (dy / gap) * push
        b.x += (dx / gap) * push; b.y += (dy / gap) * push
      }
    }
    spots.forEach((s, i) => {
      s.x += (home[i]![0] - s.x) * 0.04
      s.y += (home[i]![1] - s.y) * 0.04
      if (keep) [s.x, s.y] = keep(s, s.x, s.y)
      s.x = Math.min(0.96, Math.max(0.04, s.x))
      s.y = Math.min(0.96, Math.max(0.04, s.y))
    })
  }
  return spots
}

/** A dot of light in the dark, placed the same way every time. */
const stars = <M>(h: Html.H<M>, count: number) =>
  Array.from({ length: count }, (_, i) => {
    const [x, y] = [(Math.sin(i * 12.9898) * 43758.5453) % 1, (Math.sin(i * 78.233) * 12543.531) % 1]
    return h.circle.key(`s${i}`).class("app-wr-star").attrs({ cx: f(Math.abs(x) * 100), cy: f(Math.abs(y) * 100), r: i % 5 === 0 ? "0.45" : "0.28" })
      .style({ "--i": String(i % 7) })
  })

export interface Face {
  readonly id: string
  readonly name: string
  readonly node: unknown
}

/**
 * You in the middle and everyone else around you, nearer the more alike you write. A line runs to
 * your twin, and a dotted one to whoever is furthest.
 */
export const Constellation = <M>(h: Html.H<M>, options: {
  readonly me: unknown
  readonly around: ReadonlyArray<{ readonly id: string; readonly match: number; readonly angle: number }>
  readonly twin: string
  readonly far?: string | undefined
  readonly face: (id: string, size: 24 | 28 | 40) => Face
  readonly label: string
}) => {
  const box = 400
  const matches = options.around.map((p) => p.match)
  const [near, away] = [Math.max(...matches), Math.min(...matches)]
  const radius = (match: number) => 0.2 + 0.26 * (near === away ? 0.5 : (near - match) / (near - away))
  const sizeOf = (id: string) => (id === options.twin ? 40 : id === options.far ? 28 : 24)
  const reach = new Map(options.around.map((p) => [p.id, radius(p.match)]))
  // Everyone keeps their place in the circle around you, but evenly spaced, so nobody hides behind anyone.
  const turn = [...options.around].sort((a, b) => a.angle - b.angle)
  const step = (Math.PI * 2) / Math.max(1, turn.length)
  const start = turn.reduce((sum, p, i) => sum + (p.angle - i * step), 0) / Math.max(1, turn.length)
  const angle = new Map(turn.map((p, i) => [p.id, start + i * step]))
  const spots = spread(
    options.around.map((p) => ({
      id: p.id, size: sizeOf(p.id), x: 0.5 + Math.cos(angle.get(p.id)!) * radius(p.match), y: 0.5 - Math.sin(angle.get(p.id)!) * radius(p.match)
    })),
    box,
    (spot, x, y) => {
      const r = reach.get(spot.id)!
      const d = Math.hypot(x - 0.5, y - 0.5) || 1
      return [0.5 + ((x - 0.5) / d) * r, 0.5 + ((y - 0.5) / d) * r]
    }
  )
  const where = new Map(spots.map((s) => [s.id, s]))
  const line = (id: string | undefined, kind: string) => {
    const s = id === undefined ? undefined : where.get(id)
    return s && h.line.class("app-wr-link").attrs({ x1: "50", y1: "50", x2: f(s.x * 100), y2: f(s.y * 100), pathLength: "1", "data-kind": kind })
  }
  return h.figure.class("app-wr-sky").attr("aria-label", options.label).children(
    h.svg.attrs({ viewBox: "0 0 100 100", "aria-hidden": "true" }).children(
      stars(h, 34),
      [20, 33, 46].map((r) => h.circle.key(`r${r}`).class("app-wr-ring").attrs({ cx: "50", cy: "50", r: String(r) })),
      line(options.far, "far"),
      line(options.twin, "twin")
    ),
    spots.map((s, i) => {
      const face = options.face(s.id, sizeOf(s.id))
      return withTip(
        h.span.key(s.id).class("app-wr-spot").attrs({
          tabindex: "0", "aria-label": face.name, "data-kind": s.id === options.twin ? "twin" : s.id === options.far ? "far" : undefined
        }).style({ left: `${f(s.x * 100)}%`, top: `${f(s.y * 100)}%`, "--i": String(i) }),
        face.name
      ).children(face.node as never)
    }),
    h.span.class("app-wr-spot", "app-wr-spot-me").style({ left: "50%", top: "50%" }).children(options.me as never)
  )
}

/** Everyone on one map: close together when they write alike. A line joins the closest two. */
export const VoiceMap = <M>(h: Html.H<M>, options: {
  readonly people: ReadonlyArray<{ readonly id: string; readonly x: number; readonly y: number; readonly count: number }>
  readonly pair: { readonly a: string; readonly b: string }
  readonly face: (id: string, size: 20 | 24 | 28) => Face
  readonly label: string
}) => {
  const box = 420
  const sizeOf = (i: number): 20 | 24 | 28 => (i < 6 ? 28 : i < 16 ? 24 : 20)
  const order = new Map([...options.people].sort((a, b) => b.count - a.count).map((p, i) => [p.id, i]))
  const spots = spread(
    options.people.map((p) => ({ id: p.id, size: sizeOf(order.get(p.id)!), x: 0.5 + p.x * 0.44, y: 0.5 - p.y * 0.44 })),
    box
  )
  const where = new Map(spots.map((s) => [s.id, s]))
  const [a, b] = [where.get(options.pair.a), where.get(options.pair.b)]
  return h.figure.class("app-wr-sky", "app-wr-map").attr("aria-label", options.label).children(
    h.svg.attrs({ viewBox: "0 0 100 100", "aria-hidden": "true" }).children(
      stars(h, 34),
      a && b && h.line.class("app-wr-link").attrs({ x1: f(a.x * 100), y1: f(a.y * 100), x2: f(b.x * 100), y2: f(b.y * 100), pathLength: "1", "data-kind": "twin" })
    ),
    spots.map((s, i) => {
      const face = options.face(s.id, sizeOf(order.get(s.id)!))
      const paired = s.id === options.pair.a || s.id === options.pair.b
      return withTip(
        h.span.key(s.id).class("app-wr-spot").attrs({ tabindex: "0", "aria-label": face.name, "data-kind": paired ? "twin" : undefined })
          .style({ left: `${f(s.x * 100)}%`, top: `${f(s.y * 100)}%`, "--i": String(i % 18) }),
        face.name
      ).children(face.node as never)
    })
  )
}

/** Your people circling you: the closer the ring, the more you talked. */
export const Orbit = <M>(h: Html.H<M>, options: {
  readonly me: unknown
  readonly people: ReadonlyArray<Face>
  readonly label: string
}) =>
  h.figure.class("app-wr-orbit").attr("aria-label", options.label).children(
    options.people.map((p, i) =>
      h.div.key(p.id).class("app-wr-orbit-ring").style({
        "--r": `${f(20 + (i * 28) / Math.max(1, options.people.length - 1))}%`,
        "--t": `${70 + i * 26}s`,
        "--p": f((i * 0.382) % 1),
        "--i": String(i),
        "--tone": SERIES[i % SERIES.length]!
      }).children(
        withTip(h.span.class("app-wr-orbit-body").attrs({ tabindex: "0", "aria-label": p.name }), p.name).children(p.node as never)
      )
    ),
    h.span.class("app-wr-orbit-me").children(options.me as never)
  )

/** Two bars back to back for each person: what went out on the left, what came back on the right. */
export const Butterfly = <M>(h: Html.H<M>, options: {
  readonly rows: ReadonlyArray<{ readonly face: Face; readonly out: number; readonly back: number }>
  readonly out: string
  readonly back: string
}) => {
  const most = Math.max(1, ...options.rows.flatMap((r) => [r.out, r.back]))
  return h.div.class("app-wr-fly").children(
    h.div.class("app-wr-fly-key").attr("aria-hidden", "true").children(h.span(options.out), h.span(options.back)),
    h.ol.children(options.rows.map((r) =>
      h.li.key(r.face.id).attr("aria-label", `${r.face.name}: ${options.out} ${r.out}, ${options.back} ${r.back}`).children(
        h.span.class("app-wr-fly-n").children(number.format(r.out)),
        h.span.class("app-wr-fly-bar", "app-wr-fly-out").children(h.i.style({ width: `${(r.out / most) * 100}%` })),
        withTip(h.span.class("app-wr-fly-face").attr("tabindex", "0"), r.face.name).children(r.face.node as never),
        h.span.class("app-wr-fly-bar", "app-wr-fly-back").children(h.i.style({ width: `${(r.back / most) * 100}%` })),
        h.span.class("app-wr-fly-n").children(number.format(r.back))
      )
    ))
  )
}

/** People around a ring, joined by a thread for every pair, as thick as the replies between them. */
export const Web = <M>(h: Html.H<M>, options: {
  readonly people: ReadonlyArray<Face>
  readonly links: ReadonlyArray<{ readonly a: string; readonly b: string; readonly ab: number; readonly ba: number; readonly count: number }>
  readonly label: string
}) => {
  const count = options.people.length
  const at = (i: number, r: number) => {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2
    return [50 + Math.cos(angle) * r, 50 + Math.sin(angle) * r] as const
  }
  const index = new Map(options.people.map((p, i) => [p.id, i]))
  const most = Math.max(1, ...options.links.map((l) => l.count))
  const shown = options.links.filter((l) => index.has(l.a) && index.has(l.b)).slice(0, 30)
  return h.figure.class("app-wr-web").attr("aria-label", options.label).children(
    h.svg.attrs({ viewBox: "0 0 100 100", "aria-hidden": "true" }).children(
      [...shown].reverse().map((l, i) => {
        const [from, to] = l.ab >= l.ba ? [index.get(l.a)!, index.get(l.b)!] : [index.get(l.b)!, index.get(l.a)!]
        const [x1, y1] = at(from, 37)
        const [x2, y2] = at(to, 37)
        const weight = Math.sqrt(l.count / most)
        return h.path.key(`${l.a}-${l.b}`).class("app-wr-thread").attrs({
          d: `M${f(x1)} ${f(y1)} Q${f(50 + ((x1 + x2) / 2 - 50) * 0.22)} ${f(50 + ((y1 + y2) / 2 - 50) * 0.22)} ${f(x2)} ${f(y2)}`,
          pathLength: "1",
          "stroke-width": f(0.35 + weight * 3.2)
        }).style({ stroke: SERIES[from % SERIES.length]!, "--o": f(0.25 + weight * 0.6), "--i": String(shown.length - 1 - i) })
      })
    ),
    options.people.map((p, i) => {
      const [x, y] = at(i, 44)
      return withTip(
        h.span.key(p.id).class("app-wr-spot").attrs({ tabindex: "0", "aria-label": p.name })
          .style({ left: `${f(x)}%`, top: `${f(y)}%`, "--i": String(i), "--tone": SERIES[i % SERIES.length]! }),
        p.name
      ).children(p.node as never)
    })
  )
}

/** A ranked list with a bar behind each row's number. */
export const Bars = <M>(h: Html.H<M>, rows: ReadonlyArray<{
  readonly key: string
  readonly label: unknown
  readonly value: number
  readonly text: string
  readonly color?: string | undefined
}>) => {
  const most = Math.max(1, ...rows.map((r) => r.value))
  return h.ol.class("app-wr-bars").children(rows.map((r) =>
    h.li.key(r.key).children(
      h.span.class("app-wr-bar-label").children(r.label as never),
      h.span.class("app-wr-bar").children(
        h.span.class("app-wr-bar-fill").style({ width: `${(r.value / most) * 100}%`, ...(r.color ? { background: r.color } : {}) })
      ),
      h.span.class("app-wr-bar-value").children(r.text)
    )
  ))
}

/** One bar split into shares. */
export const Split = <M>(h: Html.H<M>, parts: ReadonlyArray<{ readonly key: string; readonly value: number; readonly color: string }>) => {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1
  return h.div.class("app-wr-split").attr("aria-hidden", "true").children(
    parts.map((p, i) => h.span.key(p.key).style({ flexGrow: f(p.value / total * 100), background: p.color, "--i": String(i) }))
  )
}

/** Five bars that bounce like a level meter. */
export const Equalizer = <M>(h: Html.H<M>) =>
  h.span.class("app-wr-eq").attr("aria-hidden", "true").children([0, 1, 2, 3, 4].map((i) => h.i.key(String(i)).style({ "--i": String(i) })))

/** Three dots that bounce like someone typing. */
export const Typing = <M>(h: Html.H<M>) =>
  h.span.class("app-wr-typing").attr("aria-hidden", "true").children([0, 1, 2].map((i) => h.i.key(String(i)).style({ "--i": String(i) })))
