/** Hue in degrees, saturation and value from 0 to 1. The picker's own coordinates. */
export interface Hsv {
  readonly h: number
  readonly s: number
  readonly v: number
}

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i

/** A six-digit lowercase hex from what someone typed, or null when it isn't a colour. */
export const parseHex = (input: string): string | null => {
  const match = HEX.exec(input.trim())
  if (match === null) return null
  const digits = match[1]!.toLowerCase()
  return `#${digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits}`
}

export const hexToRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

export const rgbToHex = (rgb: ReadonlyArray<number>) =>
  `#${rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`

export const hexToHsv = (hex: string): Hsv => {
  const [r, g, b] = hexToRgb(hex).map((c) => c / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const delta = max - Math.min(r, g, b)
  const h = delta === 0 ? 0 : max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  return { h: (h * 60 + 360) % 360, s: max === 0 ? 0 : delta / max, v: max }
}

export const hsvToHex = ({ h, s, v }: Hsv) => {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))
  }
  return rgbToHex([channel(5), channel(3), channel(1)])
}

const screenLuminance = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map((c) => (c / 255) ** 2.4) as [number, number, number]
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b
  return y < 0.022 ? y + (0.022 - y) ** 1.414 : y
}

/** How readable text is on a fill, as APCA lightness contrast. */
export const textContrast = (text: string, fill: string) => {
  const t = screenLuminance(text)
  const f = screenLuminance(fill)
  const raw = f > t ? (f ** 0.56 - t ** 0.57) * 1.14 : (f ** 0.65 - t ** 0.62) * 1.14
  return Math.abs(raw) < 0.1 ? 0 : (Math.abs(raw) - 0.027) * 100
}

/** White or black, whichever reads better on the fill. */
export const readableOn = (fill: string) =>
  textContrast("#ffffff", fill) >= textContrast("#000000", fill) ? "#ffffff" : "#000000"
