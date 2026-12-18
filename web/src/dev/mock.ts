/* A dev-only mock of the Phoenix API, served by Vite in `--mode mock`. Never part of the build. */
import type { IncomingMessage, ServerResponse } from "node:http"
import {
  addEntry, awards, ballots, byId, DEFAULT_TIERS, entries, iso, ME, members, nextEntryId, nominations, nomineeIds, norm, plain, rand, roles, rules,
  seasons, syncRuns, type Award, type Ballot, type Choice, type Member, type Season
} from "./data.ts"
import { ARCHIVE_LABELS, channels as messageChannels, enrichMessages, messages, rerankMessages, searchMessages, suggestMessages } from "./messages.ts"
import { evaluate, isTruthy, parse, RuleError, type Value } from "./rules.ts"

/** The entry for a fake Discord message, made the first time someone picks it. */
const messageEntry = (messageId: string) => {
  const existing = entries.find((e) => e.message_id === messageId)
  if (existing !== undefined) return existing
  const msg = messages.find((m) => m.id === messageId)
  if (msg === undefined) throw new HttpError(404, "not_found", "That message doesn't exist any more.")
  const entry = {
    id: nextEntryId(), text: msg.content.slice(0, 200), created_by: null, created_at: new Date().toISOString(),
    member_ids: [msg.author.id], message_id: msg.id, message: msg
  }
  entries.push(entry)
  return entry
}

const messageAward = (base: Award, patch: Partial<Award>): Award => {
  const a: Award = { ...base, id: Math.max(...awards.map((x) => x.id)) + 1, fixed: [], tiers: DEFAULT_TIERS, ...patch }
  a.position = awards.filter((x) => x.season_id === a.season_id).length
  awards.push(a)
  return a
}
const motyBase = awards.find((a) => a.slug === "funniest")!
const moty = messageAward(motyBase, {
  slug: "message-of-the-year", title: "Message of the year", emoji: "📨", method: "plurality", nominee_type: "message",
  nominee_source: "fixed", description: "The one message that defined the year."
})
const shitpost = messageAward(motyBase, {
  slug: "best-shitpost", title: "Best shitpost", emoji: "💩", method: "approval", max_choices: 3, nominee_type: "message",
  nominee_source: "open", description: "Pick up to three. Can't find yours? Search for it."
})
const bestMessage = messageAward(awards.find((a) => a.slug === "best-pfp")!, {
  slug: "best-message", title: "Best message", emoji: "💬", method: "plurality", nominee_type: "message",
  nominee_source: "nominations", description: "Nominate the message that lived rent free in your head."
})
let seedPick = 0
const someMessages = (n: number) => messages.filter((m) => !m.author.bot && m.author.id !== ME.id).filter(() => (seedPick++ % 7) < 2).slice(0, n)
moty.fixed = someMessages(5).map((m) => `entry:${messageEntry(m.id).id}`)
shitpost.fixed = someMessages(4).map((m) => `entry:${messageEntry(m.id).id}`)
for (const m of someMessages(3)) {
  nominations.push({ award_id: bestMessage.id, by: members[4]!.id, nominee_id: `entry:${messageEntry(m.id).id}`, text: "this one lives in my head", at: iso(-1) })
}
for (const a of [moty, shitpost]) {
  members.filter((m) => !m.is_bot && m.id !== ME.id).slice(3, 25).forEach((v, i) => {
    const pool = a.fixed
    const ids = a.method === "plurality" ? [pool[(i * 7) % 3]!] : [pool[i % pool.length]!, pool[(i + 1) % pool.length]!]
    ballots.push({ award_id: a.id, voter: v.id, weight: 1, updated_at: iso(-1), choices: ids.map((nominee_id) => ({ nominee_id, rank: null, score: null, tier: null, text: null })) })
  })
}

const session = { loggedIn: true, csrf: "mock-csrf-token" }

const days = (at: string | null) => (at === null ? 0 : Math.floor((Date.now() - new Date(at).getTime()) / 86_400_000))

const memberEnv = (m: (typeof members)[number], awardId: number | null): Record<string, Value> => ({
  id: m.id, username: m.username, display_name: m.display_name, nick: null,
  roles: m.roles.map((r) => r.name), role_ids: m.roles.map((r) => r.id), joined_at: m.joined_at,
  days_in_server: days(m.joined_at), account_age_days: days(m.joined_at) + 200, is_bot: m.is_bot,
  is_booster: m.roles.some((r) => r.name === "Booster"), boosting_days: m.boosting_days,
  nominations: awardId === null ? 0 : nominations.filter((n) => n.award_id === awardId && n.nominee_id === m.id).length,
  ballots_cast: ballots.filter((b) => b.voter === m.id).length, logins: m.logins, kind: "member", text: null
})

const rulesFor = (a: Award, kind: string) =>
  rules.filter((r) => r.enabled && r.kind === kind && r.season_id === a.season_id && (r.award_id === null || r.award_id === a.id))

const voterCheck = (m: (typeof members)[number], a: Award) => {
  const reasons: Array<string> = []
  for (const r of rulesFor(a, "voter")) {
    try {
      if (!isTruthy(evaluate(parse(r.expression), { voter: memberEnv(m, a.id), award: { id: a.id }, season: { id: a.season_id } }))) reasons.push(r.message ?? r.name)
    } catch { reasons.push(r.message ?? r.name) }
  }
  let weight = 1
  for (const r of rulesFor(a, "weight")) {
    try {
      const v = evaluate(parse(r.expression), { voter: memberEnv(m, a.id) })
      if (typeof v === "number") weight *= v
    } catch { /* ignored */ }
  }
  return { reasons, weight }
}

const seasonOf = (a: Award) => seasons.find((s) => s.id === a.season_id)!

const seasonJson = (s: Season) => {
  const as = awards.filter((a) => a.season_id === s.id)
  const bs = ballots.filter((b) => as.some((a) => a.id === b.award_id))
  return {
    ...s,
    stats: {
      awards: as.length,
      voters: new Set(bs.map((b) => b.voter)).size,
      ballots: bs.length,
      nominations: nominations.filter((n) => as.some((a) => a.id === n.award_id)).length
    }
  }
}

const entryJson = (id: number) => {
  const e = entries.find((x) => x.id === id)
  return e === undefined ? null : {
    id: e.id, text: e.text, created_by: e.created_by, created_at: e.created_at, message: e.message ?? null,
    members: (e.member_ids ?? []).map((m) => members.find((x) => x.id === m)).filter((m) => m !== undefined).map(plain)
  }
}

const subject = (id: string) => {
  if (id.startsWith("entry:")) return { id, kind: "entry" as const, member: null, entry: entryJson(Number(id.slice(6))) }
  const m = byId(id)
  return { id, kind: "member" as const, member: m === undefined ? null : plain(m), entry: null }
}

