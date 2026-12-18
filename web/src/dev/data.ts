/* Fake data for the dev-only mock API. Everything is seeded, so screenshots are stable. */

export interface Role { id: string; name: string; color: string | null }
export interface Member {
  id: string; username: string; display_name: string; avatar_url: string | null; roles: Array<Role>
  joined_at: string | null; is_bot: boolean; in_guild: boolean
}
export interface Entry { id: number; text: string; created_by: Member | null; created_at: string | null; hidden?: boolean; member_ids?: Array<string>; message_id?: string; message?: unknown }
export interface Tier { key: string; label: string; points: number; color: string }
export interface Rule {
  id: number; scope: "season" | "award"; season_id: number; award_id: number | null; kind: "voter" | "nominee" | "weight"
  name: string; expression: string; message: string | null; enabled: boolean; position: number
}
export interface Season {
  id: number; slug: string; title: string; description: string; status: string
  nominations_open_at: string | null; nominations_close_at: string | null; voting_open_at: string | null; voting_close_at: string | null
  results_visibility: string; banner_emoji: string
}
export interface Award {
  id: number; season_id: number; slug: string; title: string; description: string; emoji: string; position: number
  method: string; ranked_mode: "irv" | "borda"; max_choices: number; score_max: number; tiers: Array<Tier>; text_max_length: number
  nominee_type: "member" | "entry" | "mixed" | "message"; nominee_source: string; min_nominations: number; nominations_per_voter: number
  allow_self_vote: boolean; allow_self_nomination: boolean
  fixed: Array<string>
}
export interface Choice { nominee_id: string | null; rank: number | null; score: number | null; tier: string | null; text: string | null }
export interface Ballot { award_id: number; voter: string; choices: Array<Choice>; weight: number; updated_at: string }
export interface Nomination { award_id: number; by: string; nominee_id: string; text: string; at: string }

let seed = 20261216
export const rand = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 4294967296
}
export const pick = <A>(xs: ReadonlyArray<A>): A => xs[Math.floor(rand() * xs.length)]!
const shuffle = <A>(xs: ReadonlyArray<A>): Array<A> => {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!] }
  return a
}

const NOW = Date.now()
const day = 86_400_000
export const iso = (offsetDays: number) => new Date(NOW + offsetDays * day).toISOString()

export const roles: Array<Role & { position: number }> = [
  { id: "1", name: "Mod", color: "#e67e22", position: 5 },
  { id: "2", name: "Veteran", color: "#9b59b6", position: 4 },
  { id: "3", name: "Booster", color: "#f47fff", position: 3 },
  { id: "4", name: "Regular", color: "#3498db", position: 2 },
  { id: "5", name: "Newbie", color: null, position: 1 }
]
const role = (name: string): Role => {
  const r = roles.find((x) => x.name === name)!
  return { id: r.id, name: r.name, color: r.color }
}

const names = [
  ["dillon", "Dillon"], ["mags", "Mags"], ["tofu", "tofu"], ["kestrel", "Kestrel"], ["bramble", "Bramble"], ["juniper", "Juni"],
  ["oskar", "Oskar"], ["pixelpete", "Pixel Pete"], ["nova", "Nova"], ["wren", "Wren"], ["gumbo", "Gumbo"], ["sable", "Sable"],
  ["quill", "Quill"], ["marlowe", "Marlowe"], ["fennel", "Fennel"], ["ziggy", "Ziggy"], ["harlow", "Harlow"], ["moth", "moth"],
  ["basil", "Basil"], ["echo", "Echo"], ["rook", "Rook"], ["lumen", "Lumen"], ["tansy", "Tansy"], ["vex", "Vex"],
  ["cobalt", "Cobalt"], ["piper", "Piper"], ["slate", "Slate"], ["indigo", "Indigo"], ["fable", "Fable"], ["orbit", "Orbit"],
  ["cricket", "Cricket"], ["dune", "Dune"], ["ember", "Ember"], ["flint", "Flint"], ["gale", "Gale"], ["haze", "Haze"],
  ["iris", "Iris"], ["jett", "Jett"], ["koda", "Koda"], ["lark", "Lark"], ["mango", "Mango"], ["nimbus", "Nimbus"],
  ["olive", "Olive"], ["pesto", "Pesto"], ["quinn", "Quinn"], ["rusty", "Rusty"], ["sprout", "Sprout"], ["thistle", "Thistle"],
  ["umber", "Umber"], ["velvet", "Velvet"], ["waffles", "Waffles"], ["xeno", "Xeno"], ["yarrow", "Yarrow"], ["zest", "Zest"],
  ["gfhbot", "GFH Bot"]
] as const

