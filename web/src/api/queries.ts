import {
  AdminUser,
  ApiError,
  AwardDetail,
  AwardsTag,
  Dataset,
  Insights,
  Me,
  MemberList,
  MemberProfile,
  MembersTag,
  MeTag,
  Results,
  ResultsTag,
  RoleSummary,
  Rule,
  RuleKind,
  RuleReference,
  RulesTag,
  RuleTest,
  Season,
  SeasonDetail,
  SeasonsTag,
  SyncRun,
  SyncTag,
  MessageChannels,
  MessageFilters,
  MessageSearchResult,
  MessageRerank,
  MessageSuggestions,
  DiscordMessage,
  HiddenEntries,
  WrappedTitle,
  Unlock,
  WhoSaidItRound,
  Wrapped
} from "#domain/Api"
import { Effect, Layer, Schema } from "effect"
import { Query } from "effect/ui"
import { Api, rememberCsrf } from "./Api.ts"

const enc = encodeURIComponent

const query = (params: Record<string, string | number | null | undefined>) => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") search.set(key, String(value))
  }
  const text = search.toString()
  return text === "" ? "" : `?${text}`
}

export class GetMe extends Query.Service<GetMe>()("gfh/GetMe", {
  success: Me,
  error: ApiError,
  staleTime: "5 minutes",
  tags: [MeTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () =>
      api.request("GET", "/api/me", Me).pipe(Effect.tap((me) => Effect.sync(() => rememberCsrf(me.csrf_token))))
  }))
}

export class ListSeasons extends Query.Service<ListSeasons>()("gfh/ListSeasons", {
  success: Schema.Struct({ seasons: Schema.Array(Season) }),
  error: ApiError,
  staleTime: "30 seconds",
  tags: [SeasonsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () => api.request("GET", "/api/seasons", ListSeasons.success)
  }))
}

export class GetSeason extends Query.Service<GetSeason>()("gfh/GetSeason", {
  args: { slug: Schema.String },
  success: SeasonDetail,
  error: ApiError,
  staleTime: "15 seconds",
  tags: [SeasonsTag, AwardsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ slug }) => api.request("GET", `/api/seasons/${enc(slug)}`, SeasonDetail)
  }))
}

export class GetAward extends Query.Service<GetAward>()("gfh/GetAward", {
  args: { id: Schema.Number },
  success: AwardDetail,
  error: ApiError,
  staleTime: "10 seconds",
  tags: [AwardsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id }) => api.request("GET", `/api/awards/${id}`, AwardDetail)
  }))
}

/** An award's hidden write-ins and messages, for admins to restore. */
export class ListHiddenEntries extends Query.Service<ListHiddenEntries>()("gfh/ListHiddenEntries", {
  args: { awardId: Schema.Number },
  success: HiddenEntries,
  error: ApiError,
  staleTime: "10 seconds",
  tags: [AwardsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ awardId }) => api.request("GET", `/api/admin/awards/${awardId}/hidden_entries`, HiddenEntries)
  }))
}

export class GetAwardResults extends Query.Service<GetAwardResults>()("gfh/GetAwardResults", {
  args: { id: Schema.Number },
  success: Results,
  error: ApiError,
  staleTime: "10 seconds",
  tags: [ResultsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id }) => api.request("GET", `/api/awards/${id}/results`, Results)
  }))
}

export class GetSeasonResults extends Query.Service<GetSeasonResults>()("gfh/GetSeasonResults", {
  args: { slug: Schema.String },
  success: Schema.Struct({ results: Schema.Array(Results) }),
  error: ApiError,
  staleTime: "15 seconds",
  tags: [ResultsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ slug }) => api.request("GET", `/api/seasons/${enc(slug)}/results`, GetSeasonResults.success)
  }))
}

export class ListMembers extends Query.Service<ListMembers>()("gfh/ListMembers", {
  args: { q: Schema.String, role: Schema.String, limit: Schema.Number, offset: Schema.Number },
  success: MemberList,
  error: ApiError,
  staleTime: "1 minute",
  tags: [MembersTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ q, role, limit, offset }) =>
      api.request("GET", `/api/members${query({ q, role, limit, offset })}`, MemberList)
  }))
}

export class GetMember extends Query.Service<GetMember>()("gfh/GetMember", {
  args: { id: Schema.String },
  success: MemberProfile,
  error: ApiError,
  staleTime: "1 minute",
  tags: [MembersTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id }) => api.request("GET", `/api/members/${enc(id)}`, MemberProfile)
  }))
}

