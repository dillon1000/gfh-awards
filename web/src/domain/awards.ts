import {
  type Award,
  DEFAULT_TIERS,
  type Entry,
  type Member,
  type Method,
  type NomineeType,
  type RankedMode,
  type SeasonStatus,
  type Tier
} from "./Api.ts"

export const tiersOf = (award: Award): ReadonlyArray<Tier> =>
  award.tiers !== undefined && award.tiers !== null && award.tiers.length > 0 ? award.tiers : DEFAULT_TIERS

export const rankedModeOf = (award: Award): RankedMode => award.ranked_mode ?? "irv"

export const nomineeTypeOf = (award: Award): NomineeType => award.nominee_type ?? "member"

export const textMaxOf = (award: Award): number => award.text_max_length ?? 200

export const methodLabel = (method: Method, mode: RankedMode = "irv"): string => {
  switch (method) {
    case "plurality":
      return "Pick one"
    case "approval":
      return "Approval"
    case "star":
      return "STAR"
    case "ranked":
      return mode === "borda" ? "Ranked choice · Borda" : "Ranked choice"
    case "score":
      return "Score"
    case "tier":
      return "Tier list"
    case "text":
      return "Free text"
  }
}

export const methodHelp = (award: Award): string => {
  switch (award.method) {
    case "plurality":
      return "Pick one nominee."
    case "approval":
      return `Pick up to ${award.max_choices} you'd be happy to see win.`
    case "ranked":
      return rankedModeOf(award) === "borda"
        ? `Rank up to ${award.max_choices}. Higher places earn more points.`
        : `Rank up to ${award.max_choices}. If your pick drops out, your vote moves to your next one.`
    case "star":
      return `Give each nominee 0 to ${award.score_max} stars. The two with the most stars go to a runoff, where your ballot backs whichever of them you starred higher.`
    case "score":
      return `Score each nominee from 1 to ${award.score_max}. Leave out anyone you don't want to score.`
    case "tier":
      return "Drag nominees into tiers. You don't have to place everyone."
    case "text":
      return `Write up to ${award.max_choices} answer${award.max_choices === 1 ? "" : "s"}.`
  }
}

export const statusLabel: Record<SeasonStatus, string> = {
  draft: "Draft",
  nominating: "Nominations open",
  voting: "Voting open",
  closed: "Voting closed",
  published: "Results out"
}

export const statusTone = (status: SeasonStatus) =>
  status === "voting" ? "green" as const
  : status === "nominating" ? "accent" as const
  : status === "published" ? "yellow" as const
  : "neutral" as const

/** What a nominee or a standing points at: a member or a write-in entry. */
export interface Subject {
  readonly id: string
  readonly kind: "member" | "entry"
  readonly member: Member | null
  readonly entry: Entry | null
}

export const subjectName = (subject: Subject): string =>
  subject.member !== null
    ? subject.member.display_name
    : subject.entry?.message !== null && subject.entry?.message !== undefined
    ? `${subject.entry.message.author.display_name ?? subject.entry.message.author.username ?? "Someone"}'s message`
    : subject.entry !== null
    ? subject.entry.text
    : subject.id

export const entryIdOf = (nomineeId: string): number | null => {
  const m = /^entry:(\d+)$/.exec(nomineeId)
  return m === null ? null : Number(m[1])
}

export const memberName = (member: Member) => member.display_name || member.username

export const person = (member: Member) => ({ id: member.id, name: memberName(member), image: member.avatar_url })

export interface Phase {
  readonly key: "nominating" | "voting" | "results"
  readonly label: string
  readonly start: string | null
  readonly end: string | null
}

export const phases = (season: {
  readonly nominations_open_at: string | null
  readonly nominations_close_at: string | null
  readonly voting_open_at: string | null
  readonly voting_close_at: string | null
}): ReadonlyArray<Phase> => [
  { key: "nominating", label: "Nominations", start: season.nominations_open_at, end: season.nominations_close_at },
  { key: "voting", label: "Voting", start: season.voting_open_at, end: season.voting_close_at },
  { key: "results", label: "Results", start: season.voting_close_at, end: null }
]

/** The next scheduled change of phase after `now`, for the countdown. */
export const nextChange = (season: {
  readonly nominations_open_at: string | null
  readonly nominations_close_at: string | null
  readonly voting_open_at: string | null
  readonly voting_close_at: string | null
}, now: number): { readonly label: string; readonly at: string } | null => {
  const marks: Array<{ label: string; at: string | null }> = [
    { label: "Nominations open", at: season.nominations_open_at },
    { label: "Nominations close", at: season.nominations_close_at },
    { label: "Voting opens", at: season.voting_open_at },
    { label: "Voting closes", at: season.voting_close_at }
  ]
  const next = marks
    .filter((mark): mark is { label: string; at: string } => mark.at !== null && new Date(mark.at).getTime() > now)
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())[0]
  return next ?? null
}

export const countdown = (at: string, now: number): string => {
  let ms = Math.max(0, new Date(at).getTime() - now)
  const d = Math.floor(ms / 86_400_000)
  ms -= d * 86_400_000
  const hh = Math.floor(ms / 3_600_000)
  ms -= hh * 3_600_000
  const mm = Math.floor(ms / 60_000)
  ms -= mm * 60_000
  const ss = Math.floor(ms / 1000)
  const pad = (n: number) => String(n).padStart(2, "0")
  return d > 0 ? `${d}d ${pad(hh)}h ${pad(mm)}m` : `${pad(hh)}:${pad(mm)}:${pad(ss)}`
}
