const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" })
const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000]
]

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Short relative time in sentence case: "Just now", "Yesterday", "3 hours ago". */
export const relative = (date: string | Date, now = Date.now()): string => {
  const diff = new Date(date).getTime() - now
  for (const [unit, ms] of units) {
    if (Math.abs(diff) >= ms || unit === "minute") {
      const value = Math.round(diff / ms)
      return capitalize(value === 0 ? "just now" : rtf.format(value, unit))
    }
  }
  return ""
}

/** Precise age with up to three units: "8 months, 21 days, 14 hours ago". */
export const preciseAge = (date: string | Date, now = Date.now()): string => {
  const then = new Date(date)
  const future = then.getTime() > now
  let a = future ? new Date(now) : then
  const b = future ? then : new Date(now)
  const parts: Array<string> = []
  let months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth())
  if (new Date(a).setMonth(a.getMonth() + months) > b.getTime()) months--
  const years = Math.floor(months / 12)
  months %= 12
  a = new Date(a)
  a.setMonth(a.getMonth() + years * 12 + months)
  let rest = b.getTime() - a.getTime()
  const days = Math.floor(rest / 86_400_000)
  rest -= days * 86_400_000
  const hours = Math.floor(rest / 3_600_000)
  rest -= hours * 3_600_000
  const minutes = Math.floor(rest / 60_000)
  const add = (n: number, unit: string) => {
    if (n > 0) parts.push(`${n} ${unit}${n === 1 ? "" : "s"}`)
  }
  add(years, "year")
  add(months, "month")
  add(days, "day")
  add(hours, "hour")
  add(minutes, "minute")
  const text = parts.slice(0, 3).join(", ") || "less than a minute"
  return future ? `In ${text}` : capitalize(`${text} ago`)
}

export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("")

const avatarColors = ["cyan", "magenta", "yellow", "blue", "green", "red"] as const
export type AvatarColor = (typeof avatarColors)[number]

/** A stable colour for someone, worked out from their id. */
export const avatarColor = (id: string): AvatarColor => {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return avatarColors[h % avatarColors.length]!
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })
const plain = new Intl.NumberFormat("en")

/** 48211 → "48.2K". */
export const count = (value: number) => (value < 10_000 ? plain.format(value) : compact.format(value))

export const plural = (value: number, one: string, many = `${one}s`) =>
  `${plain.format(value)} ${value === 1 ? one : many}`

export const percent = (fraction: number, digits = 0) =>
  `${(fraction * 100).toFixed(digits)}%`
