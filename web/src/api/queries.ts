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
  SyncTag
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
  ListUsers.layer
).pipe(Layer.provide(Api.layer))