const viewer = () => (session.loggedIn ? ME : null)

const awardJson = (a: Award) => {
  const pool = nomineeIds(a)
  const { fixed: _fixed, ...rest } = a
  const me = viewer()
  const base = {
    ...rest,
    stats: {
      nominees: pool.length,
      ballots: ballots.filter((b) => b.award_id === a.id).length,
      nominations: nominations.filter((n) => n.award_id === a.id).length
    }
  }
  if (me === null) return base
  const season = seasonOf(a)
  const check = voterCheck(me, a)
  const ballot = ballots.find((b) => b.award_id === a.id && b.voter === me.id) ?? null
  const reasons = [...check.reasons]
  if (season.status !== "voting" && reasons.length === 0) reasons.push(season.status === "nominating" ? "Voting hasn't opened yet." : "Voting is closed.")
  return {
    ...base,
    me: {
      can_vote: season.status === "voting" && check.reasons.length === 0,
      can_nominate: (season.status === "nominating" || season.status === "voting") && check.reasons.length === 0 && a.nominee_source === "nominations",
      reasons,
      weight: check.weight,
      ballot: ballot === null ? null : ballotJson(ballot),
      my_nominations: nominations.filter((n) => n.award_id === a.id && n.by === me.id).map((n) => n.nominee_id)
    }
  }
}

const ballotJson = (b: Ballot) => ({ award_id: b.award_id, choices: b.choices, weight: b.weight, updated_at: b.updated_at })

const nomineeJson = (a: Award, id: string) => {
  const ns = nominations.filter((n) => n.award_id === a.id && n.nominee_id === id)
  const m = byId(id)
  const newbieRule = rulesFor(a, "nominee")
  let ineligible: string | null = null
  if (m !== undefined) {
    for (const r of newbieRule) {
      try { if (!isTruthy(evaluate(parse(r.expression), { nominee: memberEnv(m, a.id) }))) ineligible = r.message ?? r.name } catch { /* ignore */ }
    }
  }
  return {
    ...subject(id),
    nominations: ns.length,
    eligible: ineligible === null,
    ineligible_reason: ineligible,
    reasons: ns.filter((n) => n.text !== "").map((n) => ({ by: plain(byId(n.by)!), text: n.text, at: n.at }))
  }
}

const tierKeyNearest = (a: Award, points: number) =>
  [...a.tiers].sort((x, y) => Math.abs(x.points - points) - Math.abs(y.points - points))[0]?.key ?? null

