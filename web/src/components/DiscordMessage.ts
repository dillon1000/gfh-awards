import type { DiscordMessage, MessageAttachment, MessageEmbed } from "#domain/Api"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Avatar } from "../ui/Avatar.ts"
import { Icon, type IconName } from "../ui/Icon.ts"
import "./discord-message.css"

type Ctx = Pick<DiscordMessage, "mentions" | "roles" | "channels">
type Out<M> = Array<View.Content<M> | string | null>

const TOKEN = new RegExp(
  [
    /```(?:[a-z0-9+-]*\n)?([\s\S]*?)```/.source,
    /`([^`\n]+)`/.source,
    /\|\|([\s\S]+?)\|\|/.source,
    /\*\*([\s\S]+?)\*\*/.source,
    /__([\s\S]+?)__/.source,
    /~~([\s\S]+?)~~/.source,
    /\*([^*\n]+)\*/.source,
    /(?<![\w])_([^_\n]+)_(?![\w])/.source,
    /<@!?(\d+)>/.source,
    /<@&(\d+)>/.source,
    /<#(\d+)>/.source,
    /<(a?):(\w+):(\d+)>/.source,
    /<t:(-?\d+)(?::([tTdDfFR]))?>/.source,
    /\[([^\]\n]+)\]\(<?(https?:\/\/[^\s)>]+)>?\)/.source,
    /<?(https?:\/\/[^\s<>]+[^\s<>.,;:!?)\]'"])>?/.source,
    /(@everyone|@here)/.source
  ].join("|"),
  "g"
)

const stamp = (unix: number, style: string | undefined): string => {
  const d = new Date(unix * 1000)
  switch (style) {
    case "t":
      return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    case "T":
      return d.toLocaleTimeString()
    case "d":
      return d.toLocaleDateString()
    case "D":
      return d.toLocaleDateString(undefined, { dateStyle: "long" })
    case "F":
      return d.toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })
    case "R": {
      const s = Math.round((unix * 1000 - Date.now()) / 1000)
      const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })
      const abs = Math.abs(s)
      return abs < 3600 ? rtf.format(Math.round(s / 60), "minute")
        : abs < 86_400 ? rtf.format(Math.round(s / 3600), "hour")
        : abs < 2_592_000 ? rtf.format(Math.round(s / 86_400), "day")
        : abs < 31_536_000 ? rtf.format(Math.round(s / 2_592_000), "month")
        : rtf.format(Math.round(s / 31_536_000), "year")
    }
    default:
      return d.toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" })
  }
}

/** Discord's inline Markdown and mention tokens, as elements. */
const inline = <M>(h: Html.H<M>, text: string, ctx: Ctx): Out<M> => {
  const out: Out<M> = []
  let last = 0
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index ?? 0
    if (at > last) out.push(text.slice(last, at))
    last = at + m[0].length
    const [, block, code, spoiler, bold, underline, strike, italic, italic2, user, role, channel, animated, emojiName, emojiId, ts, tsStyle, maskText, maskUrl, url, everyone] = m
    if (block !== undefined) out.push(h.pre.class("app-dm-pre").children(h.code(block.replace(/\n$/, ""))))
    else if (code !== undefined) out.push(h.code.class("app-dm-code").children(code))
    else if (spoiler !== undefined) out.push(h.span.class("app-dm-spoiler").attrs({ tabindex: "0", title: "Spoiler" }).children(inline(h, spoiler, ctx)))
    else if (bold !== undefined) out.push(h.strong(inline(h, bold, ctx)))
    else if (underline !== undefined) out.push(h.u(inline(h, underline, ctx)))
    else if (strike !== undefined) out.push(h.s(inline(h, strike, ctx)))
    else if (italic !== undefined) out.push(h.em(inline(h, italic, ctx)))
    else if (italic2 !== undefined) out.push(h.em(inline(h, italic2, ctx)))
    else if (user !== undefined) out.push(h.span.class("app-dm-mention").children(`@${ctx.mentions[user] ?? "unknown"}`))
    else if (role !== undefined) {
      const r = ctx.roles[role]
      out.push(
        h.span.class("app-dm-mention").style(r?.color ? { color: r.color, backgroundColor: `color-mix(in srgb, ${r.color} 16%, transparent)` } : {})
          .children(`@${r?.name ?? "deleted-role"}`)
      )
    } else if (channel !== undefined) out.push(h.span.class("app-dm-mention").children(`#${ctx.channels[channel] ?? "unknown"}`))
    else if (emojiId !== undefined) {
      out.push(h.img.class("app-dm-emoji").attrs({
        src: `https://cdn.discordapp.com/emojis/${emojiId}.${animated === "a" ? "gif" : "webp"}?size=48`,
        alt: `:${emojiName}:`,
        title: `:${emojiName}:`,
        loading: "lazy"
      }))
    } else if (ts !== undefined) {
      out.push(h.time.class("app-dm-time-token").attr("datetime", new Date(Number(ts) * 1000).toISOString()).children(stamp(Number(ts), tsStyle)))
    } else if (maskText !== undefined && maskUrl !== undefined) {
      out.push(h.a.attrs({ href: maskUrl, target: "_blank", rel: "noreferrer" }).children(maskText))
    } else if (url !== undefined) {
      out.push(h.a.attrs({ href: url, target: "_blank", rel: "noreferrer" }).children(url))
    } else if (everyone !== undefined) out.push(h.span.class("app-dm-mention").children(everyone))
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** A message body: quotes, headings, lists, small text and code blocks, line by line. */
export const MessageContent = <M>(h: Html.H<M>, content: string, ctx: Ctx) => {
  const parts = content.split(/(```[\s\S]*?```)/g)
  const nodes: Out<M> = []
  parts.forEach((part, i) => {
    if (part.startsWith("```")) {
      nodes.push(...inline(h, part, ctx))
      return
    }
    part.split("\n").forEach((line, j) => {
      const key = `${i}-${j}`
      const heading = /^(#{1,3})\s+(.*)$/.exec(line)
      const sub = /^-#\s+(.*)$/.exec(line)
      const quote = /^>>?>?\s?(.*)$/.exec(line)
      const item = /^\s*[-*]\s+(.*)$/.exec(line)
      if (heading !== null) nodes.push(h.div.key(key).class("app-dm-h").attr("data-level", String(heading[1]?.length ?? 1)).children(inline(h, heading[2] ?? "", ctx)))
      else if (sub !== null) nodes.push(h.div.key(key).class("app-dm-sub").children(inline(h, sub[1] ?? "", ctx)))
      else if (quote !== null) nodes.push(h.div.key(key).class("app-dm-quote").children(inline(h, quote[1] ?? "", ctx)))
      else if (item !== null) nodes.push(h.div.key(key).class("app-dm-li").children(inline(h, item[1] ?? "", ctx)))
      else if (line.trim() === "") nodes.push(h.div.key(key).class("app-dm-gap"))
      else nodes.push(h.div.key(key).children(inline(h, line, ctx)))
    })
  })
  return h.div.class("app-dm-content").children(nodes)
}

/** The message's text on one line, with mentions named and markup dropped. */
export const messagePlain = (m: Pick<DiscordMessage, "content" | "mentions" | "roles" | "channels">): string =>
  m.content
    .replace(/<@!?(\d+)>/g, (_, id: string) => `@${m.mentions[id] ?? "unknown"}`)
    .replace(/<@&(\d+)>/g, (_, id: string) => `@${m.roles[id]?.name ?? "role"}`)
    .replace(/<#(\d+)>/g, (_, id: string) => `#${m.channels[id] ?? "channel"}`)
    .replace(/<a?:(\w+):\d+>/g, ":$1:")
    .replace(/<t:(-?\d+)(?::[tTdDfFR])?>/g, (_, t: string) => stamp(Number(t), "f"))
    .replace(/\|\|[\s\S]+?\|\|/g, "▒▒▒")
    .replace(/```(?:[a-z0-9+-]*\n)?/g, "")
    .replace(/[*_~`]{1,3}/g, "")
    .replace(/^(#{1,3}|-#|>{1,3})\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim()

const isImage = (a: MessageAttachment) => (a.content_type ?? "").startsWith("image/") || /\.(png|jpe?g|gif|webp|avif)$/i.test(a.filename)
const isVideo = (a: MessageAttachment) => (a.content_type ?? "").startsWith("video/") || /\.(mp4|webm|mov)$/i.test(a.filename)
const isAudio = (a: MessageAttachment) => (a.content_type ?? "").startsWith("audio/") || /\.(mp3|ogg|wav|m4a|flac)$/i.test(a.filename)

const sized = (url: string, width: number) => {
  if (!/^https:\/\/(media|cdn)\.discordapp\.(net|com)\//.test(url)) return url
  const u = new URL(url)
  u.searchParams.set("width", String(width))
  u.searchParams.set("format", "webp")
  return u.toString()
}

const bytes = (n: number | null | undefined) =>
  n === null || n === undefined ? "" : n < 1024 ? `${n} B` : n < 1_048_576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1_048_576).toFixed(1)} MB`

/** What's attached, as a short label with an icon, for compact rows. */
export const messageExtras = (m: DiscordMessage): ReadonlyArray<{ icon: IconName; label: string }> => {
  const out: Array<{ icon: IconName; label: string }> = []
  const images = m.attachments.filter(isImage).length + m.embeds.filter((e) => e.type === "image" || e.type === "gifv").length
  const videos = m.attachments.filter(isVideo).length
  const files = m.attachments.length - m.attachments.filter(isImage).length - videos
  if (images > 0) out.push({ icon: "image", label: images === 1 ? "Image" : `${images} images` })
  if (videos > 0) out.push({ icon: "film-strip", label: videos === 1 ? "Video" : `${videos} videos` })
  if (files > 0) out.push({ icon: "paperclip", label: files === 1 ? "File" : `${files} files` })
  if (m.stickers.length > 0) out.push({ icon: "sticker", label: m.stickers[0]?.name ?? "Sticker" })
  if (m.poll !== null && m.poll !== undefined) out.push({ icon: "chart-bar", label: "Poll" })
  if (m.forwarded.length > 0) out.push({ icon: "share-fat", label: "Forwarded" })
  const links = m.embeds.filter((e) => e.type !== "image" && e.type !== "gifv").length
  if (links > 0) out.push({ icon: "link", label: links === 1 ? "Embed" : `${links} embeds` })
  return out
}

const Attachments = <M>(h: Html.H<M>, list: ReadonlyArray<MessageAttachment>) => {
  if (list.length === 0) return null
  const media = list.filter((a) => isImage(a) || isVideo(a))
  const other = list.filter((a) => !isImage(a) && !isVideo(a))
  return h.div.class("app-dm-attachments").children(
    media.length > 0 &&
      h.div.class("app-dm-media").attr("data-count", String(Math.min(media.length, 4))).children(
        media.slice(0, 4).map((a) =>
          h.div.key(a.id).class("app-dm-media-item").attr("data-spoiler", a.spoiler === true ? "" : undefined).attr("tabindex", a.spoiler === true ? "0" : undefined).children(
            isVideo(a)
              ? h.video.attrs({ src: a.proxy_url ?? a.url, controls: "", preload: "metadata", playsinline: "" })
              : h.a.attrs({ href: a.url, target: "_blank", rel: "noreferrer" }).children(
                h.img.attrs({
                  src: sized(a.proxy_url ?? a.url, 640),
                  alt: a.description ?? a.filename,
                  loading: "lazy",
                  width: a.width === null || a.width === undefined ? undefined : String(a.width),
                  height: a.height === null || a.height === undefined ? undefined : String(a.height)
                })
              ),
            a.spoiler === true && h.span.class("app-dm-spoiler-tag").children("Spoiler")
          )
        ),
        media.length > 4 && h.span.class("app-dm-more").children(`+${media.length - 4}`)
      ),
    other.map((a) =>
      isAudio(a)
        ? h.div.key(a.id).class("app-dm-file").children(
          Icon(h, "speaker-high", { size: 18 }),
          h.span.class("app-dm-file-name").children(a.filename),
          h.audio.attrs({ src: a.url, controls: "", preload: "none" })
        )
        : h.a.key(a.id).class("app-dm-file").attrs({ href: a.url, target: "_blank", rel: "noreferrer" }).children(
          Icon(h, "file", { size: 18 }),
          h.span.class("app-dm-file-name").children(a.filename),
          h.span.class("app-dm-file-size").children(bytes(a.size))
        )
    )
  )
}

const Embed = <M>(h: Html.H<M>, e: MessageEmbed, key: string) => {
  if (e.type === "gifv" && e.video) {
    return h.div.key(key).class("app-dm-media", "app-dm-gif").children(
      h.video.attrs({ src: e.video, autoplay: "", loop: "", muted: "", playsinline: "", poster: e.thumbnail ?? undefined })
    )
  }
  if (e.type === "image" && (e.thumbnail || e.image)) {
    return h.a.key(key).class("app-dm-media").attrs({ href: e.url ?? e.thumbnail ?? "#", target: "_blank", rel: "noreferrer" }).children(
      h.img.attrs({ src: sized(e.thumbnail ?? e.image ?? "", 640), alt: e.title ?? "", loading: "lazy" })
    )
  }
  const color = e.color === null || e.color === undefined ? undefined : `#${e.color.toString(16).padStart(6, "0")}`
  const pic = e.image ?? e.thumbnail
  return h.div.key(key).class("app-dm-embed").style(color === undefined ? {} : { borderInlineStartColor: color }).children(
    h.div.class("app-dm-embed-text").children(
      e.provider && h.span.class("app-dm-embed-provider").children(e.provider),
      e.author && h.span.class("app-dm-embed-author").children(e.author),
      e.title && (e.url
        ? h.a.class("app-dm-embed-title").attrs({ href: e.url, target: "_blank", rel: "noreferrer" }).children(e.title)
        : h.span.class("app-dm-embed-title").children(e.title)),
      e.description && h.p.class("app-dm-embed-desc").children(e.description)
    ),
    pic && h.a.class("app-dm-embed-pic").attrs({ href: e.url ?? pic, target: "_blank", rel: "noreferrer", "data-video": e.type === "video" ? "" : undefined }).children(
      h.img.attrs({ src: sized(pic, 400), alt: "", loading: "lazy" }),
      e.type === "video" && h.span.class("app-dm-embed-play").children(Icon(h, "play", { size: 16, weight: "fill" }))
    )
  )
}

const when = (iso: string) => {
  const d = new Date(iso)
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

export const channelLabel = (m: Pick<DiscordMessage, "channel_name" | "parent_name">) =>
  m.parent_name ? `#${m.parent_name} › ${m.channel_name ?? "thread"}` : `#${m.channel_name ?? "unknown"}`

/**
 * A Discord message: author, channel and time, then its text, attachments, embeds, stickers, poll and
 * any forwarded message. `compact` keeps it to two lines for ballots and lists.
 */
/** The archive's labels on a message, strongest first. */
export const LabelTags = <M>(h: Html.H<M>, m: DiscordMessage) => {
  const scores = m.label_scores ?? {}
  const labels = [...(m.labels ?? [])].sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0))
  return labels.length > 0 &&
    h.div.class("app-dm-labels").children(
      labels.map((l) =>
        h.span.key(l).class("app-dm-label").attr("title", scores[l] === undefined ? undefined : `${Math.round(scores[l] * 100)}% sure`)
          .children(l.charAt(0).toUpperCase() + l.slice(1))
      )
    )
}

