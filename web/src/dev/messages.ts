/* Fake Discord messages for the dev-only mock API: a few channels and a seeded message history. */
import { iso, members, pick, rand } from "./data.ts"

export interface MockChannel { id: string; name: string; type: string; category: string | null; nsfw: boolean }
export const channels: Array<MockChannel> = [
  { id: "900000000000000001", name: "general", type: "text", category: "Hangout", nsfw: false },
  { id: "900000000000000002", name: "memes", type: "text", category: "Hangout", nsfw: false },
  { id: "900000000000000003", name: "gaming", type: "text", category: "Hangout", nsfw: false },
  { id: "900000000000000004", name: "pets", type: "text", category: "Hangout", nsfw: false },
  { id: "900000000000000005", name: "announcements", type: "announcement", category: "Info", nsfw: false },
  { id: "900000000000000006", name: "vc-chat", type: "voice", category: "Voice", nsfw: false },
  { id: "900000000000000007", name: "after-dark", type: "text", category: "Hangout", nsfw: true }
]

const humans = members.filter((m) => !m.is_bot)
const bot = members.find((m) => m.is_bot)!
const author = (m: (typeof members)[number]) => ({
  id: m.id, username: m.username, display_name: m.display_name, avatar_url: m.avatar_url, bot: m.is_bot, webhook: false, member: true
})

const lines = [
  "I am once again asking who left the oven on in the minecraft server",
  "**breaking news**: the cheese has been located",
  "ok but hear me out: pineapple on *everything*",
  "trust me bro, this is the last raid tonight",
  "who unplugged the server. be honest",
  "the wren shrine is now load bearing do NOT touch it",
  "petition to rename #general to #yapping",
  "skill issue tbh",
  "I just watched Gumbo sing for 6 hours straight and honestly? peak",
  "my cat just sat on the keyboard and won the game for me",
  "new pfp who dis",
  "mods are asleep, post frogs",
  "this is the funniest thing that has ever happened in this server",
  "||spoiler: it was the bot the whole time||",
  "can we get an F in chat for oskar's toaster",
  "PSA: the tax form is due friday, mags already finished in 4 minutes",
  "> we ball\nwe do in fact ball",
  "good morning to everyone except the person who pinged @everyone at 3am",
  "I made a spreadsheet of every running bit, it has 41 tabs",
  "voice chat choir night was a mistake and I'd do it again"
]
const links = [
  { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "Rick Astley - Never Gonna Give You Up", provider: "YouTube", type: "video" },
  { url: "https://tenor.com/view/cat-typing-gif", title: null, provider: "Tenor", type: "gifv" },
  { url: "https://x.com/someone/status/1", title: "a very normal post", provider: "X", type: "article" }
]

export interface MockMessage {
  id: string; channel_id: string; channel_name: string; parent_id: null; parent_name: null; url: string
  author: ReturnType<typeof author>; content: string; timestamp: string; edited_timestamp: string | null; pinned: boolean
  attachments: Array<{ id: string; filename: string; url: string; content_type: string; width: number | null; height: number | null; size: number; spoiler: boolean }>
  embeds: Array<{ type: string; url: string; title: string | null; provider: string; description: string | null; image: string | null; thumbnail: string | null; color: number | null }>
  stickers: Array<{ id: string; name: string; format: number }>
  poll: { question: string; answers: Array<string> } | null
  forwarded: Array<never>
  reply: { id: string; author: string; content: string } | null
  mentions: Record<string, string>; roles: Record<string, never>; channels: Record<string, string>
  deleted: boolean; mention_everyone: boolean
}