const resultsJson = (a: Award) => {
  const season = seasonOf(a)
  const visible = a.season_id !== 5 && (season.results_visibility === "live" ? season.status !== "draft" && season.status !== "nominating"
    : season.results_visibility === "after_close" ? season.status === "closed" || season.status === "published"
    : season.status === "published")
  const reveal = season.results_visibility === "live" ? "after_close" : season.results_visibility
  if (!visible && a.season_id === 5) return { award_id: a.id, visible: false, reveal }
  const bs = ballots.filter((b) => b.award_id === a.id)
  const total_weight = bs.reduce((s, b) => s + b.weight, 0)
  const pts = new Map<string, number>()
  const votes = new Map<string, number>()
  const tiers = new Map<string, Record<string, number>>()
  const add = (id: string, p: number) => { pts.set(id, (pts.get(id) ?? 0) + p); votes.set(id, (votes.get(id) ?? 0) + 1) }
  let rounds: Array<{ round: number; tallies: Array<{ nominee_id: string; points: number }>; eliminated: Array<string>; no_preference?: number }> = []
  let answers: Array<{ text: string; variants: Array<string>; count: number; points: number; share: number; rank: number }> = []
  if (a.method === "plurality" || a.method === "approval") for (const b of bs) for (const c of b.choices) add(c.nominee_id!, b.weight)
  if (a.method === "score" || a.method === "star") for (const b of bs) for (const c of b.choices) add(c.nominee_id!, (c.score ?? 0) * b.weight)
  let starOrder: Array<string> = []
  if (a.method === "star") {
    const byStars = [...pts.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
    const [fa, fb] = byStars.map(([id]) => id)
    const scoring = { round: 1, tallies: byStars.map(([nominee_id, p]) => ({ nominee_id, points: Math.round(p * 10) / 10 })), eliminated: byStars.slice(2).map(([id]) => id) }
    if (fa !== undefined && fb !== undefined) {
      let pa = 0, pb = 0, none = 0
      const stars = (b: (typeof bs)[number], id: string) => b.choices.find((c) => c.nominee_id === id)?.score ?? 0
      for (const b of bs) { const x = stars(b, fa), y = stars(b, fb); if (x > y) pa += b.weight; else if (y > x) pb += b.weight; else none += b.weight }
      const aWins = pa > pb || (pa === pb && (pts.get(fa) ?? 0) >= (pts.get(fb) ?? 0))
      const [w, l] = aWins ? [fa, fb] : [fb, fa]
      rounds = [scoring, { round: 2, tallies: [{ nominee_id: w, points: aWins ? pa : pb }, { nominee_id: l, points: aWins ? pb : pa }], eliminated: [l], no_preference: none }]
      starOrder = [w, l]
    } else rounds = [scoring]
  }
  if (a.method === "tier") {
    for (const b of bs) for (const c of b.choices) {
      const t = a.tiers.find((x) => x.key === c.tier)
      if (t === undefined) continue
      add(c.nominee_id!, t.points * b.weight)
      const rec = tiers.get(c.nominee_id!) ?? {}
      rec[t.key] = (rec[t.key] ?? 0) + b.weight
      tiers.set(c.nominee_id!, rec)
    }
  }
  if (a.method === "ranked" && a.ranked_mode === "borda") {
    for (const b of bs) { const n = b.choices.length; for (const c of b.choices) add(c.nominee_id!, (n - (c.rank ?? n)) * b.weight) }
  }
  if (a.method === "ranked" && a.ranked_mode === "irv") {
    let alive = new Set(bs.flatMap((b) => b.choices.map((c) => c.nominee_id!)))
    for (const b of bs) for (const c of b.choices) votes.set(c.nominee_id!, (votes.get(c.nominee_id!) ?? 0) + (c.rank === 1 ? 1 : 0))
    for (let round = 1; alive.size > 0 && round < 20; round++) {
      const tally = new Map<string, number>([...alive].map((id) => [id, 0]))
      for (const b of bs) {
        const top = [...b.choices].sort((x, y) => (x.rank ?? 99) - (y.rank ?? 99)).find((c) => alive.has(c.nominee_id!))
        if (top !== undefined) tally.set(top.nominee_id!, (tally.get(top.nominee_id!) ?? 0) + b.weight)
      }
      const sorted = [...tally.entries()].sort((x, y) => y[1] - x[1])
      const sum = sorted.reduce((s, [, v]) => s + v, 0)
      for (const [id, v] of sorted) pts.set(id, v)
      const done = sorted.length <= 1 || (sorted[0]![1] > sum / 2)
      const low = sorted.at(-1)![1]
      const eliminated = done ? [] : sorted.filter(([, v]) => v === low).map(([id]) => id).slice(0, sorted.length - 1)
      rounds.push({ round, tallies: sorted.map(([nominee_id, p]) => ({ nominee_id, points: Math.round(p * 10) / 10 })), eliminated })
      if (done) break
      alive = new Set([...alive].filter((id) => !eliminated.includes(id)))
    }
  }
  if (a.method === "text") {
    const groups = new Map<string, { variants: Map<string, number>; count: number; points: number }>()
    for (const b of bs) for (const c of b.choices) {
      const key = norm(c.text ?? "")
      const g = groups.get(key) ?? { variants: new Map<string, number>(), count: 0, points: 0 }
      g.variants.set(c.text ?? "", (g.variants.get(c.text ?? "") ?? 0) + 1)
      g.count++
      g.points += b.weight
      groups.set(key, g)
    }
    const totalPts = [...groups.values()].reduce((s, g) => s + g.points, 0) || 1
    answers = [...groups.values()].sort((x, y) => y.points - x.points).map((g, i) => {
      const variants = [...g.variants.entries()].sort((x, y) => y[1] - x[1]).map(([t]) => t)
      return { text: variants[0]!, variants, count: g.count, points: g.points, share: g.points / totalPts, rank: i + 1 }
    })
  }
  const totalPoints = [...pts.values()].reduce((s, v) => s + v, 0) || 1
  const order = [...pts.entries()].sort((x, y) => y[1] - x[1])
  if (starOrder.length > 0) order.sort((x, y) => (starOrder.indexOf(x[0]) + 1 || 99) - (starOrder.indexOf(y[0]) + 1 || 99))
  if (a.method === "ranked" && a.ranked_mode === "irv" && rounds.length > 0) {
    const elimOrder = rounds.flatMap((r) => r.eliminated)
    const last = rounds.at(-1)!.tallies.map((t) => t.nominee_id)
    const ranking = [...last, ...elimOrder.reverse()]
    order.sort((x, y) => ranking.indexOf(x[0]) - ranking.indexOf(y[0]))
  }
  const standings = a.method === "text" ? [] : order.map(([id, p], i) => {
    const v = votes.get(id) ?? 0
    const rec = tiers.get(id) ?? null
    const placed = rec === null ? 0 : Object.values(rec).reduce((s, x) => s + x, 0)
    return {
      nominee_id: id, kind: subject(id).kind, member: subject(id).member, entry: subject(id).entry,
      points: Math.round(p * 10) / 10, votes: v, share: p / totalPoints, rank: i + 1,
      tiers: rec, average_tier: rec === null || placed === 0 ? null : tierKeyNearest(a, p / placed)
    }
  })
  const winners = a.method === "text" ? answers.slice(0, 1).map((x) => x.text) : standings.slice(0, 1).map((s) => s.nominee_id)
  return { award_id: a.id, method: a.method, visible: true, admin_only: !visible, reveal, total_ballots: bs.length, total_weight, standings, winners, rounds, answers }
}

const insights = (seasonId: number | null) => {
  const as = awards.filter((a) => seasonId === null || a.season_id === seasonId)
  const bs = ballots.filter((b) => as.some((a) => a.id === b.award_id))
  const voted = new Set(bs.map((b) => b.voter)).size
  const ballotsOverTime = Array.from({ length: 21 }, (_, i) => {
    const d = new Date(Date.now() - (20 - i) * 86_400_000)
    return { date: d.toISOString().slice(0, 10), count: Math.round(4 + 26 * Math.exp(-((i - 13) ** 2) / 20) + rand() * 6 + (i === 20 ? 12 : 0)) }
  })
  const heat = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, hr) => {
    const evening = Math.exp(-((hr - 21) ** 2) / 8) * 9 + Math.exp(-((hr - 2) ** 2) / 6) * 4
    return Math.max(0, Math.round(evening * (d >= 4 ? 1.5 : 1) + rand() * 2 - 1))
  }))
  const nomCounts = new Map<string, number>()
  for (const n of nominations) if (!n.nominee_id.startsWith("entry:")) nomCounts.set(n.nominee_id, (nomCounts.get(n.nominee_id) ?? 0) + 1)
  const voterCounts = new Map<string, number>()
  for (const b of bs) voterCounts.set(b.voter, (voterCounts.get(b.voter) ?? 0) + 1)
  const top = (m: Map<string, number>) => [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 8)
  const blocs = Array.from({ length: 8 }, (_, i) => ({
    a: plain(members[i * 2 + 1]!), b: plain(members[i * 3 + 4]!), similarity: Math.round((0.94 - i * 0.055) * 100) / 100, shared_awards: 10 - Math.floor(i / 2)
  }))
  let total = 20
  const growth = Array.from({ length: 12 }, (_, i) => {
    const joins = Math.round(2 + rand() * 6 + (i === 7 ? 6 : 0))
    total += joins
    return { month: `2026-${String(i + 1).padStart(2, "0")}`, joins, total }
  })
  return {
    turnout: { eligible: Math.max(voted, members.filter((m) => !m.is_bot).length), voted },
    ballots_over_time: ballotsOverTime,
    activity_heatmap: heat,
    top_nominees: top(nomCounts).map(([id, n]) => ({ member: plain(byId(id)!), nominations: n })),
    top_voters: top(voterCounts).map(([id, n]) => ({ member: plain(byId(id)!), ballots: n })),
    award_participation: as.map((a) => ({ award_id: a.id, title: a.title, emoji: a.emoji, ballots: ballots.filter((b) => b.award_id === a.id).length })),
    voting_blocs: blocs,
    member_growth: growth,
    role_distribution: roles.map((r) => ({ role: { id: r.id, name: r.name, color: r.color }, members: members.filter((m) => m.roles.some((x) => x.id === r.id)).length }))
  }
}

