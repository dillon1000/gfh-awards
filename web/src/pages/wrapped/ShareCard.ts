import { Schema } from "effect"
import { Html } from "effect/ui/html"

/** What goes on the picture someone saves at the end of their Wrapped. */
export const ShareData = Schema.Struct({
  name: Schema.String,
  avatar: Schema.NullOr(Schema.String),
  year: Schema.Number,
  title: Schema.NullOr(Schema.String),
  line: Schema.NullOr(Schema.String),
  tone: Schema.String,
  tiles: Schema.Array(Schema.Struct({
    label: Schema.String,
    value: Schema.String,
    color: Schema.String,
    image: Schema.NullOr(Schema.String)
  }))
})
export type ShareData = typeof ShareData.Type

const [WIDTH, HEIGHT] = [1080, 1350]
const INK = "#0b0b0c"
const DISPLAY = `"Open Runde", "Inter Display", system-ui, sans-serif`
const TEXT = `"Inter Display", "Inter", system-ui, sans-serif`

const picture = (src: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image()
    image.crossOrigin = "anonymous"
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = src
  })

/** Breaks text into lines no wider than `width` in the context's current font. */
const wrap = (ctx: CanvasRenderingContext2D, text: string, width: number) => {
  const lines: Array<string> = []
  let line = ""
  for (const word of text.split(/\s+/)) {
    const next = line === "" ? word : `${line} ${word}`
    if (line !== "" && ctx.measureText(next).width > width) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line !== "") lines.push(line)
  return lines
}

/** The largest size, no bigger than `size`, at which the text fits on one line. */
const fit = (ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, family: string, width: number) => {
  let at = size
  do {
    ctx.font = `${weight} ${at}px ${family}`
    at -= 2
  } while (ctx.measureText(text).width > width && at > 18)
}

const draw = async (card: ShareData): Promise<Blob> => {
  await Promise.all([
    document.fonts.load(`700 80px "Open Runde"`),
    document.fonts.load(`500 30px "Inter Display"`)
  ]).catch(() => undefined)
  const canvas = document.createElement("canvas")
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext("2d")!
  ctx.fillStyle = "#0e0f10"
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  const inner = WIDTH - 96 - 96
  ctx.font = `700 76px ${DISPLAY}`
  const title = card.title === null ? [] : wrap(ctx, card.title, inner).slice(0, 2)
  ctx.font = `500 32px ${TEXT}`
  const roast = card.title === null || card.line === null ? [] : wrap(ctx, card.line, inner).slice(0, 4)
  const top = card.title === null ? 340 : 250 + title.length * 84 + (roast.length > 0 ? 18 + roast.length * 44 : 0) + 44
  ctx.fillStyle = card.tone
  ctx.beginPath()
  ctx.roundRect(48, 48, WIDTH - 96, top, 56)
  ctx.fill()

  const face = card.avatar === null ? null : await picture(card.avatar)
  ctx.save()
  ctx.beginPath()
  ctx.arc(168, 168, 72, 0, Math.PI * 2)
  ctx.clip()
  ctx.fillStyle = INK
  ctx.fillRect(96, 96, 144, 144)
  if (face !== null) ctx.drawImage(face, 96, 96, 144, 144)
  ctx.restore()

  ctx.fillStyle = INK
  ctx.textBaseline = "alphabetic"
  fit(ctx, card.name, 700, 64, DISPLAY, WIDTH - 96 - 280)
  ctx.fillText(card.name, 272, 166)
  ctx.font = `500 34px ${TEXT}`
  ctx.globalAlpha = 0.72
  ctx.fillText(`GFH Wrapped ${card.year}`, 272, 216)
  ctx.globalAlpha = 1

  if (card.title === null) {
    ctx.font = `700 60px ${DISPLAY}`
    ctx.fillText("My year on the server", 96, 330)
  } else {
    ctx.font = `700 76px ${DISPLAY}`
    title.forEach((text, i) => ctx.fillText(text, 96, 350 + i * 84))
    ctx.font = `500 32px ${TEXT}`
    ctx.globalAlpha = 0.8
    roast.forEach((text, i) => ctx.fillText(text, 96, 350 + title.length * 84 - 22 + i * 44))
    ctx.globalAlpha = 1
  }

  const images = await Promise.all(card.tiles.map((t) => (t.image === null ? null : picture(t.image))))
  const [left, gap] = [96, 40]
  const column = (WIDTH - left * 2 - gap) / 2
  const rows = Math.ceil(card.tiles.length / 2)
  const from = 48 + top + 84
  const step = Math.min(168, (HEIGHT - from - 70) / rows)
  card.tiles.forEach((tile, i) => {
    const x = left + (i % 2) * (column + gap)
    const y = from + Math.floor(i / 2) * step
    ctx.fillStyle = "#a1a3a8"
    ctx.font = `500 30px ${TEXT}`
    ctx.fillText(tile.label, x, y)
    const image = images[i]
    if (image !== null && image !== undefined) ctx.drawImage(image, x, y + 16, 68, 68)
    else {
      ctx.fillStyle = tile.color
      fit(ctx, tile.value, 700, 62, DISPLAY, column)
      ctx.fillText(tile.value, x, y + 74)
    }
  })
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob === null ? reject(new Error("no image")) : resolve(blob)), "image/png"))
}

/**
 * Wraps a button. Pressing it draws the card as a picture and hands it to the phone's share sheet,
 * or downloads it where there isn't one.
 */
class WrappedShareElement extends HTMLElement {
  card: ShareData | null = null
  #busy = false

  connectedCallback() {
    this.addEventListener("click", this.#save)
  }

  disconnectedCallback() {
    this.removeEventListener("click", this.#save)
  }

  #save = async () => {
    if (this.#busy || this.card === null) return
    this.#busy = true
    this.dataset["busy"] = ""
    try {
      const blob = await draw(this.card)
      const file = new File([blob], `gfh-wrapped-${this.card.year}.png`, { type: "image/png" })
      const touch = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches
      if (touch && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] }).catch(() => undefined)
      } else {
        const link = document.createElement("a")
        link.href = URL.createObjectURL(blob)
        link.download = file.name
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
      }
      this.dataset["saved"] = ""
    } finally {
      this.#busy = false
      delete this.dataset["busy"]
    }
  }
}

if (typeof customElements !== "undefined" && customElements.get("wrapped-share") === undefined) {
  customElements.define("wrapped-share", WrappedShareElement)
}

export const WrappedShare = Html.customElement({
  tag: "wrapped-share",
  properties: { card: ShareData }
})