export class ListRoles extends Query.Service<ListRoles>()("gfh/ListRoles", {
  success: Schema.Struct({ roles: Schema.Array(RoleSummary) }),
  error: ApiError,
  staleTime: "5 minutes",
  tags: [MembersTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () => api.request("GET", "/api/roles", ListRoles.success)
  }))
}

export class GetInsights extends Query.Service<GetInsights>()("gfh/GetInsights", {
  args: { seasonId: Schema.NullOr(Schema.Number) },
  success: Insights,
  error: ApiError,
  staleTime: "1 minute",
  tags: [ResultsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ seasonId }) => api.request("GET", `/api/insights${query({ season_id: seasonId })}`, Insights)
  }))
}

export class ListRules extends Query.Service<ListRules>()("gfh/ListRules", {
  args: { seasonId: Schema.Number },
  success: Schema.Struct({ rules: Schema.Array(Rule) }),
  error: ApiError,
  staleTime: "10 seconds",
  tags: [RulesTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ seasonId }) => api.request("GET", `/api/admin/rules${query({ season_id: seasonId })}`, ListRules.success)
  }))
}

export class GetRuleReference extends Query.Service<GetRuleReference>()("gfh/GetRuleReference", {
  success: RuleReference,
  error: ApiError,
  staleTime: "1 hour"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () => api.request("GET", "/api/admin/rules/reference", RuleReference)
  }))
}

export class TestRule extends Query.Service<TestRule>()("gfh/TestRule", {
  args: {
    kind: RuleKind,
    expression: Schema.String,
    awardId: Schema.NullOr(Schema.Number),
    seasonId: Schema.Number,
    voterId: Schema.NullOr(Schema.String)
  },
  success: RuleTest,
  error: ApiError,
  staleTime: "30 seconds",
  tags: [RulesTag, MembersTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ kind, expression, awardId, seasonId, voterId }) =>
      api.request("POST", "/api/admin/rules/test", RuleTest, {
        kind,
        expression,
        award_id: awardId,
        season_id: seasonId,
        voter_id: voterId
      })
  }))
}

export class ListSyncRuns extends Query.Service<ListSyncRuns>()("gfh/ListSyncRuns", {
  success: Schema.Struct({ runs: Schema.Array(SyncRun) }),
  error: ApiError,
  staleTime: "5 seconds",
  tags: [SyncTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () => api.request("GET", "/api/admin/sync", ListSyncRuns.success)
  }))
}

export class ListDatasets extends Query.Service<ListDatasets>()("gfh/ListDatasets", {
  success: Schema.Struct({ datasets: Schema.Array(Dataset) }),
  error: ApiError,
  staleTime: "30 seconds",
  tags: [SyncTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () => api.request("GET", "/api/admin/datasets", ListDatasets.success)
  }))
}

export class ListUsers extends Query.Service<ListUsers>()("gfh/ListUsers", {
  success: Schema.Struct({ users: Schema.Array(AdminUser) }),
  error: ApiError,
  staleTime: "30 seconds",
  tags: [MembersTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () => api.request("GET", "/api/admin/users", ListUsers.success)
  }))
}

const messageQuery = (f: MessageFilters, offset: number) => {
  const join = (list: ReadonlyArray<string>) => list.join(",")
  const sort = f.sort === "oldest"
    ? { sort_by: "timestamp", sort_order: "asc" }
    : f.sort === "relevance"
    ? { sort_by: "relevance", sort_order: null }
    : { sort_by: "timestamp", sort_order: "desc" }
  return query({
    content: f.content.trim(),
    author_id: join(f.author_id),
    mentions: join(f.mentions),
    replied_to_user_id: join(f.replied_to_user_id),
    channel_id: join(f.channel_id),
    has: join(f.has),
    embed_type: join(f.embed_type),
    author_type: join(f.author_type),
    link_hostname: f.link_hostname,
    attachment_extension: f.attachment_extension,
    attachment_filename: f.attachment_filename,
    embed_provider: f.embed_provider,
    pinned: f.pinned,
    mention_everyone: f.mention_everyone,
    include_nsfw: f.include_nsfw ? "true" : null,
    after: f.after,
    before: f.before,
    slop: f.slop,
    labels: join(f.labels),
    not_author_id: join(f.not_author_id),
    length: f.length,
    time_of_day: join(f.time_of_day),
    match: f.match,
    ...sort,
    offset: offset === 0 ? null : offset
  })
}

/** Searches the server's messages, in the channels I can read. */
export class SearchMessages extends Query.Service<SearchMessages>()("gfh/SearchMessages", {
  args: { filters: MessageFilters, offset: Schema.Number, attempt: Schema.Number },
  success: MessageSearchResult,
  error: ApiError,
  staleTime: "1 minute"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ filters, offset }) => api.request("GET", `/api/messages/search${messageQuery(filters, offset)}`, MessageSearchResult)
  }))
}

