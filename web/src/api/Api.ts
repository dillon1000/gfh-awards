import { ApiError } from "#domain/Api"
import { Context, Effect, Layer, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

let csrfToken: string | null = null

export const rememberCsrf = (token: string) => {
  csrfToken = token
}

const ErrorBody = Schema.Struct({
  error: Schema.Struct({
    code: Schema.String,
    message: Schema.String,
    details: Schema.optional(Schema.Unknown)
  })
})

const positionOf = (details: unknown): number | null => {
  if (typeof details !== "object" || details === null) return null
  const position = (details as Record<string, unknown>)["position"]
  return typeof position === "number" ? position : null
}

const failure = (status: number, body: unknown): ApiError => {
  const decoded = Schema.decodeUnknownOption(ErrorBody)(body)
  if (decoded._tag === "Some") {
    const { code, message, details } = decoded.value.error
    return new ApiError({ status, code, message, position: positionOf(details) })
  }
  return new ApiError({
    status,
    code: status === 404 ? "not_found" : status === 401 ? "unauthorized" : "error",
    message: status === 0 ? "Couldn't reach the server." : `The server answered ${status}.`,
    position: null
  })
}

/** All HTTP to the Phoenix API goes through this service. */
export class Api extends Context.Service<Api, {
  readonly request: <A>(
    method: Method,
    path: string,
    schema: Schema.ConstraintDecoder<A> | null,
    body?: unknown
  ) => Effect.Effect<A, ApiError>
}>()("gfh/Api") {
  static readonly layer = Layer.effect(
    Api,
    Effect.gen(function*() {
      const client = yield* HttpClient.HttpClient

      const token = Effect.suspend(() =>
        csrfToken !== null
          ? Effect.succeed(csrfToken)
          : client.get("/api/me").pipe(
            Effect.flatMap((response) => response.json),
            Effect.map((json) => {
              const value = (json as { csrf_token?: unknown } | null)?.csrf_token
              if (typeof value === "string") csrfToken = value
              return csrfToken ?? ""
            }),
            Effect.orElseSucceed(() => "")
          )
      )

      const request = <A>(
        method: Method,
        path: string,
        schema: Schema.ConstraintDecoder<A> | null,
        body?: unknown
      ): Effect.Effect<A, ApiError> =>
        Effect.gen(function*() {
          let req = HttpClientRequest.make(method)(path).pipe(
            HttpClientRequest.setHeader("accept", "application/json")
          )
          if (method !== "GET") {
            req = HttpClientRequest.setHeader(req, "x-csrf-token", yield* token)
          }
          if (body !== undefined) req = HttpClientRequest.bodyJsonUnsafe(req, body)
          const response = yield* client.execute(req).pipe(
            Effect.mapError(() => failure(0, null))
          )
          if (response.status === 204 || response.status === 202) {
            return schema === null ? (undefined as A) : yield* Effect.fail(failure(response.status, null))
          }
          const json = yield* response.json.pipe(Effect.orElseSucceed(() => null))
          if (response.status >= 400) return yield* Effect.fail(failure(response.status, json))
          if (schema === null) return undefined as A
          return yield* Schema.decodeUnknownEffect(schema)(json).pipe(
            Effect.mapError((error) =>
              new ApiError({ status: response.status, code: "decode", message: String(error.message ?? error), position: null })
            )
          ) as Effect.Effect<A, ApiError>
        })

      return Api.of({ request })
    })
  )
}
