import { Api } from "#api/Api"
import { Effect, Layer } from "effect"
import { Command } from "effect/ui"

/** Ends the session, then reloads on the home page so every query starts logged out. */
export class LogOut extends Command.Service<LogOut>()("gfh/LogOut", {}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () =>
      api.request("POST", "/auth/logout", null).pipe(
        Effect.ignore,
        Effect.andThen(Effect.sync(() => location.assign("/")))
      )
  })).pipe(Layer.provide(Api.layer))
}
