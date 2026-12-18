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

export const Method = Schema.Literals(["plurality", "star", "ranked", "approval", "score", "tier", "text"])
export type Method = typeof Method.Type

export const NomineeSource = Schema.Literals(["any_member", "nominations", "fixed", "open"])
export type NomineeSource = typeof NomineeSource.Type

export const RankedMode = Schema.Literals(["irv", "borda"])
export type RankedMode = typeof RankedMode.Type

export const NomineeType = Schema.Literals(["member", "entry", "mixed", "message"])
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

const opt = <S extends Schema.Top>(schema: S) => Schema.optional(Schema.NullOr(schema))

export const MessageAttachment = Schema.Struct({
  id: Schema.String,
  filename: Schema.String,
  url: Schema.String,
  proxy_url: opt(Schema.String),
  content_type: opt(Schema.String),
  width: opt(Schema.Number),
  height: opt(Schema.Number),
  size: opt(Schema.Number),
  description: opt(Schema.String),
  spoiler: opt(Schema.Boolean)
})
export type MessageAttachment = typeof MessageAttachment.Type

export const MessageEmbed = Schema.Struct({
  type: opt(Schema.String),
  url: opt(Schema.String),
  title: opt(Schema.String),
  description: opt(Schema.String),
  provider: opt(Schema.String),
  author: opt(Schema.String),
  color: opt(Schema.Number),
  image: opt(Schema.String),
  thumbnail: opt(Schema.String),
  video: opt(Schema.String),
  width: opt(Schema.Number),
  height: opt(Schema.Number)
})
export type MessageEmbed = typeof MessageEmbed.Type

/** A Discord message, as search returns it and a message nominee keeps it. */
export const DiscordMessage = Schema.Struct({
  id: Schema.String,
  channel_id: Schema.String,
  channel_name: opt(Schema.String),
  parent_id: opt(Schema.String),
  parent_name: opt(Schema.String),
  url: Schema.String,
  author: Schema.Struct({
    id: Schema.String,
    username: opt(Schema.String),
    display_name: opt(Schema.String),
    avatar_url: opt(Schema.String),
    bot: opt(Schema.Boolean),
    webhook: opt(Schema.Boolean),
    member: opt(Schema.Boolean)
  }),
  content: Schema.String,
  timestamp: Schema.String,
  edited_timestamp: opt(Schema.String),
  pinned: opt(Schema.Boolean),
  attachments: Schema.Array(MessageAttachment),
  embeds: Schema.Array(MessageEmbed),
  stickers: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, format: opt(Schema.Number) })),
  poll: opt(Schema.Struct({ question: opt(Schema.String), answers: Schema.Array(Schema.String) })),
  forwarded: Schema.Array(Schema.Struct({
    content: Schema.String,
    attachments: Schema.Array(MessageAttachment),
    embeds: Schema.Array(MessageEmbed)
  })),
  reply: opt(Schema.Struct({ id: opt(Schema.String), author: opt(Schema.String), content: opt(Schema.String) })),
  mentions: Schema.Record(Schema.String, Schema.String),
  roles: Schema.Record(Schema.String, Schema.Struct({ name: Schema.String, color: opt(Schema.String) })),
  channels: Schema.Record(Schema.String, Schema.String),
  deleted: opt(Schema.Boolean),
  labels: opt(Schema.Array(Schema.String)),
  label_scores: opt(Schema.Record(Schema.String, Schema.Number)),
  context: opt(Schema.String),
  archived: opt(Schema.Boolean)
})
export type DiscordMessage = typeof DiscordMessage.Type

export const MessageSearchResult = Schema.Struct({
  messages: Schema.Array(DiscordMessage),
  total: Schema.Number,
  offset: Schema.Number,
  page_size: Schema.Number,
  indexing: Schema.Boolean,
  retry_after: Schema.NullOr(Schema.Number),
  rerank: Schema.Boolean,
  source: opt(Schema.Literals(["archive", "discord"]))
})
export type MessageSearchResult = typeof MessageSearchResult.Type

/** A page of search results in order of how well each answers the search, best first. */
export const MessageRerank = Schema.Struct({
  order: Schema.Array(Schema.Struct({ id: Schema.String, score: Schema.NullOr(Schema.Number) }))
})
export type MessageRerank = typeof MessageRerank.Type

