import { Schema } from "effect"
import { Query } from "effect/ui"

const Iso = Schema.String
const NullableIso = Schema.NullOr(Schema.String)

export const Role = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  color: Schema.NullOr(Schema.String)
})
export type Role = typeof Role.Type

export const Member = Schema.Struct({
  id: Schema.String,
  username: Schema.String,
  display_name: Schema.String,
  avatar_url: Schema.NullOr(Schema.String),
  roles: Schema.Array(Role),
  joined_at: NullableIso,
  is_bot: Schema.Boolean,
  in_guild: Schema.Boolean
})
export type Member = typeof Member.Type

export const User = Schema.Struct({
  ...Member.fields,
  is_admin: Schema.Boolean,
  is_member: Schema.Boolean
})
export type User = typeof User.Type

export const Guild = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  icon_url: Schema.NullOr(Schema.String)
})
export type Guild = typeof Guild.Type

export const Me = Schema.Struct({
  user: Schema.NullOr(User),
  csrf_token: Schema.String,
  guild: Schema.NullOr(Guild)
})
export type Me = typeof Me.Type

export const RuleKind = Schema.Literals(["voter", "nominee", "weight"])
export type RuleKind = typeof RuleKind.Type

export const Rule = Schema.Struct({
  id: Schema.Number,
  scope: Schema.Literals(["season", "award"]),
  season_id: Schema.Number,
  award_id: Schema.NullOr(Schema.Number),
  kind: RuleKind,
  name: Schema.String,
  expression: Schema.String,
  message: Schema.NullOr(Schema.String),
  enabled: Schema.Boolean,
  position: Schema.Number
})
export type Rule = typeof Rule.Type

export const SeasonStatus = Schema.Literals(["draft", "nominating", "voting", "closed", "published"])
export type SeasonStatus = typeof SeasonStatus.Type

export const ResultsVisibility = Schema.Literals(["live", "after_close", "published"])
export type ResultsVisibility = typeof ResultsVisibility.Type

export const SeasonStats = Schema.Struct({
  awards: Schema.Number,
  voters: Schema.Number,
  ballots: Schema.Number,
  nominations: Schema.Number
})

export const Season = Schema.Struct({
  id: Schema.Number,
  slug: Schema.String,
  title: Schema.String,
  description: Schema.NullOr(Schema.String),
  status: SeasonStatus,
  nominations_open_at: NullableIso,
  nominations_close_at: NullableIso,
  voting_open_at: NullableIso,
  voting_close_at: NullableIso,
  results_visibility: ResultsVisibility,
  banner_emoji: Schema.NullOr(Schema.String),
  stats: SeasonStats
})
export type Season = typeof Season.Type

export const Method = Schema.Literals(["plurality", "ranked", "approval", "score", "tier", "text"])
export type Method = typeof Method.Type

export const NomineeSource = Schema.Literals(["any_member", "nominations", "fixed", "open"])
export type NomineeSource = typeof NomineeSource.Type

export const RankedMode = Schema.Literals(["irv", "borda"])
export type RankedMode = typeof RankedMode.Type

export const NomineeType = Schema.Literals(["member", "entry", "mixed"])
export type NomineeType = typeof NomineeType.Type

export const Tier = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  points: Schema.Number,
  color: Schema.String
})
export type Tier = typeof Tier.Type

export const DEFAULT_TIERS: ReadonlyArray<Tier> = [
  { key: "S", label: "S", points: 5, color: "#ff7f7f" },
  { key: "A", label: "A", points: 4, color: "#ffbf7f" },
  { key: "B", label: "B", points: 3, color: "#ffdf7f" },
  { key: "C", label: "C", points: 2, color: "#ffff7f" },
  { key: "D", label: "D", points: 1, color: "#bfff7f" },
  { key: "F", label: "F", points: 0, color: "#7fbfff" }
]

export const Entry = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  created_by: Schema.NullOr(Member),
  created_at: Schema.NullOr(Schema.String),
  /** The members a write-in is about, like the two people in a relationship. */
  members: Schema.optional(Schema.Array(Member))
})
export type Entry = typeof Entry.Type

const opt = <S extends Schema.Top>(schema: S) => Schema.optional(Schema.NullOr(schema))

export const Choice = Schema.Struct({
  nominee_id: opt(Schema.String),
  rank: opt(Schema.Number),
  score: opt(Schema.Number),
  tier: opt(Schema.String),
  text: opt(Schema.String)
})
export type Choice = typeof Choice.Type