const reference = {
  variables: [
    { name: "voter.days_in_server", type: "number", doc: "Days since the voter joined the server." },
    { name: "voter.account_age_days", type: "number", doc: "Days since the voter's Discord account was made." },
    { name: "voter.roles", type: "list", doc: "The voter's role names." },
    { name: "voter.is_bot", type: "boolean", doc: "Whether the voter is a bot." },
    { name: "voter.is_booster", type: "boolean", doc: "Whether the voter boosts the server." },
    { name: "voter.boosting_days", type: "number", doc: "Days the voter has been boosting." },
    { name: "voter.ballots_cast", type: "number", doc: "Ballots the voter has cast this season." },
    { name: "voter.logins", type: "number", doc: "How often the voter has logged in to this site." },
    { name: "nominee.kind", type: "string", doc: "\"member\" or \"entry\"." },
    { name: "nominee.text", type: "string", doc: "An entry's text; null for members." },
    { name: "nominee.days_in_server", type: "number", doc: "Days since the nominee joined. Null for entries." },
    { name: "nominee.nominations", type: "number", doc: "Nominations the nominee has in this award." },
    { name: "award.id", type: "number", doc: "The award being voted on." },
    { name: "season.id", type: "number", doc: "The season." },
    { name: "now", type: "datetime", doc: "The current time, UTC." }
  ],
  functions: [
    { name: "has_role", signature: "has_role(member, \"Name\")", doc: "True if the member has the role." },
    { name: "has_any_role", signature: "has_any_role(member, [\"A\", \"B\"])", doc: "True if the member has any of the roles." },
    { name: "involves", signature: "involves(nominee, member)", doc: "True when the nominee is that member, or a write-in linked to them, like a relationship they're in." },
    { name: "len", signature: "len(x)", doc: "Length of a list or string." },
    { name: "lower", signature: "lower(s)", doc: "Lower-cases a string." },
    { name: "contains", signature: "contains(x, y)", doc: "True if list or string x contains y." },
    { name: "days_since", signature: "days_since(t)", doc: "Whole days since a timestamp." },
    { name: "clamp", signature: "clamp(x, lo, hi)", doc: "x limited to lo..hi." },
    { name: "matches", signature: "matches(s, \"regex\")", doc: "True if s matches the regex." },
    { name: "min", signature: "min(a, b)", doc: "The smaller of two numbers." },
    { name: "max", signature: "max(a, b)", doc: "The larger of two numbers." },
    { name: "round", signature: "round(x)", doc: "Rounds to the nearest whole number." }
  ],
  examples: [
    { kind: "voter", expression: "voter.days_in_server >= 30", doc: "Only members with 30+ days." },
    { kind: "nominee", expression: "not has_role(nominee, \"Mod\")", doc: "Mods can't be nominated." },
    { kind: "nominee", expression: "not involves(nominee, voter)", doc: "Nobody votes for a write-in they're linked to, like their own relationship." },
    { kind: "weight", expression: "if voter.is_booster then 2 else 1", doc: "Boosters' ballots count double." },
    { kind: "nominee", expression: "nominee.kind == \"member\" or len(nominee.text) <= 80", doc: "Keep write-ins short." }
  ]
}

const ruleTest = (body: Record<string, unknown>) => {
  const expression = String(body["expression"] ?? "")
  const kind = String(body["kind"] ?? "voter")
  let tree
  try {
    tree = parse(expression)
  } catch (e) {
    const err = e instanceof RuleError ? e : new RuleError(String(e), 0)
    return { ok: false, error: { message: err.message, position: err.position }, summary: { evaluated: 0, passed: 0, failed: 0, errors: 0 }, results: [] }
  }
  const results = members.map((m) => {
    try {
      const env = kind === "nominee"
        ? { voter: memberEnv(ME, null), nominee: memberEnv(m, typeof body["award_id"] === "number" ? body["award_id"] : null) }
        : { voter: memberEnv(m, null) }
      const value = evaluate(tree, env)
      const passed = kind === "weight" ? typeof value === "number" : isTruthy(value)
      return { member: plain(m), value, passed, error: kind === "weight" && typeof value !== "number" ? "Weight rules must give a number" : null }
    } catch (e) {
      return { member: plain(m), value: null, passed: false, error: e instanceof Error ? e.message : String(e) }
    }
  })
  return {
    ok: true,
    error: null,
    summary: {
      evaluated: results.length,
      passed: results.filter((r) => r.passed).length,
      failed: results.filter((r) => !r.passed && r.error === null).length,
      errors: results.filter((r) => r.error !== null).length
    },
    results: results.slice(0, 200)
  }
}

const datasets = () => [
  { name: "ballots", rows: ballots.length, columns: [{ name: "award_id", type: "integer" }, { name: "voter_id", type: "string" }, { name: "choices", type: "json" }, { name: "weight", type: "float" }, { name: "updated_at", type: "datetime" }], description: "One row per ballot." },
  { name: "choices", rows: ballots.reduce((s, b) => s + b.choices.length, 0), columns: [{ name: "award_id", type: "integer" }, { name: "nominee_id", type: "string" }, { name: "rank", type: "integer" }, { name: "score", type: "integer" }, { name: "tier", type: "string" }], description: "Ballot choices, one row each." },
  { name: "nominations", rows: nominations.length, columns: [{ name: "award_id", type: "integer" }, { name: "by", type: "string" }, { name: "nominee_id", type: "string" }, { name: "reason", type: "string" }], description: "Every nomination." },
  { name: "members", rows: members.length, columns: [{ name: "id", type: "string" }, { name: "username", type: "string" }, { name: "joined_at", type: "datetime" }, { name: "roles", type: "json" }], description: "Server members from the last sync." },
  { name: "events", rows: 18342, columns: [{ name: "type", type: "string" }, { name: "path", type: "string" }, { name: "props", type: "json" }, { name: "at", type: "datetime" }], description: "Page views and clicks." }
]

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) { super(message) }
}
const nap = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const notFound = () => new HttpError(404, "not_found", "Not found")

const readBody = (req: IncomingMessage) =>
  new Promise<Record<string, unknown>>((resolve) => {
    let raw = ""
    req.on("data", (chunk: Buffer) => { raw += chunk.toString() })
    req.on("end", () => { try { resolve(raw === "" ? {} : JSON.parse(raw) as Record<string, unknown>) } catch { resolve({}) } })
  })

const findAward = (id: string) => {
  const a = awards.find((x) => x.id === Number(id))
  if (a === undefined) throw notFound()
  return a
}

let ruleSeq = 10
let seasonSeq = 10