export const messages: Array<MockMessage> = []
const readable = channels.filter((c) => c.type !== "voice" || true)
for (let i = 0; i < 140; i++) {
  const ch = pick(readable)
  const who = i % 23 === 7 ? bot : pick(humans)
  const id = String(1300000000000000000n + BigInt(i) * 1000003n)
  let content = pick(lines)
  const mentions: Record<string, string> = {}
  if (rand() < 0.2) {
    const m = pick(humans)
    mentions[m.id] = m.display_name
    content = `<@${m.id}> ${content}`
  }
  const image = rand() < 0.18
  const link = !image && rand() < 0.15 ? pick(links) : null
  const reply = i > 3 && rand() < 0.2 ? messages[Math.floor(rand() * messages.length)]! : null
  messages.push({
    id,
    channel_id: ch.id,
    channel_name: ch.name,
    parent_id: null,
    parent_name: null,
    url: `https://discord.com/channels/1/${ch.id}/${id}`,
    author: author(who),
    content: link === null ? content : `${content}\n${link.url}`,
    timestamp: iso(-i * 2.3 - rand()),
    edited_timestamp: rand() < 0.1 ? iso(-i * 2.3) : null,
    pinned: rand() < 0.08,
    attachments: image
      ? [{ id: `${id}1`, filename: rand() < 0.5 ? "IMG_4021.png" : "cheese.jpg", url: `https://picsum.photos/seed/${i}/640/420`, content_type: "image/png", width: 640, height: 420, size: 180000, spoiler: false }]
      : [],
    embeds: link === null ? [] : [{
      type: link.type, url: link.url, title: link.title, provider: link.provider, description: null,
      image: null, thumbnail: `https://picsum.photos/seed/e${i}/320/180`, color: link.provider === "YouTube" ? 0xff0000 : null
    }],
    stickers: rand() < 0.04 ? [{ id: "1", name: "frog wave", format: 3 }] : [],
    poll: i === 12 ? { question: "Best pizza topping?", answers: ["Pineapple", "Pepperoni", "Cheese, obviously"] } : null,
    forwarded: [],
    reply: reply === null ? null : { id: reply.id, author: reply.author.display_name, content: reply.content.slice(0, 80) },
    mentions,
    roles: {},
    channels: {},
    deleted: false,
    mention_everyone: content.includes("@everyone")
  })
}

export const ARCHIVE_LABELS = ["racist", "antisemitic", "homophobic", "transphobic", "sexist", "ableist", "shameful", "harassment", "violent", "cancellable"]
const labelled = new Map<string, Record<string, number>>()
messages.forEach((m, i) => {
  if (m.author.bot || i % 4 !== 1) return
  const a = ARCHIVE_LABELS[(i * 7) % ARCHIVE_LABELS.length]!
  const scores: Record<string, number> = { [a]: 0.5 + ((i * 13) % 50) / 100 }
  if (i % 3 === 0) scores["cancellable"] = 0.62
  labelled.set(m.id, scores)
})
const archived = (m: MockMessage) => {
  const scores = labelled.get(m.id) ?? {}
  return { ...m, labels: Object.keys(scores), label_scores: scores, context: `#${m.channel_name}\n>> ${m.author.display_name}: ${m.content}`, attachments: [], embeds: [] }
}

/** The mock's archive search: loose word matching ranked by overlap, with label filters. */
const searchArchive = (q: URLSearchParams, content: string, offset: number) => {
  const words = content.split(/\s+/).filter((w) => w.length > 1)
  const want = list(q, "labels").filter((l) => !l.startsWith("-"))
  const not = list(q, "labels").filter((l) => l.startsWith("-")).map((l) => l.slice(1))
  const authors = list(q, "author_id")
  const found = messages
    .filter((m) => !m.author.bot)
    .filter((m) => authors.length === 0 || authors.includes(m.author.id))
    .map((m) => {
      const labels = Object.keys(labelled.get(m.id) ?? {})
      const text = m.content.toLowerCase()
      const hits = words.filter((w) => text.includes(w)).length
      return { m, labels, score: words.length === 0 ? Math.max(0, ...Object.values(labelled.get(m.id) ?? {})) : hits + (text.length % 7) / 10 }
    })
    .filter((x) => (words.length === 0 || x.score >= 1) && (want.length === 0 || want.some((l) => x.labels.includes(l))) && !not.some((l) => x.labels.includes(l)))
    .sort((a, b) => b.score - a.score)
  return { messages: found.slice(offset, offset + 50).map((x) => archived(x.m)), total: found.length, offset, page_size: 50, indexing: false, retry_after: null, rerank: true, source: "archive" }
}

/** Six suggestions per award, never repeated across awards. */
export const suggestMessages = (awardId: number) =>
  messages.filter((m) => !m.author.bot).filter((_, i) => i % 9 === awardId % 9).slice(0, 6).map(archived)