export const Ballot = Schema.Struct({
  award_id: Schema.Number,
  choices: Schema.Array(Choice),
  weight: Schema.Number,
  updated_at: Iso
})
export type Ballot = typeof Ballot.Type

export const AwardMe = Schema.Struct({
  can_vote: Schema.Boolean,
  can_nominate: Schema.Boolean,
  reasons: Schema.Array(Schema.String),
  weight: Schema.Number,
  ballot: Schema.NullOr(Ballot),
  my_nominations: Schema.Array(Schema.String)
})
export type AwardMe = typeof AwardMe.Type

export const Award = Schema.Struct({
  id: Schema.Number,
  season_id: Schema.Number,
  slug: Schema.String,
  title: Schema.String,
  description: Schema.NullOr(Schema.String),
  emoji: Schema.NullOr(Schema.String),
  position: Schema.Number,
  method: Method,
  ranked_mode: opt(RankedMode),
  max_choices: Schema.Number,
  score_max: Schema.Number,
  tiers: opt(Schema.Array(Tier)),
  text_max_length: opt(Schema.Number),
  nominee_type: opt(NomineeType),
  nominee_source: NomineeSource,
  min_nominations: Schema.Number,
  nominations_per_voter: Schema.Number,
  allow_self_vote: Schema.Boolean,
  allow_self_nomination: Schema.Boolean,
  stats: Schema.Struct({ nominees: Schema.Number, ballots: Schema.Number, nominations: Schema.Number }),
  me: Schema.optional(Schema.NullOr(AwardMe))
})
export type Award = typeof Award.Type

export const NominationReason = Schema.Struct({
  by: Member,
  text: Schema.String,
  at: Iso
})

export const Nominee = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(["member", "entry"]),
  member: Schema.NullOr(Member),
  entry: Schema.NullOr(Entry),
  nominations: Schema.Number,
  eligible: Schema.Boolean,
  ineligible_reason: Schema.NullOr(Schema.String),
  reasons: Schema.Array(NominationReason)
})
export type Nominee = typeof Nominee.Type

export const Standing = Schema.Struct({
  nominee_id: Schema.String,
  kind: Schema.Literals(["member", "entry"]),
  member: Schema.NullOr(Member),
  entry: Schema.NullOr(Entry),
  points: Schema.Number,
  votes: Schema.Number,
  share: Schema.Number,
  rank: Schema.Number,
  tiers: opt(Schema.Record(Schema.String, Schema.Number)),
  average_tier: opt(Schema.String)
})
export type Standing = typeof Standing.Type

export const Round = Schema.Struct({
  round: Schema.Number,
  tallies: Schema.Array(Schema.Struct({ nominee_id: Schema.String, points: Schema.Number })),
  eliminated: Schema.Array(Schema.String)
})
export type Round = typeof Round.Type

export const Answer = Schema.Struct({
  text: Schema.String,
  variants: Schema.Array(Schema.String),
  count: Schema.Number,
  points: Schema.Number,
  share: Schema.Number,
  rank: Schema.Number
})
export type Answer = typeof Answer.Type

export const VisibleResults = Schema.Struct({
  award_id: Schema.Number,
  method: Method,
  visible: Schema.Literal(true),
  /** Only admins can see these yet: members get them when `reveal` happens. */
  admin_only: Schema.optional(Schema.Boolean),
  reveal: Schema.optional(Schema.NullOr(Schema.String)),
  total_ballots: Schema.Number,
  total_weight: Schema.Number,
  standings: Schema.Array(Standing),
  winners: Schema.Array(Schema.String),
  rounds: Schema.Array(Round),
  answers: Schema.optional(Schema.Array(Answer))
})
export type VisibleResults = typeof VisibleResults.Type

export const HiddenResults = Schema.Struct({
  award_id: Schema.Number,
  visible: Schema.Literal(false),
  reveal: Schema.optional(Schema.NullOr(Schema.String))
})
export type HiddenResults = typeof HiddenResults.Type

export const Results = Schema.Union([VisibleResults, HiddenResults])
export type Results = typeof Results.Type

export const SeasonDetail = Schema.Struct({
  season: Season,
  awards: Schema.Array(Award),
  rules: Schema.Array(Rule)
})
export type SeasonDetail = typeof SeasonDetail.Type

export const AwardDetail = Schema.Struct({
  award: Award,
  season: Season,
  nominees: Schema.Array(Nominee),
  rules: Schema.Array(Rule)
})
export type AwardDetail = typeof AwardDetail.Type

export const MemberList = Schema.Struct({ members: Schema.Array(Member), total: Schema.Number })
export type MemberList = typeof MemberList.Type