export const members: Array<Member & { boosting_days: number; logins: number; last_login_at: string | null; is_admin: boolean }> =
  names.map(([username, display], i) => {
    const age = Math.floor(10 + rand() * 900)
    const rs: Array<Role> = []
    if (i < 3) rs.push(role("Mod"))
    if (age > 500) rs.push(role("Veteran"))
    if (rand() < 0.2) rs.push(role("Booster"))
    rs.push(age < 30 ? role("Newbie") : role("Regular"))
    const id = String(180000000000000000 + i * 7919 * 1000003)
    return {
      id,
      username,
      display_name: display,
      avatar_url: i % 3 === 1 ? null : `https://cdn.discordapp.com/embed/avatars/${i % 6}.png`,
      roles: rs,
      joined_at: i === 0 ? iso(-1200) : iso(-age),
      is_bot: username === "gfhbot",
      in_guild: true,
      boosting_days: rs.some((r) => r.name === "Booster") ? Math.floor(rand() * 300) : 0,
      logins: Math.floor(rand() * 60),
      last_login_at: rand() < 0.7 ? iso(-rand() * 20) : null,
      is_admin: i < 2
    }
  })
// The newbie who can't vote yet, for the ineligible state.
members[5]!.joined_at = iso(-12)
members[5]!.roles = [role("Newbie")]

export const ME = members[0]!
export const plain = (m: (typeof members)[number]): Member => ({
  id: m.id, username: m.username, display_name: m.display_name, avatar_url: m.avatar_url, roles: m.roles,
  joined_at: m.joined_at, is_bot: m.is_bot, in_guild: m.in_guild
})
export const byId = (id: string) => members.find((m) => m.id === id)
const humans = members.filter((m) => !m.is_bot)

export const DEFAULT_TIERS: Array<Tier> = [
  { key: "S", label: "S", points: 5, color: "#ff7f7f" },
  { key: "A", label: "A", points: 4, color: "#ffbf7f" },
  { key: "B", label: "B", points: 3, color: "#ffdf7f" },
  { key: "C", label: "C", points: 2, color: "#ffff7f" },
  { key: "D", label: "D", points: 1, color: "#bfff7f" },
  { key: "F", label: "F", points: 0, color: "#7fbfff" }
]

export const seasons: Array<Season> = [
  {
    id: 3, slug: "gfh-2026", title: "GFH Awards 2026",
    description: "The **fourth** annual GFH Awards. Vote for the people (and moments) that made this year what it was.\n\n- Voting is open to members with 30+ days in the server.\n- Results go live as votes come in.",
    status: "voting", nominations_open_at: iso(-30), nominations_close_at: iso(-9), voting_open_at: iso(-8),
    voting_close_at: new Date(NOW + 3 * day + 4 * 3_600_000 + 17 * 60_000).toISOString(), results_visibility: "live", banner_emoji: "🏆"
  },
  {
    id: 4, slug: "midyear-2026", title: "Midyear Superlatives", description: "Quick-fire superlatives for the first half of the year. Nominate now; voting opens next week.",
    status: "nominating", nominations_open_at: iso(-2), nominations_close_at: iso(5), voting_open_at: iso(6), voting_close_at: iso(13),
    results_visibility: "after_close", banner_emoji: "🌗"
  },
  {
    id: 2, slug: "gfh-2025", title: "GFH Awards 2025", description: "Last year's awards. The cheese incident is still under investigation.",
    status: "published", nominations_open_at: iso(-400), nominations_close_at: iso(-385), voting_open_at: iso(-384), voting_close_at: iso(-370),
    results_visibility: "published", banner_emoji: "🥇"
  },
  {
    id: 5, slug: "gfh-2027", title: "GFH Awards 2027", description: "Drafting next year's categories.",
    status: "draft", nominations_open_at: null, nominations_close_at: null, voting_open_at: null, voting_close_at: null,
    results_visibility: "after_close", banner_emoji: "🧪"
  }
]

