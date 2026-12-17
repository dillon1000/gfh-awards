/** Black or white text, whichever reads better on a tier's colour. */
export const readableOn = (hex: string): string => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (m === null) return "#0e0f10"
  const n = parseInt(m[1]!, 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return luminance > 0.36 ? "#141416" : "#ffffff"
}
