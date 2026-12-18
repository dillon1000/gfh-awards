import { Effect, Schema } from "effect"
import { Route } from "effect/ui"

export const AdminTab = Schema.Literals(["seasons", "awards", "rules", "data", "users"])
export type AdminTab = typeof AdminTab.Type

export const AppRoute = Route.union({
  Home: Route.make("/"),
  Season: Route.make("/s/:slug", { params: { slug: Schema.String } }),
  SeasonResults: Route.make("/s/:slug/results", { params: { slug: Schema.String } }),
  Award: Route.make("/s/:slug/a/:award", { params: { slug: Schema.String, award: Schema.String } }),
  AwardById: Route.make("/awards/:id", { params: { id: Schema.String } }),
  Members: Route.make("/members", {
    search: {
      q: Schema.optional(Schema.String),
      role: Schema.optional(Schema.String)
    }
  }),
  Member: Route.make("/members/:id", { params: { id: Schema.String } }),
  Insights: Route.make("/insights", {
    search: { season: Schema.optional(Schema.String) }
  }),
  Wrapped: Route.make("/wrapped", {
    search: { view: Schema.optional(Schema.String) }
  }),
  WhoSaidIt: Route.make("/who-said-it"),
  Admin: Route.make("/admin", {
    search: {
      tab: AdminTab.pipe(Schema.withDecodingDefaultKey(Effect.succeed("seasons" as const))),
      season: Schema.optional(Schema.String)
    }
  }),
  NotFound: Route.make("/*")
})
export type AppRoute = typeof AppRoute.Type

/** The award id from an `/s/:slug/a/:award` segment, which may be `12` or `12-funniest`. */
export const awardIdOf = (segment: string): number | null => {
  const match = /^(\d+)/.exec(segment)
  return match === null ? null : Number(match[1])
}

export const awardHref = (slug: string, award: { readonly id: number; readonly slug: string }) =>
  AppRoute.Award.href({ params: { slug, award: `${award.id}-${award.slug}` } })