export const MessageChannel = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  type: Schema.String,
  category: Schema.NullOr(Schema.String),
  nsfw: Schema.Boolean
})
export type MessageChannel = typeof MessageChannel.Type

export const MessageChannels = Schema.Struct({
  channels: Schema.Array(MessageChannel),
  archive: opt(Schema.Boolean),
  labels: opt(Schema.Array(Schema.String))
})

/** Suggested messages for a message award. */
export const MessageSuggestions = Schema.Struct({ messages: Schema.Array(DiscordMessage) })

/** Filters for the message search, as the search sheet holds them. Lists go out comma-separated. */
export const MessageFilters = Schema.Struct({
  content: Schema.String,
  author_id: Schema.Array(Schema.String),
  mentions: Schema.Array(Schema.String),
  replied_to_user_id: Schema.Array(Schema.String),
  channel_id: Schema.Array(Schema.String),
  has: Schema.Array(Schema.String),
  embed_type: Schema.Array(Schema.String),
  author_type: Schema.Array(Schema.String),
  link_hostname: Schema.String,
  attachment_extension: Schema.String,
  attachment_filename: Schema.String,
  embed_provider: Schema.String,
  pinned: Schema.String,
  mention_everyone: Schema.String,
  include_nsfw: Schema.Boolean,
  after: Schema.String,
  before: Schema.String,
  sort: Schema.String,
  slop: Schema.String,
  labels: Schema.Array(Schema.String),
  not_author_id: Schema.Array(Schema.String),
  length: Schema.String,
  time_of_day: Schema.Array(Schema.String),
  match: Schema.String
})
export type MessageFilters = typeof MessageFilters.Type

export const EMPTY_FILTERS: MessageFilters = {
  content: "",
  author_id: [],
  mentions: [],
  replied_to_user_id: [],
  channel_id: [],
  has: [],
  embed_type: [],
  author_type: [],
  link_hostname: "",
  attachment_extension: "",
  attachment_filename: "",
  embed_provider: "",
  pinned: "",
  mention_everyone: "",
  include_nsfw: false,
  after: "",
  before: "",
  sort: "newest",
  slop: "",
  labels: [],
  not_author_id: [],
  length: "",
  time_of_day: [],
  match: ""
}

export const Entry = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  created_by: Schema.NullOr(Member),
  created_at: Schema.NullOr(Schema.String),
  /** The members a write-in is about, like the two people in a relationship. */
  members: Schema.optional(Schema.Array(Member)),
  /** Set when the entry is a Discord message. */
  message: opt(DiscordMessage)
})
export type Entry = typeof Entry.Type

export const HiddenEntries = Schema.Struct({ entries: Schema.Array(Entry) })


