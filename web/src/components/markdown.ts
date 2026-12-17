import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"

const inline = <M>(h: Html.H<M>, text: string): Array<View.Content<M> | string> => {
  const out: Array<View.Content<M> | string> = []
  const re = /(\*\*([^*]+)\*\*|\*([^*]+)\*|_([^_]+)_|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\))/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[2] !== undefined) out.push(h.strong(m[2]))
    else if (m[3] !== undefined) out.push(h.em(m[3]))
    else if (m[4] !== undefined) out.push(h.em(m[4]))
    else if (m[5] !== undefined) out.push(h.code(m[5]))
    else if (m[6] !== undefined && m[7] !== undefined) {
      const external = m[7].startsWith("http")
      out.push(h.a.attrs({ href: m[7], target: external ? "_blank" : undefined, rel: external ? "noreferrer" : undefined }).children(m[6]))
    }
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** A small, safe Markdown subset: paragraphs, lists, headings, bold, italics, code and links. */
export const Markdown = <M>(h: Html.H<M>, source: string | null | undefined) => {
  const blocks = (source ?? "").trim().split(/\n{2,}/).filter((b) => b.trim() !== "")
  return h.div.class("app-prose").children(
    blocks.map((block, i) => {
      const lines = block.split("\n")
      if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
        return h.ul.key(String(i)).children(lines.map((l, j) => h.li.key(String(j)).children(inline(h, l.replace(/^\s*[-*]\s+/, "")))))
      }
      if (lines.every((l) => /^\s*\d+\.\s+/.test(l))) {
        return h.ol.key(String(i)).children(lines.map((l, j) => h.li.key(String(j)).children(inline(h, l.replace(/^\s*\d+\.\s+/, "")))))
      }
      const heading = /^(#{1,3})\s+(.*)$/.exec(block)
      if (heading !== null) return h.h3.key(String(i)).children(inline(h, heading[2] ?? ""))
      return h.p.key(String(i)).children(inline(h, lines.join(" ")))
    })
  )
}

/** The first paragraph as plain text, for cards. */
export const summary = (source: string | null | undefined, max = 160) => {
  const first = (source ?? "").trim().split(/\n{2,}/)[0] ?? ""
  const plain = first.replace(/[*_`#>]/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\s+/g, " ").trim()
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain
}