export const MessageCard = <M, A extends View.Children<M> = []>(h: Html.H<M>, m: DiscordMessage, options: {
  readonly compact?: boolean
  readonly action?: A
  readonly marked?: string | undefined
} = {}) => {
  const author = m.author
  const name = author.display_name ?? author.username ?? "Unknown"
  const head = h.div.class("app-dm-head").children(
    Avatar(h, { id: author.id, name, image: author.avatar_url }, options.compact === true ? 24 : 28),
    h.div.class("app-dm-meta").children(
      h.span.class("app-dm-name-row").children(
        h.span.class("app-dm-name").children(name),
        author.bot === true && h.span.class("app-dm-tag").children(author.webhook === true ? "Webhook" : "Bot"),
        h.span.class("app-dm-where").children(channelLabel(m)),
        h.time.class("app-dm-when").attr("datetime", m.timestamp).children(when(m.timestamp)),
        m.pinned === true && h.span.class("app-dm-flag").attr("title", "Pinned").children(Icon(h, "push-pin", { size: 12, weight: "fill" })),
        m.edited_timestamp && h.span.class("app-dm-edited").children("(edited)")
      )
    ),
    h.div.class("app-dm-actions").children(
      options.marked !== undefined && h.span.class("app-count").children(options.marked),
      options.action ?? null,
      h.a.class("app-dm-jump").attrs({ href: m.url, target: "_blank", rel: "noreferrer", "aria-label": "Open in Discord", title: "Open in Discord" })
        .children(Icon(h, "arrow-up-right", { size: 14 }))
    )
  )

  if (options.compact === true) {
    const text = messagePlain(m)
    const extras = messageExtras(m)
    return h.div.class("app-dm", "app-dm-compact").children(
      head,
      h.p.class("app-dm-line").children(
        text !== "" ? text : extras.length === 0 ? h.span.class("app-dm-muted").children("No text") : null,
        extras.map((x) => h.span.key(x.label).class("app-dm-extra").children(Icon(h, x.icon, { size: 13 }), x.label))
      )
    )
  }

  return h.article.class("app-dm").children(
    m.reply && h.div.class("app-dm-reply").children(
      Icon(h, "arrow-bend-up-left", { size: 13 }),
      h.strong(m.reply.author ?? "Someone"),
      h.span(m.reply.content ?? "")
    ),
    head,
    h.div.class("app-dm-body").children(
      m.content !== "" && MessageContent(h, m.content, m),
      m.forwarded.map((f, i) =>
        h.div.key(String(i)).class("app-dm-forward").children(
          h.span.class("app-dm-forward-label").children(Icon(h, "share-fat", { size: 13 }), "Forwarded"),
          f.content !== "" && MessageContent(h, f.content, m),
          Attachments(h, f.attachments),
          f.embeds.map((e, j) => Embed(h, e, `f${i}-${j}`))
        )
      ),
      Attachments(h, m.attachments),
      m.embeds.map((e, i) => Embed(h, e, String(i))),
      m.stickers.length > 0 &&
        h.div.class("app-dm-stickers").children(
          m.stickers.map((s) =>
            s.format === 3
              ? h.span.key(s.id).class("app-dm-extra").children(Icon(h, "sticker", { size: 13 }), s.name)
              : h.img.key(s.id).class("app-dm-sticker").attrs({
                src: `https://media.discordapp.net/stickers/${s.id}.${s.format === 4 ? "gif" : "png"}?size=160`,
                alt: s.name,
                title: s.name,
                loading: "lazy"
              })
          )
        ),
      m.poll && h.div.class("app-dm-poll").children(
        h.span.class("app-dm-poll-q").children(Icon(h, "chart-bar", { size: 14 }), m.poll.question ?? "Poll"),
        h.ul.children(m.poll.answers.map((a, i) => h.li.key(String(i)).children(a)))
      ),
      m.deleted === true && h.p.class("app-dm-muted").children("Deleted on Discord. This is a saved copy.")
    )
  )
}
