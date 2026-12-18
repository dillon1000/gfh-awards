import {
  ApiError,
  AwardsTag,
  Choice,
  MembersTag,
  MeTag,
  ResultsTag,
  RulesTag,
  SeasonsTag,
  SyncTag,
  WhoSaidItGuess
} from "#domain/Api"
import { Effect, Layer, Schema } from "effect"
import { Command } from "effect/ui"
import { Api } from "./Api.ts"

/** Saves my ballot for one award, replacing any earlier one. */
export class CastBallot extends Command.Service<CastBallot>()("gfh/CastBallot", {
  args: { awardId: Schema.Number, choices: Schema.Array(Choice) },
  success: Schema.Void,
  error: ApiError,
  invalidates: () => [AwardsTag, ResultsTag, SeasonsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ awardId, choices }) =>
      api.request("PUT", `/api/awards/${awardId}/ballot`, null, { choices }).pipe(Effect.asVoid)
  }))
}

export class ClearBallot extends Command.Service<ClearBallot>()("gfh/ClearBallot", {
  args: { awardId: Schema.Number },
  success: Schema.Void,
  error: ApiError,
  invalidates: () => [AwardsTag, ResultsTag, SeasonsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ awardId }) => api.request("DELETE", `/api/awards/${awardId}/ballot`, null)
  }))
}

/** Nominates a member, writes in an entry with `text`, or nominates a Discord `message`. */
export class Nominate extends Command.Service<Nominate>()("gfh/Nominate", {
  args: {
    awardId: Schema.Number,
    nomineeId: Schema.NullOr(Schema.String),
    text: Schema.NullOr(Schema.String),
    memberIds: Schema.optional(Schema.Array(Schema.String)),
    message: Schema.optional(Schema.Struct({ id: Schema.String, channel_id: Schema.String })),
    reason: Schema.String
  },
  success: Schema.Void,
  error: ApiError,
  invalidates: () => [AwardsTag, SeasonsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ awardId, nomineeId, text, memberIds, message, reason }) =>
      api.request("POST", `/api/awards/${awardId}/nominations`, null, {
        ...(nomineeId === null ? {} : { nominee_id: nomineeId }),
        ...(message === undefined ? {} : { message_id: message.id, channel_id: message.channel_id }),
        ...(text === null ? {} : { text }),
        ...(memberIds === undefined || memberIds.length === 0 ? {} : { member_ids: memberIds }),
        reason
      }).pipe(Effect.asVoid)
  }))
}

export class WithdrawNomination extends Command.Service<WithdrawNomination>()("gfh/WithdrawNomination", {
  args: { awardId: Schema.Number, nomineeId: Schema.String },
  success: Schema.Void,
  error: ApiError,
  invalidates: () => [AwardsTag, SeasonsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ awardId, nomineeId }) =>
      api.request("DELETE", `/api/awards/${awardId}/nominations/${encodeURIComponent(nomineeId)}`, null)
  }))
}

export const Touches = Schema.Literals(["me", "seasons", "awards", "results", "members", "rules", "sync"])
export type Touches = typeof Touches.Type

const tagOf = {
  me: MeTag,
  seasons: SeasonsTag,
  awards: AwardsTag,
  results: ResultsTag,
  members: MembersTag,
  rules: RulesTag,
  sync: SyncTag
} as const

/**
 * An admin write: one request to `/api/admin/...`, refreshing what it touches. The admin pages make
 * many small writes that differ only in path and body, so they share this one Command.
 */
export class AdminWrite extends Command.Service<AdminWrite>()("gfh/AdminWrite", {
  args: {
    method: Schema.Literals(["POST", "PATCH", "PUT", "DELETE"]),
    path: Schema.String,
    body: Schema.optional(Schema.Unknown),
    touches: Schema.Array(Touches)
  },
  success: Schema.Void,
  error: ApiError,
  invalidates: ({ touches }) => touches.map((t) => tagOf[t])
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ method, path, body }) =>
      api.request(method, path, null, body)
  }))
}

/** Checks my Who said it guess. The server holds the answer until I pick. */
export class GuessWhoSaidIt extends Command.Service<GuessWhoSaidIt>()("gfh/GuessWhoSaidIt", {
  args: { token: Schema.String, pick: Schema.String },
  success: WhoSaidItGuess,
  error: ApiError,
  invalidates: () => []
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ token, pick }) => api.request("POST", "/api/who-said-it/guess", WhoSaidItGuess, { token, pick })
  }))
}

export const CommandsLayer = Layer.mergeAll(
  GuessWhoSaidIt.layer,
  CastBallot.layer,
  ClearBallot.layer,
  Nominate.layer,
  WithdrawNomination.layer,
  AdminWrite.layer
).pipe(Layer.provide(Api.layer))