const has = (m: MockMessage, what: string) => {
  switch (what) {
    case "image": return m.attachments.some((a) => a.content_type.startsWith("image/"))
    case "file": return m.attachments.length > 0
    case "link": return /https?:\/\//.test(m.content)
    case "embed": return m.embeds.length > 0
    case "video": return m.embeds.some((e) => e.type === "video")
    case "sticker": return m.stickers.length > 0
    case "poll": return m.poll !== null
    default: return false
  }
}

const list = (q: URLSearchParams, key: string) => q.getAll(key).flatMap((v) => v.split(",")).map((v) => v.trim()).filter((v) => v !== "")

/** Filters the fake history the way Discord's search would, for the filters that make sense here. */
export const searchMessages = (q: URLSearchParams) => {
  const content = (q.get("content") ?? "").toLowerCase().replace(TRIGGERS, "").trim()
  const authors = list(q, "author_id")
  const mentioned = list(q, "mentions")
  const inChannels = list(q, "channel_id")
  const hasList = list(q, "has")
  const authorTypes = list(q, "author_type")
  const exts = list(q, "attachment_extension").map((e) => e.replace(/^\./, "").toLowerCase())
  const hosts = list(q, "link_hostname").map((h) => h.toLowerCase())
  const providers = list(q, "embed_provider").map((p) => p.toLowerCase())
  const pinned = q.get("pinned")
  const nsfw = q.get("include_nsfw") === "true"
  const after = q.get("after")
  const before = q.get("before")
  const offset = Number(q.get("offset") ?? 0)
  if (list(q, "labels").length > 0 || (q.get("sort_by") === "relevance" && content !== "")) return searchArchive(q, content, offset)
  const found = messages.filter((m) => {
    const ch = channels.find((c) => c.id === m.channel_id)!
    if (ch.nsfw && !nsfw) return false
    if (content !== "" && !content.split(/\s+/).every((w) => m.content.toLowerCase().includes(w))) return false
    if (authors.length > 0 && !authors.includes(m.author.id)) return false
    if (mentioned.length > 0 && !mentioned.some((id) => id in m.mentions)) return false
    if (inChannels.length > 0 && !inChannels.includes(m.channel_id)) return false
    for (const h of hasList) if (h.startsWith("-") ? has(m, h.slice(1)) : !has(m, h)) return false
    for (const t of authorTypes) {
      const kind = m.author.bot ? "bot" : "user"
      if (t.startsWith("-") ? kind === t.slice(1) : kind !== t) return false
    }
    if (exts.length > 0 && !m.attachments.some((a) => exts.some((e) => a.filename.toLowerCase().endsWith(`.${e}`)))) return false
    if (hosts.length > 0 && !hosts.some((h) => m.content.includes(h))) return false
    if (providers.length > 0 && !m.embeds.some((e) => providers.includes(e.provider.toLowerCase()))) return false
    if (pinned === "true" && !m.pinned) return false
    if (pinned === "false" && m.pinned) return false
    if (after !== null && after !== "" && m.timestamp < after) return false
    if (before !== null && before !== "" && m.timestamp.slice(0, 10) > before) return false
    return true
  })
  if (q.get("sort_order") === "asc") found.reverse()
  return { messages: found.slice(offset, offset + 25), total: found.length, offset, page_size: 25, indexing: false, retry_after: null, rerank: true }
}

/** Words that make the mock search or rerank fail, to see each state of the search illustration. */
export const TRIGGERS = /\b(ratelimit|breakit|slowdown|nosort)\b/g

/** A stand-in for the reranker: more shared words and letter pairs with the query rank higher. */
export const rerankMessages = (query: string, list: ReadonlyArray<{ id: string; content?: string }>) => {
  const words = query.toLowerCase().replace(TRIGGERS, "").split(/\W+/).filter((w) => w.length > 1)
  const pairs = (t: string) => new Set(Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2)))
  const want = pairs(words.join(" "))
  return list
    .map((m) => {
      const text = (m.content ?? "").toLowerCase()
      const have = pairs(text)
      const shared = [...want].filter((p) => have.has(p)).length / Math.max(1, want.size)
      const hits = words.filter((w) => text.includes(w)).length / Math.max(1, words.length)
      return { id: m.id, score: Math.round((0.6 * hits + 0.4 * shared) * 1000) / 1000 }
    })
    .sort((a, b) => b.score - a.score)
}