/** Puts a page of search results in order of how well each answers the search. */
export class RerankMessages extends Query.Service<RerankMessages>()("gfh/RerankMessages", {
  args: { query: Schema.String, messages: Schema.Array(DiscordMessage) },
  success: MessageRerank,
  error: ApiError,
  staleTime: "10 minutes"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ query, messages }) => api.request("POST", "/api/messages/rerank", MessageRerank, { query, messages })
  }))
}

/** The full Discord messages behind archive results, with attachments, stickers and replies. */
export class EnrichMessages extends Query.Service<EnrichMessages>()("gfh/EnrichMessages", {
  args: { ids: Schema.Array(Schema.String) },
  success: MessageSuggestions,
  error: ApiError,
  staleTime: "10 minutes"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ ids }) => api.request("POST", "/api/messages/enrich", MessageSuggestions, { ids })
  }))
}

/** How close I am to opening Wrapped and Who said it, which take most of this season's votes. */
export class GetUnlock extends Query.Service<GetUnlock>()("gfh/GetUnlock", {
  args: {},
  success: Unlock,
  error: ApiError,
  staleTime: "1 minute",
  tags: [AwardsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () => api.request("GET", "/api/unlock", Unlock)
  }))
}

/** Round `n` of Who said it, skipping messages I've already seen. Rounds don't refresh on their own. */
export class GetWhoSaidIt extends Query.Service<GetWhoSaidIt>()("gfh/GetWhoSaidIt", {
  args: { n: Schema.Number, seen: Schema.Array(Schema.String) },
  success: Schema.Struct({ round: Schema.NullOr(WhoSaidItRound) }),
  error: ApiError,
  staleTime: "1 hour"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ seen }) =>
      api.request("GET", `/api/who-said-it${query({ seen: seen.join(",") })}`, Schema.Struct({ round: Schema.NullOr(WhoSaidItRound) }))
  }))
}

/** My year on the server and the server's year, from the channels I can read. */
export class GetWrapped extends Query.Service<GetWrapped>()("gfh/GetWrapped", {
  args: { year: Schema.NullOr(Schema.Number) },
  success: Wrapped,
  error: ApiError,
  staleTime: "10 minutes"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ year }) => api.request("GET", `/api/wrapped${year === null ? "" : `?year=${year}`}`, Wrapped)
  }))
}

/** The title written for my year. Slow the first time, while the model writes it; kept after that. */
export class GetWrappedTitle extends Query.Service<GetWrappedTitle>()("gfh/GetWrappedTitle", {
  args: {},
  success: WrappedTitle,
  error: ApiError,
  staleTime: "1 hour"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () => api.request("GET", "/api/wrapped/title", WrappedTitle)
  }))
}

/** Suggested messages for a message award, from channels I can read. */
export class GetSuggestions extends Query.Service<GetSuggestions>()("gfh/GetSuggestions", {
  args: { awardId: Schema.Number },
  success: MessageSuggestions,
  error: ApiError,
  staleTime: "1 minute",
  tags: [AwardsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ awardId }) => api.request("GET", `/api/awards/${awardId}/suggestions`, MessageSuggestions)
  }))
}

/** The text channels I can read, for the search's channel filter. */
export class ListMessageChannels extends Query.Service<ListMessageChannels>()("gfh/ListMessageChannels", {
  success: MessageChannels,
  error: ApiError,
  staleTime: "5 minutes"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () => api.request("GET", "/api/messages/channels", MessageChannels)
  }))
}

/** Every query the app reads, over the HTTP `Api`. */
export const QueriesLayer = Layer.mergeAll(
  GetMe.layer,
  ListSeasons.layer,
  GetSeason.layer,
  GetAward.layer,
  GetAwardResults.layer,
  GetSeasonResults.layer,
  ListMembers.layer,
  GetMember.layer,
  ListRoles.layer,
  GetInsights.layer,
  ListRules.layer,
  GetRuleReference.layer,
  TestRule.layer,
  ListSyncRuns.layer,
  ListDatasets.layer,
  ListUsers.layer,
  SearchMessages.layer,
  RerankMessages.layer,
  EnrichMessages.layer,
  GetWrapped.layer,
  GetWrappedTitle.layer,
  GetUnlock.layer,
  GetWhoSaidIt.layer,
  GetSuggestions.layer,
  ListHiddenEntries.layer,
  ListMessageChannels.layer
).pipe(Layer.provide(Api.layer))