let awardSeq = 1
const award = (season_id: number, a: Partial<Award> & Pick<Award, "slug" | "title" | "emoji" | "method">): Award => ({
  id: awardSeq++, season_id, description: "", position: 0, ranked_mode: "irv", max_choices: 1, score_max: 5,
  tiers: DEFAULT_TIERS, text_max_length: 200, nominee_type: "member", nominee_source: "nominations", min_nominations: 1,
  nominations_per_voter: 3, allow_self_vote: false, allow_self_nomination: false, fixed: [], ...a
})

export const entries: Array<Entry> = []
export const nextEntryId = () => entrySeq++
let entrySeq = 40
export const addEntry = (text: string, by: Member | null, memberIds: ReadonlyArray<string> = []): Entry => {
  const ids = [...new Set(memberIds)].sort()
  const samePeople = ids.length === 0 ? undefined : entries.find((e) => (e.member_ids ?? []).join() === ids.join())
  if (samePeople !== undefined) return samePeople
  const existing = entries.find((e) => norm(e.text) === norm(text))
  if (existing !== undefined) {
    existing.member_ids = [...new Set([...(existing.member_ids ?? []), ...ids])].sort()
    return existing
  }
  const entry = { id: entrySeq++, text, created_by: by, created_at: new Date().toISOString(), member_ids: ids }
  entries.push(entry)
  return entry
}
export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()

const moments = [
  "the 3am cheese incident", "when the bot banned itself", "Mags speedrunning the tax form", "the great emoji purge",
  "Gumbo's 6 hour karaoke stream", "the minecraft server falling into the void", "voice chat choir night", "Oskar's toaster review"
]
const memes = ["shrek but it's the server rules", "the spinning wren gif", "'this is fine' but it's the mod queue", "tofu.png"]
for (const m of moments) addEntry(m, plain(pick(humans)))
for (const m of memes) addEntry(m, plain(pick(humans)))
const entryId = (text: string) => `entry:${entries.find((e) => e.text === text)!.id}`

const ids = (from: number, n: number) => humans.slice(from, from + n).map((m) => m.id)

export const awards: Array<Award> = [
  award(3, { slug: "funniest", title: "Funniest Member", emoji: "😂", method: "plurality", description: "Who made you laugh the hardest this year? Think voice chat, memes, and *that one message*." }),
  award(3, { slug: "most-wholesome", title: "Most Wholesome", emoji: "🥹", method: "approval", max_choices: 3, nominee_source: "any_member", description: "The people who make the server a nicer place. Pick up to three." }),
  award(3, { slug: "server-mvp", title: "Server MVP", emoji: "👑", method: "star", score_max: 5, description: "The one person this place couldn't do without. Voted with STAR." }),
  award(3, { slug: "best-gamer", title: "Best Gamer", emoji: "🎮", method: "ranked", ranked_mode: "borda", max_choices: 4, nominee_source: "fixed", fixed: ids(6, 6), description: "Clutch plays, cracked aim, and zero rage quits. Ranked with Borda points." }),
  award(3, { slug: "best-vibes", title: "Best Vibes", emoji: "✨", method: "score", score_max: 5, nominee_source: "fixed", fixed: ids(12, 6), description: "Score each nominee's vibes from 1 to 5." }),
  award(3, { slug: "best-moment", title: "Best moment", emoji: "🎬", method: "tier", nominee_type: "entry", nominee_source: "open", fixed: moments.map(entryId), description: "Rank the year's moments into tiers. Missing one? Add your own." }),
  award(3, { slug: "quote-of-the-year", title: "Quote of the year", emoji: "💬", method: "text", max_choices: 2, text_max_length: 120, nominee_source: "fixed", description: "Type the quote that lived rent free in your head. Up to two." }),
  award(3, { slug: "best-meme", title: "Best Meme", emoji: "🖼️", method: "approval", max_choices: 2, nominee_type: "mixed", nominee_source: "fixed", fixed: [...memes.map(entryId), ...ids(18, 2)], description: "Memes, or the people who are memes." }),
  award(3, { slug: "most-online", title: "Most Online", emoji: "🌙", method: "plurality", nominee_source: "any_member", description: "Touch grass award. Boosters only." }),
  award(3, { slug: "best-newcomer", title: "Best Newcomer", emoji: "🌱", method: "plurality", description: "The best new face of the year." }),

  award(4, { slug: "best-pfp", title: "Best Profile Picture", emoji: "🖼️", method: "plurality", description: "Whose avatar goes hardest?" }),
  award(4, { slug: "biggest-yapper", title: "Biggest Yapper", emoji: "🗣️", method: "approval", max_choices: 2 }),
  award(4, { slug: "best-bit", title: "Best running bit", emoji: "🔁", method: "tier", nominee_type: "entry", description: "Write in the bits that won't die." }),

  award(2, { slug: "funniest-2025", title: "Funniest Member", emoji: "😂", method: "plurality" }),
  award(2, { slug: "mvp-2025", title: "Server MVP", emoji: "👑", method: "ranked", max_choices: 3 }),
  award(2, { slug: "moment-2025", title: "Moment of the year", emoji: "🎬", method: "tier", nominee_type: "entry", nominee_source: "fixed", fixed: moments.slice(0, 6).map(entryId) }),
  award(2, { slug: "quote-2025", title: "Quote of the year", emoji: "💬", method: "text", max_choices: 1, nominee_source: "fixed" }),

  award(5, { slug: "tbd", title: "Untitled award", emoji: "❔", method: "plurality" })
]
for (const s of seasons) awards.filter((a) => a.season_id === s.id).forEach((a, i) => { a.position = i })

