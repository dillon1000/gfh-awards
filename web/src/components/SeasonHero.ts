import { GetMe, GetSeason } from "#api/queries"
import type { Season } from "#domain/Api"
import { countdown, nextChange, statusLabel, statusTone } from "#domain/awards"
import { AppRoute } from "#routes"
import { Clock, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Badge } from "../ui/Badge.ts"
import { LinkButton } from "../ui/Button.ts"
import { plural } from "../ui/format.ts"
import { Icon } from "../ui/Icon.ts"
import { Meta } from "../ui/Meta.ts"
import { Skeleton } from "../ui/Skeleton.ts"
import { LoginButton } from "./common.ts"
import { summary } from "./markdown.ts"

const SeasonHeroMessage = UiSchema.TaggedEnum({ Ticked: { now: Schema.Number } })

/** The season that's on now: its phase, a countdown to the next change, and how far I've got. */
export const SeasonHero = Html.component({
  name: "SeasonHero",
  props: Schema.Struct({ season: Schema.Any }),
  model: Schema.Struct({ now: Schema.Number }),
  message: SeasonHeroMessage,
  queries: {
    me: { query: GetMe, args: () => ({}) },
    detail: { query: GetSeason, args: ({ props }) => ({ slug: (props.season as Season).slug }) }
  }
}).make({
  init: () => ({ now: Date.now() }),
  update: (_, { now }) => ({ now }),
  subscriptions: () => [
    Subscription.make(
      "clock",
      Stream.tick("1 second").pipe(
        Stream.mapEffect(() => Clock.currentTimeMillis),
        Stream.map((now) => SeasonHeroMessage.Ticked({ now }))
      )
    )
  ],
  view: (h, model) => {
    const season = h.props.season as Season
    const me = AsyncResult.isSuccess(h.queries.me) ? h.queries.me.value : null
    const user = me?.user ?? null
    const next = nextChange(season, model.now)
    const href = AppRoute.Season.href({ params: { slug: season.slug } })
    const detail = AsyncResult.isSuccess(h.queries.detail) ? h.queries.detail.value : null
    const voting = season.status === "voting"
    const nominating = season.status === "nominating"
    const progress = (() => {
      if (detail === null || user === null) return null
      const awards = detail.awards
      if (voting) {
        const done = awards.filter((a) => a.me?.ballot !== null && a.me?.ballot !== undefined).length
        const open = awards.filter((a) => a.me?.can_vote === true || (a.me?.ballot ?? null) !== null).length
        return { done, total: awards.length, open, verb: "voted in" }
      }
      if (nominating) {
        const done = awards.filter((a) => (a.me?.my_nominations.length ?? 0) > 0).length
        return { done, total: awards.filter((a) => a.nominee_source === "nominations").length || awards.length, open: awards.length, verb: "nominated in" }
      }
      return null
    })()
    return h.section.class("app-hero").children(
      h.div.class("app-hero-glow").attr("aria-hidden", "true"),
      h.div.class("app-hero-main").children(
        h.div.class("app-hero-emoji").attr("aria-hidden", "true").children(season.banner_emoji ?? "🏆"),
        h.div.class("app-hero-text").children(
          h.div.class("app-hero-badges").children(
            Badge(h, { tone: statusTone(season.status) }).children(
              (voting || nominating) && h.span.class("app-live-dot").attr("aria-hidden", "true"),
              statusLabel[season.status]
            ),
            Meta(h, [
              plural(season.stats.awards, "award"),
              plural(season.stats.voters, "voter"),
              plural(season.stats.ballots, "ballot")
            ])
          ),
          h.h1.class("app-hero-title").children(season.title),
          season.description !== null && h.p.class("app-hero-description").children(summary(season.description, 220))
        )
      ),
      h.div.class("app-hero-side").children(
        next !== null &&
          h.div.class("app-countdown").attr("aria-live", "off").children(
            h.span.class("app-countdown-label").children(next.label, " in"),
            h.span.class("app-countdown-value").children(countdown(next.at, model.now))
          ),
        progress !== null
          ? h.div.class("app-progress").children(
            h.div.class("app-progress-text").children(
              h.span(`You've ${progress.verb} `),
              h.strong(`${progress.done}/${progress.total}`),
              h.span(" awards")
            ),
            h.div.class("app-progress-track").attrs({
              role: "progressbar",
              "aria-valuemin": "0",
              "aria-valuemax": String(progress.total),
              "aria-valuenow": String(progress.done),
              "aria-label": "Your progress"
            }).children(
              h.span.class("app-progress-fill").style({ width: `${progress.total === 0 ? 0 : (progress.done / progress.total) * 100}%` })
            )
          )
          : user !== null && detail === null && (voting || nominating)
          ? Skeleton(h, { width: 200, height: 12 })
          : null,
        h.div.class("app-hero-actions").children(
          user === null && me !== null && (voting || nominating)
            ? LoginButton(h, voting ? "Log in to vote" : "Log in to nominate")
            : LinkButton(h, href, { variant: "primary" }).attr("data-track", "hero-cta").children(
              voting ? "Vote now" : nominating ? "Nominate" : season.status === "published" ? "See the season" : "Open season",
              Icon(h, "arrow-up-right", { size: 14, weight: "bold" })
            ),
          (season.status === "published" || season.status === "closed" || season.results_visibility === "live") &&
            LinkButton(h, AppRoute.SeasonResults.href({ params: { slug: season.slug } }), { variant: "secondary" })
              .children("Results")
        )
      )
    )
  }
})

export const loading = <M>(h: Html.H<M>) =>
  h.section.class("app-hero").attr("aria-busy", "true").children(
    h.div.class("app-hero-main").children(
      Skeleton(h, { width: 64, height: 64, radius: 18 }),
      h.div.class("app-hero-text").children(
        Skeleton(h, { width: 120, height: 20, radius: 6 }),
        Skeleton(h, { width: 280, height: 28, radius: 8 }),
        Skeleton(h, { width: "80%", height: 12 })
      )
    )
  )
