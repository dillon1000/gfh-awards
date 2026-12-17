import { GetMe, ListSeasons } from "#api/queries"
import type { Season } from "#domain/Api"
import { statusLabel, statusTone } from "#domain/awards"
import { AppRoute } from "#routes"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { PageFailure, PageSkeleton } from "../components/common.ts"
import { summary } from "../components/markdown.ts"
import { SeasonHero } from "../components/SeasonHero.ts"
import { Badge } from "../ui/Badge.ts"
import { LinkButton } from "../ui/Button.ts"
import { plural } from "../ui/format.ts"
import { Meta } from "../ui/Meta.ts"
import { Empty, Page, SectionTitle } from "../ui/Page.ts"

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" })

const featured = (seasons: ReadonlyArray<Season>): Season | null =>
  seasons.find((s) => s.status === "voting") ??
    seasons.find((s) => s.status === "nominating") ??
    seasons.find((s) => s.status === "closed") ??
    seasons.find((s) => s.status === "published") ??
    null

export const HomePage = Html.component({
  name: "HomePage",
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    me: { query: GetMe, args: () => ({}) },
    seasons: { query: ListSeasons, args: () => ({}) }
  }
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title("Seasons")],
  view: (h) =>
    AsyncResult.match(h.queries.seasons, {
      onInitial: () => PageSkeleton(h),
      onFailure: (failure) => PageFailure(h, failure),
      onSuccess: ({ value: { seasons } }) => {
        const current = featured(seasons)
        const isAdmin = AsyncResult.isSuccess(h.queries.me) && h.queries.me.value.user?.is_admin === true
        return Page(h).children(
          h.div.class("app-home-head").children(
            h.p.class("app-eyebrow").children("god forsaken heIIhoIe"),
            h.h1.class("ui-page-title").children("The GFH Awards")
          ),
          current === null
            ? Empty(h, {
              emoji: "🏆",
              title: "No season yet",
              description: "When the admins open a season, it shows up here.",
              action: isAdmin ? [LinkButton(h, AppRoute.Admin.href(), { variant: "primary" }).children("Create a season")] : []
            })
            : SeasonHero(h, { key: current.slug, props: { season: current } }),
          seasons.length > 0 && SectionTitle(h, "All seasons", [h.span.class("app-count").children(plural(seasons.length, "season"))]),
          h.div.class("app-season-grid").children(
            seasons.map((season) =>
              h.a.key(season.slug).class("app-season-card").attrs({
                href: AppRoute.Season.href({ params: { slug: season.slug } }),
                "data-track": "season-card"
              }).children(
                h.div.class("app-season-card-top").children(
                  h.span.class("app-season-emoji").attr("aria-hidden", "true").children(season.banner_emoji ?? "🏆"),
                  Badge(h, { tone: statusTone(season.status) }).children(statusLabel[season.status])
                ),
                h.h3.class("app-season-title").children(season.title),
                season.description !== null && h.p.class("app-season-desc").children(summary(season.description, 110)),
                h.div.class("app-season-meta").children(
                  Meta(h, [
                    plural(season.stats.awards, "award"),
                    plural(season.stats.ballots, "ballot"),
                    season.voting_close_at !== null && dateFormat.format(new Date(season.voting_close_at))
                  ])
                )
              )
            )
          )
        )
      }
    })
})