const handle = async (method: string, path: string, query: URLSearchParams, req: IncomingMessage): Promise<[number, unknown]> => {
  const body = method === "GET" || method === "DELETE" ? {} : await readBody(req)
  if (method !== "GET" && path !== "/api/events" && req.headers["x-csrf-token"] !== session.csrf && path !== "/auth/logout") {
    throw new HttpError(403, "forbidden", "Missing CSRF token")
  }
  let m: RegExpExecArray | null
  const route = (verb: string, re: RegExp) => method === verb && (m = re.exec(path)) !== null
  const me = viewer()
  const requireUser = () => { if (me === null) throw new HttpError(401, "unauthorized", "Log in first.") }

  if (route("GET", /^\/api\/me$/)) {
    return [200, { user: me === null ? null : { ...plain(me), is_admin: me.is_admin, is_member: true }, csrf_token: session.csrf, guild: { id: "1", name: "god forsaken heIIhoIe", icon_url: null } }]
  }
  if (route("POST", /^\/auth\/logout$/)) { session.loggedIn = false; return [204, null] }
  if (route("GET", /^\/auth\/discord$/)) { session.loggedIn = true; return [302, query.get("return_to") ?? "/"] }
  if (route("POST", /^\/api\/events$/)) return [202, null]
  if (route("GET", /^\/api\/seasons$/)) {
    return [200, { seasons: seasons.filter((s) => s.status !== "draft" || me?.is_admin === true).map(seasonJson) }]
  }
  if (route("GET", /^\/api\/seasons\/([^/]+)$/)) {
    const s = seasons.find((x) => x.slug === m![1]); if (s === undefined) throw notFound()
    return [200, {
      season: seasonJson(s),
      awards: awards.filter((a) => a.season_id === s.id).sort((x, y) => x.position - y.position).map(awardJson),
      rules: rules.filter((r) => r.season_id === s.id && r.scope === "season" && r.enabled)
    }]
  }
  if (route("GET", /^\/api\/seasons\/([^/]+)\/results$/)) {
    const s = seasons.find((x) => x.slug === m![1]); if (s === undefined) throw notFound()
    return [200, { results: awards.filter((a) => a.season_id === s.id).sort((x, y) => x.position - y.position).map(resultsJson) }]
  }
  if (route("GET", /^\/api\/awards\/(\d+)$/)) {
    const a = findAward(m![1]!)
    const ids = [...new Set([...nomineeIds(a), ...(seasonOf(a).status === "nominating" ? nominations.filter((n) => n.award_id === a.id).map((n) => n.nominee_id) : [])])]
    return [200, {
      award: awardJson(a), season: seasonJson(seasonOf(a)),
      nominees: ids.map((id) => nomineeJson(a, id)).sort((x, y) => y.nominations - x.nominations),
      rules: rules.filter((r) => r.enabled && r.season_id === a.season_id && (r.award_id === null || r.award_id === a.id))
    }]
  }
  if (route("GET", /^\/api\/awards\/(\d+)\/results$/)) return [200, resultsJson(findAward(m![1]!))]
  if (route("POST", /^\/api\/awards\/(\d+)\/nominations$/)) {
    requireUser()
    const a = findAward(m![1]!)
    if (seasonOf(a).status !== "nominating" && seasonOf(a).status !== "voting") throw new HttpError(409, "closed", "Nominations are closed.")
    let id = typeof body["nominee_id"] === "string" ? body["nominee_id"] : null
    const linked = Array.isArray(body["member_ids"]) ? body["member_ids"].map(String) : []
    if (id === null && typeof body["message_id"] === "string") {
      const e = messageEntry(body["message_id"])
      if ((e.member_ids ?? []).includes(me!.id) && !a.allow_self_nomination) throw new HttpError(422, "ineligible", "You can't nominate your own message.")
      id = `entry:${e.id}`
    }
    if (id === null && typeof body["text"] === "string") id = `entry:${addEntry(body["text"].trim(), plain(me!), linked).id}`
    if (id === null) throw new HttpError(422, "invalid", "Pick someone to nominate.")
    if (linked.includes(me!.id) && rulesFor(a, "nominee").some((r) => r.expression.includes("involves("))) {
      throw new HttpError(403, "ineligible", "You can't vote for your own relationship.")
    }
    if (id === me!.id && !a.allow_self_nomination) throw new HttpError(422, "ineligible", "You can't nominate yourself.")
    const mine = nominations.filter((n) => n.award_id === a.id && n.by === me!.id)
    if (mine.some((n) => n.nominee_id === id)) throw new HttpError(422, "invalid", "You already nominated them.")
    if (mine.length >= a.nominations_per_voter) throw new HttpError(422, "invalid", `You can make ${a.nominations_per_voter} nominations here.`)
    nominations.push({ award_id: a.id, by: me!.id, nominee_id: id, text: String(body["reason"] ?? ""), at: new Date().toISOString() })
    return [200, { nominee: nomineeJson(a, id) }]
  }
  if (route("DELETE", /^\/api\/awards\/(\d+)\/nominations\/(.+)$/)) {
    requireUser()
    const a = findAward(m![1]!)
    const id = decodeURIComponent(m![2]!)
    if (seasonOf(a).status === "voting" && ballots.some((b) => b.award_id === a.id && b.choices.some((c) => c.nominee_id === id))) {
      throw new HttpError(422, "invalid", "People have already voted for that one, so your nomination stays.")
    }
    const i = nominations.findIndex((n) => n.award_id === a.id && n.by === me!.id && n.nominee_id === id)
    if (i >= 0) nominations.splice(i, 1)
    return [204, null]
  }
  if (route("PUT", /^\/api\/awards\/(\d+)\/ballot$/)) {
    requireUser()
    const a = findAward(m![1]!)
    const award = awardJson(a) as { me?: { can_vote: boolean; reasons: Array<string>; weight: number } }
    if (award.me?.can_vote !== true) throw new HttpError(403, "ineligible", award.me?.reasons[0] ?? "You can't vote here.")
    const raw = Array.isArray(body["choices"]) ? body["choices"] as Array<Record<string, unknown>> : []
    const choices: Array<Choice> = raw.map((c) => {
      let nominee_id = typeof c["nominee_id"] === "string" ? c["nominee_id"] : null
      const text = typeof c["text"] === "string" ? c["text"].trim() : null
      if (nominee_id === null && typeof c["message_id"] === "string") nominee_id = `entry:${messageEntry(c["message_id"]).id}`
      if (nominee_id === null && text !== null && a.method !== "text") nominee_id = `entry:${addEntry(text, plain(me!)).id}`
      return { nominee_id, rank: typeof c["rank"] === "number" ? c["rank"] : null, score: typeof c["score"] === "number" ? c["score"] : null, tier: typeof c["tier"] === "string" ? c["tier"] : null, text: a.method === "text" ? text : null }
    })
    if (choices.length === 0) throw new HttpError(422, "invalid", "Pick at least one.")
    if (a.method === "text" && choices.some((c) => (c.text ?? "").length === 0 || (c.text ?? "").length > a.text_max_length)) throw new HttpError(422, "invalid", `Answers must be 1 to ${a.text_max_length} characters.`)
    const existing = ballots.findIndex((b) => b.award_id === a.id && b.voter === me!.id)
    const ballot: Ballot = { award_id: a.id, voter: me!.id, choices, weight: award.me.weight, updated_at: new Date().toISOString() }
    if (existing >= 0) ballots[existing] = ballot
    else ballots.push(ballot)
    return [200, { ballot: ballotJson(ballot) }]
  }
  if (route("DELETE", /^\/api\/awards\/(\d+)\/ballot$/)) {
    requireUser()
    const i = ballots.findIndex((b) => b.award_id === Number(m![1]) && b.voter === me!.id)
    if (i >= 0) ballots.splice(i, 1)
    return [204, null]
  }
  if (route("GET", /^\/api\/members$/)) {
    const q = (query.get("q") ?? "").toLowerCase()
    const roleId = query.get("role") ?? ""
    const limit = Number(query.get("limit") ?? 50)
    const offset = Number(query.get("offset") ?? 0)
    const found = members.filter((x) =>
      (q === "" || x.username.includes(q) || x.display_name.toLowerCase().includes(q)) &&
      (roleId === "" || x.roles.some((r) => r.id === roleId || r.name.toLowerCase() === roleId.toLowerCase()))
    )
    return [200, { members: found.slice(offset, offset + limit).map(plain), total: found.length }]
  }
  if (route("GET", /^\/api\/members\/([^/]+)$/)) {
    const x = byId(m![1]!); if (x === undefined) throw notFound()
    const wins = awards.filter((a) => seasonOf(a).status === "published").filter((a) => {
      const r = resultsJson(a) as { winners?: Array<string> }
      return r.winners?.includes(x.id) === true
    })
    const nomsBy = new Map<number, number>()
    for (const n of nominations.filter((n) => n.nominee_id === x.id)) nomsBy.set(n.award_id, (nomsBy.get(n.award_id) ?? 0) + 1)
    return [200, {
      member: plain(x),
      stats: { nominations_received: nominations.filter((n) => n.nominee_id === x.id).length, awards_won: wins.length + (x.id === members[2]!.id ? 2 : 0), votes_cast: ballots.filter((b) => b.voter === x.id).length },
      wins: wins.map((a) => ({ award: awardJson(a), season: seasonJson(seasonOf(a)) })),
      nominations: [...nomsBy.entries()].map(([id, count]) => ({ award: awardJson(awards.find((a) => a.id === id)!), count }))
    }]
  }
  if (route("GET", /^\/api\/messages\/channels$/)) { requireUser(); return [200, { channels: messageChannels, archive: true, labels: ARCHIVE_LABELS }] }
  if (route("GET", /^\/api\/awards\/(\d+)\/suggestions$/)) {
    requireUser()
    const a = findAward(m![1]!)
    return [200, { messages: a.nominee_type === "message" ? suggestMessages(a.id) : [] }]
  }
  if (route("GET", /^\/api\/messages\/search$/)) {
    requireUser()
    const words = query.get("content") ?? ""
    await nap(300 + Math.random() * 900)
    if (/\bratelimit\b/i.test(words)) throw new HttpError(429, "rate_limited", "Discord is busy. Try again in 3 seconds.")
    if (/\bbreakit\b/i.test(words)) throw new HttpError(502, "unavailable", "Discord search failed: :timeout")
    return [200, searchMessages(query)]
  }
  if (route("GET", /^\/api\/unlock$/)) {
    requireUser()
    const season = seasons.find((s) => s.status === "voting") ?? null
    if (season === null) return [200, { required: false, unlocked: true, voted: 0, needed: 0, total: 0, season: null }]
    const ids = awards.filter((a) => a.season_id === season.id).map((a) => a.id)
    const voted = ballots.filter((b) => b.voter === me!.id && ids.includes(b.award_id)).length
    const needed = Math.ceil(ids.length * 0.75)
    const unlocked = voted >= needed || (me!.is_admin && process.env.MOCK_LOCKED !== "1")
    return [200, { required: true, unlocked, voted, needed, total: ids.length, season: { slug: season.slug, title: season.title, status: season.status } }]
  }
  if (route("GET", /^\/api\/who-said-it$/)) {
    requireUser()
    await nap(250)
    const seen = new Set((query.get("seen") ?? "").split(",").filter(Boolean))
    const lines = [
      "i would simply commit several war crimes for a good burrito",
      "if you vote for him you should be legally required to wear a cone",
      "be honest, who here has never thought about it",
      "I'm going to start a cult and none of you are invited",
      "genuinely the worst take ever posted in this server and I've read all of them"
    ]
    const left = lines.map((text, i) => ({ id: `wsi${i}`, text })).filter((x) => !seen.has(x.id))
    if (left.length === 0) return [200, { round: null }]
    const pick = left[0]!
    const people = members.filter((x) => x.id !== me!.id)
    const at = Number(pick.id.slice(3))
    const options = [0, 1, 2, 3].map((k) => people[(at * 3 + k) % people.length]!)
    const answer = options[(at + 1) % 4]!
    return [200, { round: { id: pick.id, text: pick.text, options: options.map((o) => ({ id: o.id, display_name: o.display_name, avatar_url: o.avatar_url })), token: `${pick.id}:${answer.id}` } }]
  }
  if (route("POST", /^\/api\/who-said-it\/guess$/)) {
    requireUser()
    await nap(150)
    const { token, pick } = body as { token: string; pick: string }
    const [id, answer] = token.split(":")
    return [200, { id, answer, correct: pick === answer }]
  }
  if (route("GET", /^\/api\/wrapped$/)) {
    requireUser()
    await nap(500)
    const people = members.filter((x) => x.id !== ME.id).slice(0, 8)
    const msgs = enrichMessages(messages.slice(0, 12).map((x) => x.id))
    const grid = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => Math.round((h >= 20 || h < 2 ? 60 : h > 9 ? 25 : 4) * (1 + ((d * 7 + h) % 5) / 4))))
    const sources = { reactions: { from: "2026-03-28T20:38:08Z", to: "2026-10-23T17:44:29Z" }, voice: { from: "2026-03-28T23:55:36Z", to: "2026-10-23T02:48:31Z" }, polls: { from: "2026-03-25T05:39:56Z", to: "2026-10-21T11:55:42Z" } }
    const labels = { shameful: 910, cancellable: 644, harassment: 388, racist: 140, violent: 151, homophobic: 120 }
    return [200, {
      year: 2026,
      years: [2026],
      members: Object.fromEntries([ME, ...people].map((x) => [x.id, x])),
      sources,
      me: {
        year: 2026, messages: 18240, words: 96110, active_days: 301, rank: 3, authors: 48, share: 0.11,
        first: msgs[0], busiest_day: { date: "2026-03-09", count: 288 }, streak: { from: "2026-02-02", to: "2026-07-14", days: 163 },
        heatmap: grid,
        channels: [{ id: "1", name: "general", count: 7100 }, { id: "2", name: "debate", count: 4300 }, { id: "3", name: "tech", count: 2900 }, { id: "4", name: "sports", count: 980 }, { id: "5", name: "random", count: 682 }],
        people: people.slice(0, 5).map((x, i) => ({ id: x.id, conversations: 1980 - i * 260 })),
        labels: { counts: labels, top: "shameful", rank: { label: "shameful", rank: 4, of: 38 }, worst: msgs[3] },
        vocabulary: { signature: ["zorp", "blimey", "heehee", "kerfuffle", "bonkers"].map((w, i) => ({ word: w, count: 60 - i * 9, lift: 12 - i })), emoji: [{ emoji: "😂", count: 131 }, { emoji: "🙃", count: 88 }, { emoji: "😍", count: 24 }], swears: 702 },
        reactions: { received: 2110, given: 1340, received_emoji: [{ emoji: "😂", count: 640 }], given_emoji: [{ emoji: "true", count: 390 }], fans: [{ id: people[1]!.id, count: 455 }], favorites: [{ id: people[2]!.id, count: 170 }], top: { message: msgs[1], count: 38 } },
        bot: {
          voice_minutes: 6120, voice_buddy: { id: people[0]!.id, minutes: 3990 },
          starboard: { entries: 96, best_count: 33, best: msgs[2] },
          polls: { voted: 71, created: 22, archetype: "swing", twin: { id: people[3]!.id, affinity: 1, shared: 6 }, rival: { id: people[4]!.id, affinity: -0.43, shared: 7 } },
          markets: { profit: 940.5, trades: 52, created: 11 },
          casino: { games: 29, wins: 9, net: -48200, best_streak: 2, favorite: "blackjack" }
        }
      },
      server: {
        year: 2026, messages: 164800, authors: 48,
        posters: [ME, ...people].map((x, i) => ({ id: x.id, count: 21400 - i * 2100 })),
        months: [14100, 15020, 17300, 16110, 15400, 13900, 11800, 12100, 10900, 12600, 15800, 9780],
        busiest_day: { date: "2026-03-09", count: 1320 }, heatmap: grid,
        channels: [{ id: "1", name: "debate", count: 52100 }, { id: "2", name: "general", count: 49800 }, { id: "3", name: "tech", count: 12400 }],
        reacted: msgs.slice(4, 7).map((m, i) => ({ message: m, count: 51 - i * 6 })),
        labels: { ...labels, sexist: 900, ableist: 610 },
        most_cancellable: people.slice(0, 3).map((x, i) => ({ id: x.id, count: 644 - i * 120 })),
        emoji: [{ emoji: "😂", count: 4100 }, { emoji: "true", count: 3900 }, { emoji: "❤️", count: 3600 }, { emoji: "🔥", count: 1200 }]
      }
    }]
  }
  if (route("POST", /^\/api\/messages\/enrich$/)) {
    requireUser()
    await nap(400 + Math.random() * 600)
    return [200, { messages: enrichMessages((body as { ids?: Array<string> }).ids ?? []) }]
  }
  if (route("POST", /^\/api\/messages\/rerank$/)) {
    requireUser()
    const { query: text, messages: list } = body as { query?: string; messages?: Array<{ id: string; content?: string }> }
    await nap(500 + Math.random() * 1200)
    if (/\bslowdown\b/i.test(text ?? "")) throw new HttpError(429, "rate_limited", "Reranking is busy right now.")
    if (/\bnosort\b/i.test(text ?? "")) throw new HttpError(502, "unavailable", "Reranking failed (500).")
    return [200, { order: rerankMessages(text ?? "", list ?? []) }]
  }
  if (route("GET", /^\/api\/roles$/)) {
    return [200, { roles: roles.map((r) => ({ ...r, member_count: members.filter((x) => x.roles.some((y) => y.id === r.id)).length })) }]
  }
  if (route("GET", /^\/api\/insights$/)) {
    requireUser()
    const sid = query.get("season_id")
    return [200, insights(sid === null ? null : Number(sid))]
  }

  // Admin
  if (path.startsWith("/api/admin")) {
    requireUser()
    if (!me!.is_admin) throw new HttpError(403, "forbidden", "Admins only.")
  }
  if (route("POST", /^\/api\/admin\/seasons$/)) {
    const s: Season = { ...seasons[0]!, id: seasonSeq++, ...(body as Partial<Season>) } as Season
    seasons.push(s)
    return [200, { season: seasonJson(s) }]
  }
  if (route("PATCH", /^\/api\/admin\/seasons\/(\d+)$/)) {
    const s = seasons.find((x) => x.id === Number(m![1])); if (s === undefined) throw notFound()
    Object.assign(s, body)
    return [200, { season: seasonJson(s) }]
  }
  if (route("DELETE", /^\/api\/admin\/seasons\/(\d+)$/)) {
    const i = seasons.findIndex((x) => x.id === Number(m![1])); if (i >= 0) seasons.splice(i, 1)
    return [204, null]
  }
  if (route("POST", /^\/api\/admin\/seasons\/(\d+)\/awards$/)) {
    const sid = Number(m![1])
    const a = {
      ...awards[0]!, id: Math.max(...awards.map((x) => x.id)) + 1, season_id: sid, fixed: [], tiers: DEFAULT_TIERS,
      position: awards.filter((x) => x.season_id === sid).length, ...(body as Partial<Award>)
    } as Award
    awards.push(a)
    return [200, { award: awardJson(a) }]
  }
  if (route("POST", /^\/api\/admin\/seasons\/(\d+)\/awards\/order$/)) {
    const order = Array.isArray(body["ids"]) ? body["ids"] as Array<number> : []
    order.forEach((id, i) => { const a = awards.find((x) => x.id === id); if (a !== undefined) a.position = i })
    return [204, null]
  }
  if (route("PATCH", /^\/api\/admin\/awards\/(\d+)$/)) {
    const a = findAward(m![1]!)
    if (typeof body["title"] === "string" && body["title"].trim() === "") throw new HttpError(422, "invalid", "An award needs a title.")
    Object.assign(a, body)
    return [200, { award: awardJson(a) }]
  }
  if (route("DELETE", /^\/api\/admin\/awards\/(\d+)$/)) {
    const i = awards.findIndex((x) => x.id === Number(m![1])); if (i >= 0) awards.splice(i, 1)
    return [204, null]
  }
  if (route("POST", /^\/api\/admin\/awards\/(\d+)\/nominees$/)) {
    const a = findAward(m![1]!)
    let id = typeof body["nominee_id"] === "string" ? body["nominee_id"] : null
    const linked = Array.isArray(body["member_ids"]) ? body["member_ids"].map(String) : []
    if (id === null && typeof body["message_id"] === "string") id = `entry:${messageEntry(body["message_id"]).id}`
    if (id === null && typeof body["text"] === "string") id = `entry:${addEntry(body["text"], plain(me!), linked).id}`
    if (id === null) throw new HttpError(422, "invalid", "Pick a member or write an entry.")
    if (!a.fixed.includes(id)) a.fixed.push(id)
    return [200, { nominee: nomineeJson(a, id) }]
  }
  if (route("DELETE", /^\/api\/admin\/awards\/(\d+)\/nominees\/(.+)$/)) {
    const a = findAward(m![1]!)
    const id = decodeURIComponent(m![2]!)
    a.fixed = a.fixed.filter((x) => x !== id)
    return [204, null]
  }
  if (route("PUT", /^\/api\/admin\/entries\/(\d+)\/members$/)) {
    const e = entries.find((x) => x.id === Number(m![1])); if (e === undefined) throw notFound()
    e.member_ids = Array.isArray(body["member_ids"]) ? [...new Set(body["member_ids"].map(String))].sort() : []
    return [200, { entry: entryJson(e.id) }]
  }
  if (route("DELETE", /^\/api\/admin\/entries\/(\d+)$/)) {
    const e = entries.find((x) => x.id === Number(m![1])); if (e === undefined) throw notFound()
    e.hidden = true
    return [204, null]
  }
  if (route("POST", /^\/api\/admin\/entries\/(\d+)\/restore$/)) {
    const e = entries.find((x) => x.id === Number(m![1])); if (e === undefined) throw notFound()
    e.hidden = false
    return [204, null]
  }
  if (route("GET", /^\/api\/admin\/awards\/(\d+)\/hidden_entries$/)) {
    const a = findAward(m![1]!)
    const ids = new Set([...a.fixed, ...nominations.filter((n) => n.award_id === a.id).map((n) => n.nominee_id),
      ...ballots.filter((b) => b.award_id === a.id).flatMap((b) => b.choices.map((c) => c.nominee_id ?? ""))])
    return [200, { entries: entries.filter((e) => e.hidden === true && ids.has(`entry:${e.id}`)).map((e) => entryJson(e.id)) }]
  }
  if (route("GET", /^\/api\/admin\/rules\/reference$/)) return [200, reference]
  if (route("POST", /^\/api\/admin\/rules\/test$/)) return [200, ruleTest(body)]
  if (route("GET", /^\/api\/admin\/rules$/)) {
    const sid = Number(query.get("season_id"))
    return [200, { rules: rules.filter((r) => r.season_id === sid).sort((x, y) => x.position - y.position) }]
  }
  const checkRule = (expression: unknown) => {
    try { parse(String(expression ?? "")) } catch (e) {
      if (e instanceof RuleError) throw new HttpError(422, "invalid", e.message, { position: e.position })
      throw e
    }
  }
  if (route("POST", /^\/api\/admin\/rules$/)) {
    checkRule(body["expression"])
    const r = { id: ruleSeq++, scope: "season", season_id: 3, award_id: null, kind: "voter", name: "New rule", expression: "", message: null, enabled: true, position: 99, ...body } as (typeof rules)[number]
    rules.push(r)
    return [200, { rule: r }]
  }
  if (route("PATCH", /^\/api\/admin\/rules\/(\d+)$/)) {
    const r = rules.find((x) => x.id === Number(m![1])); if (r === undefined) throw notFound()
    if ("expression" in body) checkRule(body["expression"])
    Object.assign(r, body)
    return [200, { rule: r }]
  }
  if (route("DELETE", /^\/api\/admin\/rules\/(\d+)$/)) {
    const i = rules.findIndex((x) => x.id === Number(m![1])); if (i >= 0) rules.splice(i, 1)
    return [204, null]
  }
  if (route("GET", /^\/api\/admin\/sync$/)) return [200, { runs: syncRuns }]
  if (route("POST", /^\/api\/admin\/sync$/)) {
    syncRuns.unshift({ id: syncRuns[0]!.id + 1, started_at: new Date().toISOString(), finished_at: null, status: "running", members_seen: 0, joins: 0, leaves: 0, changes: 0, error: null })
    const run = syncRuns[0]!
    setTimeout(() => Object.assign(run, { finished_at: new Date().toISOString(), status: "succeeded", members_seen: members.length, joins: 1, changes: 3 }), 2500)
    return [202, null]
  }
  if (route("GET", /^\/api\/admin\/datasets$/)) return [200, { datasets: datasets() }]
  if (route("GET", /^\/api\/admin\/export\/(\w+)\.(csv|ndjson)$/)) return [200, { __file: m![1], format: m![2] }]
  if (route("GET", /^\/api\/admin\/users$/)) {
    return [200, { users: members.filter((x) => x.logins > 0).map((x) => ({ ...plain(x), last_login_at: x.last_login_at, login_count: x.logins, is_admin: x.is_admin })) }]
  }
  throw notFound()
}