export const rules: Array<Rule> = [
  { id: 1, scope: "season", season_id: 3, award_id: null, kind: "voter", name: "Members 30+ days", expression: "voter.days_in_server >= 30 and not voter.is_bot", message: "You need 30 days in the server to vote.", enabled: true, position: 0 },
  { id: 2, scope: "season", season_id: 3, award_id: null, kind: "weight", name: "Veterans count 1.5×", expression: "if has_role(voter, \"Veteran\") then 1.5 else 1", message: null, enabled: true, position: 1 },
  { id: 3, scope: "award", season_id: 3, award_id: 9, kind: "voter", name: "Boosters only", expression: "has_role(voter, \"Booster\")", message: "Only boosters vote on Most Online.", enabled: true, position: 0 },
  { id: 4, scope: "award", season_id: 3, award_id: 10, kind: "nominee", name: "Joined this year", expression: "nominee.days_in_server <= 365", message: "Only members who joined this year.", enabled: true, position: 0 },
  { id: 5, scope: "season", season_id: 3, award_id: null, kind: "nominee", name: "No bots", expression: "nominee.kind == \"entry\" or not nominee.is_bot", message: "Bots can't be nominated.", enabled: true, position: 2 }
]

export const nominations: Array<Nomination> = []
const reasons = ["he is so funny", "carried every raid", "always says hi to new people", "the voice chat legend", "literally never offline",
  "made me spit out my drink", "deserves it honestly", "unmatched energy", "the server mom", "every meme is from them"]
for (const a of awards.filter((x) => x.nominee_source === "nominations" && x.season_id !== 5)) {
  const pool = shuffle(humans).slice(0, a.season_id === 4 ? 5 : 8)
  for (const nominee of pool) {
    const n = 1 + Math.floor(rand() * 6)
    for (let i = 0; i < n; i++) {
      const by = pick(humans)
      nominations.push({ award_id: a.id, by: by.id, nominee_id: nominee.id, text: rand() < 0.6 ? pick(reasons) : "", at: iso(-12 - rand() * 15) })
    }
  }
}
for (const text of ["saying 'trust me bro' before every bad idea", "the wren shrine", "Pesto's daily weather report"]) {
  const e = addEntry(text, plain(pick(humans)))
  nominations.push({ award_id: 13, by: pick(humans).id, nominee_id: `entry:${e.id}`, text: "", at: iso(-1) })
}
// Mine, in the nominating season
nominations.push({ award_id: 11, by: ME.id, nominee_id: humans[3]!.id, text: "that pixel art pfp is unbeatable", at: iso(-1) })

export const ballots: Array<Ballot> = []
export const quotes = ["trust me bro", "it's not a bug it's lore", "who unplugged the server", "I am the cheese", "touch grass", "Trust me, bro!", "I AM THE CHEESE", "skill issue", "we ball", "mods are asleep"]