export const MemberProfile = Schema.Struct({
  member: Member,
  stats: Schema.Struct({
    nominations_received: Schema.Number,
    awards_won: Schema.Number,
    votes_cast: Schema.Number
  }),
  wins: Schema.Array(Schema.Struct({ award: Award, season: Season })),
  nominations: Schema.Array(Schema.Struct({ award: Award, count: Schema.Number }))
})
export type MemberProfile = typeof MemberProfile.Type

export const RoleSummary = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  color: Schema.NullOr(Schema.String),
  position: Schema.Number,
  member_count: Schema.Number
})
export type RoleSummary = typeof RoleSummary.Type

export const Insights = Schema.Struct({
  turnout: Schema.Struct({ eligible: Schema.Number, voted: Schema.Number }),
  ballots_over_time: Schema.Array(Schema.Struct({ date: Schema.String, count: Schema.Number })),
  activity_heatmap: Schema.Array(Schema.Array(Schema.Number)),
  top_nominees: Schema.Array(Schema.Struct({ member: Member, nominations: Schema.Number })),
  top_voters: Schema.Array(Schema.Struct({ member: Member, ballots: Schema.Number })),
  award_participation: Schema.Array(Schema.Struct({
    award_id: Schema.Number,
    title: Schema.String,
    emoji: Schema.NullOr(Schema.String),
    ballots: Schema.Number
  })),
  voting_blocs: Schema.Array(Schema.Struct({
    a: Member,
    b: Member,
    similarity: Schema.Number,
    shared_awards: Schema.Number
  })),
  member_growth: Schema.Array(Schema.Struct({ month: Schema.String, joins: Schema.Number, total: Schema.Number })),
  role_distribution: Schema.Array(Schema.Struct({ role: Role, members: Schema.Number }))
})
export type Insights = typeof Insights.Type

export const ReferenceVariable = Schema.Struct({ name: Schema.String, type: Schema.String, doc: Schema.String })
export const ReferenceFunction = Schema.Struct({ name: Schema.String, signature: Schema.String, doc: Schema.String })
export const ReferenceExample = Schema.Struct({ kind: Schema.String, expression: Schema.String, doc: Schema.String })
export const RuleReference = Schema.Struct({
  variables: Schema.Array(ReferenceVariable),
  functions: Schema.Array(ReferenceFunction),
  examples: Schema.Array(ReferenceExample)
})
export type RuleReference = typeof RuleReference.Type

export const RuleError = Schema.Struct({ message: Schema.String, position: Schema.NullOr(Schema.Number) })
export type RuleError = typeof RuleError.Type

export const RuleTestResult = Schema.Struct({
  member: Member,
  value: Schema.Unknown,
  passed: Schema.Boolean,
  error: Schema.NullOr(Schema.String)
})
export type RuleTestResult = typeof RuleTestResult.Type

export const RuleTest = Schema.Struct({
  ok: Schema.Boolean,
  error: Schema.NullOr(RuleError),
  summary: Schema.Struct({ evaluated: Schema.Number, passed: Schema.Number, failed: Schema.Number, errors: Schema.Number }),
  results: Schema.Array(RuleTestResult)
})
export type RuleTest = typeof RuleTest.Type

export const SyncRun = Schema.Struct({
  id: Schema.Number,
  started_at: Iso,
  finished_at: NullableIso,
  status: Schema.String,
  members_seen: Schema.Number,
  joins: Schema.Number,
  leaves: Schema.Number,
  changes: Schema.Number,
  error: Schema.NullOr(Schema.String)
})
export type SyncRun = typeof SyncRun.Type

export const Dataset = Schema.Struct({
  name: Schema.String,
  rows: Schema.Number,
  columns: Schema.Array(Schema.Struct({ name: Schema.String, type: Schema.String })),
  description: Schema.String
})
export type Dataset = typeof Dataset.Type

export const AdminUser = Schema.Struct({
  ...Member.fields,
  last_login_at: NullableIso,
  login_count: Schema.Number,
  is_admin: Schema.Boolean
})
export type AdminUser = typeof AdminUser.Type

export class ApiError extends Schema.TaggedError<ApiError>()("ApiError", {
  status: Schema.Number,
  code: Schema.String,
  message: Schema.String,
  position: Schema.NullOr(Schema.Number)
}) {}

export const MeTag = Query.Tag("me")
export const SeasonsTag = Query.Tag("seasons")
export const AwardsTag = Query.Tag("awards")
export const ResultsTag = Query.Tag("results")
export const MembersTag = Query.Tag("members")
export const RulesTag = Query.Tag("rules")
export const SyncTag = Query.Tag("sync")