export const Choice = Schema.Struct({
  nominee_id: opt(Schema.String),
  rank: opt(Schema.Number),
  score: opt(Schema.Number),
  tier: opt(Schema.String),
  text: opt(Schema.String),
  message_id: opt(Schema.String),
  channel_id: opt(Schema.String)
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
  search_description: opt(Schema.String),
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
  eliminated: Schema.Array(Schema.String),
  no_preference: opt(Schema.Number)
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

const WrappedCount = Schema.Struct({ id: Schema.String, count: Schema.Number })
const WrappedEmoji = Schema.Struct({ emoji: Schema.String, count: Schema.Number, url: opt(Schema.String) })
const WrappedChannel = Schema.Struct({ id: Schema.String, name: Schema.String, count: Schema.Number })
const WrappedDay = Schema.Struct({ date: Schema.String, count: Schema.Number })
const WrappedPeer = Schema.Struct({ id: Schema.String, affinity: Schema.Number, shared: Schema.Number })
const WrappedNight = Schema.Struct({
  message: opt(DiscordMessage),
  messages: Schema.Number,
  people: Schema.Number,
  from: Iso,
  to: Iso
})
const WrappedEras = Schema.Struct({
  channels: Schema.Array(WrappedChannel),
  months: Schema.Array(Schema.Struct({
    month: Schema.Number,
    count: Schema.Number,
    mix: Schema.Array(Schema.Number),
    home: opt(Schema.Struct({ id: Schema.String, name: Schema.String })),
    words: Schema.Array(Schema.String)
  }))
})
export type WrappedEras = typeof WrappedEras.Type

export const WrappedBot = Schema.Struct({
  voice_minutes: opt(Schema.Number),
  voice_buddy: opt(Schema.Struct({ id: Schema.String, minutes: Schema.Number })),
  starboard: opt(Schema.Struct({ entries: Schema.Number, best_count: opt(Schema.Number), best: opt(DiscordMessage) })),
  polls: opt(Schema.Struct({
    voted: opt(Schema.Number),
    created: opt(Schema.Number),
    archetype: opt(Schema.String),
    with_winner: opt(Schema.Number),
    twin: opt(WrappedPeer),
    rival: opt(WrappedPeer)
  })),
  markets: opt(Schema.Struct({ profit: opt(Schema.Number), trades: opt(Schema.Number), created: opt(Schema.Number) })),
  casino: opt(Schema.Struct({
    games: Schema.Number,
    wins: Schema.Number,
    net: Schema.Number,
    best_streak: opt(Schema.Number),
    favorite: opt(Schema.String)
  })),
  typing: opt(Schema.Struct({ started: Schema.Number, dropped: Schema.Number })),
  edits: opt(Schema.Number),
  deletes: opt(Schema.Number),
  listening: opt(Schema.Struct({
    plays: Schema.Number,
    minutes: Schema.Number,
    artist_count: Schema.Number,
    artists: Schema.Array(Schema.Struct({ name: Schema.String, plays: Schema.Number })),
    songs: Schema.Array(Schema.Struct({ name: Schema.String, artist: Schema.String, plays: Schema.Number }))
  })),
  activities: opt(Schema.Array(Schema.Struct({ name: Schema.String, minutes: Schema.Number })))
})
export type WrappedBot = typeof WrappedBot.Type

export const WrappedMe = Schema.Struct({
  year: Schema.Number,
  messages: Schema.Number,
  words: opt(Schema.Number),
  active_days: opt(Schema.Number),
  rank: opt(Schema.Number),
  authors: opt(Schema.Number),
  share: opt(Schema.Number),
  first: opt(DiscordMessage),
  busiest_day: opt(WrappedDay),
  streak: opt(Schema.Struct({ from: Schema.String, to: Schema.String, days: Schema.Number })),
  heatmap: opt(Schema.Array(Schema.Array(Schema.Number))),
  channels: opt(Schema.Array(WrappedChannel)),
  people: opt(Schema.Array(Schema.Struct({ id: Schema.String, conversations: Schema.Number }))),
  labels: opt(Schema.Struct({
    counts: Schema.Record(Schema.String, Schema.Number),
    top: opt(Schema.String),
    rank: opt(Schema.Struct({ label: Schema.String, rank: Schema.Number, of: Schema.Number })),
    worst: opt(DiscordMessage)
  })),
  vocabulary: opt(Schema.Struct({
    signature: Schema.Array(Schema.Struct({ word: Schema.String, count: Schema.Number, lift: Schema.Number })),
    emoji: Schema.Array(WrappedEmoji),
    swears: Schema.Number
  })),
  reactions: opt(Schema.Struct({
    received: Schema.Number,
    given: Schema.Number,
    received_emoji: Schema.Array(WrappedEmoji),
    given_emoji: Schema.Array(WrappedEmoji),
    fans: Schema.Array(WrappedCount),
    favorites: Schema.Array(WrappedCount),
    top: opt(Schema.Struct({ message: DiscordMessage, count: Schema.Number }))
  })),
  daily: opt(Schema.Array(Schema.Number)),
  eras: opt(WrappedEras),
  replies: opt(Schema.Struct({
    sent: Schema.Number,
    received: Schema.Number,
    seconds: opt(Schema.Number),
    people: Schema.Array(Schema.Struct({ id: Schema.String, to: Schema.Number, from: Schema.Number })),
    top: opt(Schema.Struct({ message: opt(DiscordMessage), count: Schema.Number }))
  })),
  sparks: opt(Schema.Struct({
    opened: Schema.Number,
    closed: Schema.Number,
    rank: opt(Schema.Number),
    of: Schema.Number,
    quiet_minutes: Schema.Number,
    best: opt(WrappedNight)
  })),
  twin: opt(Schema.Struct({
    id: Schema.String,
    match: Schema.Number,
    far: opt(Schema.Struct({ id: Schema.String, match: Schema.Number })),
    around: Schema.Array(Schema.Struct({ id: Schema.String, match: Schema.Number, angle: Schema.Number })),
    of: Schema.Number,
    own: opt(DiscordMessage)
  })),
  bot: opt(WrappedBot)
})
export type WrappedMe = typeof WrappedMe.Type

export const WrappedServer = Schema.Struct({
  year: Schema.Number,
  messages: Schema.Number,
  authors: Schema.Number,
  posters: Schema.Array(WrappedCount),
  months: Schema.Array(Schema.Number),
  busiest_day: opt(WrappedDay),
  heatmap: Schema.Array(Schema.Array(Schema.Number)),
  channels: Schema.Array(WrappedChannel),
  reacted: Schema.Array(Schema.Struct({ message: DiscordMessage, count: Schema.Number })),
  labels: Schema.Record(Schema.String, Schema.Number),
  most_cancellable: Schema.Array(WrappedCount),
  emoji: Schema.Array(WrappedEmoji),
  daily: opt(Schema.Array(Schema.Number)),
  eras: opt(WrappedEras),
  nights: opt(Schema.Array(WrappedNight)),
  conversations: opt(Schema.Number),
  openers: opt(Schema.Array(WrappedCount)),
  closers: opt(Schema.Array(WrappedCount)),
  quiet_minutes: opt(Schema.Number),
  voices: opt(Schema.Struct({
    people: Schema.Array(Schema.Struct({ id: Schema.String, x: Schema.Number, y: Schema.Number, count: Schema.Number })),
    pair: Schema.Struct({ a: Schema.String, b: Schema.String, match: Schema.Number })
  })),
  replies: opt(Schema.Struct({
    total: Schema.Number,
    people: Schema.Array(WrappedCount),
    links: Schema.Array(Schema.Struct({
      a: Schema.String,
      b: Schema.String,
      ab: Schema.Number,
      ba: Schema.Number,
      count: Schema.Number
    }))
  })),
  soundtrack: opt(Schema.Struct({
    listeners: Schema.Number,
    plays: Schema.Number,
    artists: Schema.Array(Schema.Struct({ name: Schema.String, listeners: Schema.Number, plays: Schema.Number })),
    songs: Schema.Array(Schema.Struct({
      name: Schema.String,
      artist: Schema.String,
      listeners: Schema.Number,
      plays: Schema.Number
    }))
  })),
  activities: opt(Schema.Array(Schema.Struct({ name: Schema.String, players: Schema.Number, minutes: Schema.Number })))
})
export type WrappedServer = typeof WrappedServer.Type

export const Wrapped = Schema.Struct({
  year: Schema.NullOr(Schema.Number),
  years: Schema.Array(Schema.Number),
  me: Schema.NullOr(WrappedMe),
  server: Schema.NullOr(WrappedServer),
  members: Schema.Record(Schema.String, Member),
  sources: Schema.Record(Schema.String, Schema.Struct({ from: NullableIso, to: NullableIso }))
})
export type Wrapped = typeof Wrapped.Type

/** The title a model wrote for my year, and the line under it. Null when there isn't one. */
export const WrappedTitle = Schema.Struct({
  title: Schema.NullOr(Schema.Struct({ title: Schema.String, line: Schema.String }))
})
export type WrappedTitle = typeof WrappedTitle.Type
export const Unlock = Schema.Struct({
  required: Schema.Boolean,
  unlocked: Schema.Boolean,
  voted: Schema.Number,
  needed: Schema.Number,
  total: Schema.Number,
  season: Schema.NullOr(Schema.Struct({ slug: Schema.String, title: Schema.String, status: Schema.String }))
})
export type Unlock = typeof Unlock.Type

export const WhoSaidItOption = Schema.Struct({
  id: Schema.String,
  display_name: Schema.String,
  avatar_url: Schema.NullOr(Schema.String)
})
export type WhoSaidItOption = typeof WhoSaidItOption.Type

export const WhoSaidItRound = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  options: Schema.Array(WhoSaidItOption),
  token: Schema.String
})
export type WhoSaidItRound = typeof WhoSaidItRound.Type

export const WhoSaidItGuess = Schema.Struct({ id: Schema.String, answer: Schema.String, correct: Schema.Boolean })
export type WhoSaidItGuess = typeof WhoSaidItGuess.Type