export const nomineeIds = (a: Award): Array<string> => {
  const visible = (id: string) => !entries.some((e) => `entry:${e.id}` === id && e.hidden === true)
  if (a.method === "text") return []
  if (a.nominee_source === "fixed") return a.fixed.filter(visible)
  if (a.nominee_source === "any_member") return humans.map((m) => m.id)
  if (a.nominee_source === "open") {
    const written = ballots.filter((b) => b.award_id === a.id).flatMap((b) => b.choices.map((c) => c.nominee_id ?? "")).filter((id) => id.startsWith("entry:"))
    return [...new Set([...a.fixed, ...written])].filter(visible)
  }
  const counts = new Map<string, number>()
  for (const n of nominations.filter((x) => x.award_id === a.id)) counts.set(n.nominee_id, (counts.get(n.nominee_id) ?? 0) + 1)
  return [...counts.entries()].filter(([id, c]) => c >= a.min_nominations && visible(id)).sort((x, y) => y[1] - x[1]).map(([id]) => id)
}

for (const a of awards.filter((x) => x.season_id === 3 || x.season_id === 2)) {
  const pool = nomineeIds(a)
  const voters = shuffle(humans).slice(0, a.season_id === 2 ? 30 : 18 + Math.floor(rand() * 18))
  for (const v of voters) {
    if (a.id === 9 && !v.roles.some((r) => r.name === "Booster")) continue
    if (v.id === ME.id && ![1, 3, 5, 6].includes(a.id)) continue
    const weight = v.roles.some((r) => r.name === "Veteran") ? 1.5 : 1
    const bias = a.method === "ranked" && a.ranked_mode === "irv" ? 0.35 : 1
    const favoured = (xs: Array<string>) => {
      const key = new Map(xs.map((x) => [x, pool.indexOf(x) * bias + rand() * 4]))
      return [...xs].sort((x, y) => key.get(x)! - key.get(y)!)
    }
    let choices: Array<Choice> = []
    const c = (nominee_id: string | null, extra: Partial<Choice> = {}): Choice => ({ nominee_id, rank: null, score: null, tier: null, text: null, ...extra })
    switch (a.method) {
      case "plurality": choices = [c(favoured(pool)[0]!)]; break
      case "approval": choices = favoured(pool).slice(0, 1 + Math.floor(rand() * a.max_choices)).map((id) => c(id)); break
      case "ranked": choices = favoured(pool).slice(0, 2 + Math.floor(rand() * (a.max_choices - 1))).map((id, i) => c(id, { rank: i + 1 })); break
      case "score": choices = pool.map((id, i) => c(id, { score: Math.max(1, Math.min(a.score_max, Math.round(a.score_max - i * 0.5 + (rand() - 0.5) * 3))) })); break
      case "star": choices = pool.map((id, i) => c(id, { score: Math.max(0, Math.min(a.score_max, Math.round(a.score_max - i * 0.8 + (rand() - 0.5) * 3))) })); break
      case "tier": choices = pool.map((id, i) => c(id, { tier: a.tiers[Math.max(0, Math.min(a.tiers.length - 1, Math.round(i * 0.7 + (rand() - 0.3) * 2.5)))]!.key })).filter(() => rand() < 0.9); break
      case "text": choices = shuffle(quotes).slice(0, 1 + Math.floor(rand() * a.max_choices)).map((text) => c(null, { text })); break
    }
    ballots.push({ award_id: a.id, voter: v.id, choices, weight, updated_at: iso(-rand() * 8) })
  }
}

export const syncRuns: Array<{ id: number; started_at: string; finished_at: string | null; status: string; members_seen: number; joins: number; leaves: number; changes: number; error: string | null }> = [
  { id: 12, started_at: iso(-0.1), finished_at: iso(-0.099), status: "succeeded", members_seen: 55, joins: 2, leaves: 0, changes: 5, error: null },
  { id: 11, started_at: iso(-1.1), finished_at: iso(-1.099), status: "succeeded", members_seen: 53, joins: 0, leaves: 1, changes: 3, error: null },
  { id: 10, started_at: iso(-2.1), finished_at: iso(-2.1), status: "failed", members_seen: 0, joins: 0, leaves: 0, changes: 0, error: "Discord returned 429 (rate limited)" },
  { id: 9, started_at: iso(-3.1), finished_at: iso(-3.099), status: "succeeded", members_seen: 54, joins: 1, leaves: 0, changes: 2, error: null }
]