type Next = (error?: unknown) => void

/** Connect middleware for Vite's dev and preview servers. */
export const mockApi = () => async (req: IncomingMessage, res: ServerResponse, next: Next) => {
  const url = new URL(req.url ?? "/", "http://localhost")
  if (!url.pathname.startsWith("/api/") && !url.pathname.startsWith("/auth/")) return next()
  const method = req.method ?? "GET"
  await new Promise((r) => setTimeout(r, 120 + Math.random() * 180))
  try {
    const [status, payload] = await handle(method, url.pathname, url.searchParams, req)
    if (status === 302) { res.statusCode = 302; res.setHeader("location", String(payload)); res.end(); return }
    if (payload !== null && typeof payload === "object" && "__file" in payload) {
      const p = payload as { __file: string; format: string }
      res.setHeader("content-type", p.format === "csv" ? "text/csv" : "application/x-ndjson")
      res.setHeader("content-disposition", `attachment; filename="${p.__file}.${p.format}"`)
      res.end(p.format === "csv" ? "id,value\n1,example\n" : "{\"id\":1}\n")
      return
    }
    res.statusCode = status
    if (status === 204 || payload === null) { res.end(); return }
    res.setHeader("content-type", "application/json")
    res.end(JSON.stringify(payload))
  } catch (e) {
    const err = e instanceof HttpError ? e : new HttpError(500, "error", e instanceof Error ? e.message : String(e))
    res.statusCode = err.status
    res.setHeader("content-type", "application/json")
    res.end(JSON.stringify({ error: { code: err.code, message: err.message, ...(err.details === undefined ? {} : { details: err.details }) } }))
  }
}

export type { Member }
export const _unused = { iso }
