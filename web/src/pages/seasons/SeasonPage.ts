import { GetMe, GetSeason } from "#api/queries"
import type { Award, Season } from "#domain/Api"
import { methodLabel, phases, rankedModeOf, statusLabel, statusTone } from "#domain/awards"
import { AppRoute, awardHref } from "#routes"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { PageFailure, PageSkeleton } from "../../components/common.ts"
import { Markdown } from "../../components/markdown.ts"
import { SeasonHero } from "../../components/SeasonHero.ts"
import { Badge, Status } from "../../ui/Badge.ts"
import { plural } from "../../ui/format.ts"
import { Icon } from "../../ui/Icon.ts"
import { Meta } from "../../ui/Meta.ts"
import { Box, Crumbs, Empty, Page, SectionTitle } from "../../ui/Page.ts"
import "./season.css"

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" })
const day = (at: string | null) => (at === null ? "TBD" : dateFormat.format(new Date(at)))

const myState = (award: Award, season: Season): { tone: "green" | "accent" | "neutral" | "yellow"; label: string } | null => {
  const me = award.me ?? null
  if (me === null) return null
  if (season.status === "voting") {
    if (me.ballot !== null) return { tone: "green", label: "Voted" }
    if (!me.can_vote && me.can_nominate) {
      return me.my_nominations.length > 0
        ? { tone: "green", label: `Nominated ${me.my_nominations.length}` }
        : { tone: "accent", label: "Nominate" }
    }
    return me.can_vote ? { tone: "accent", label: "Not voted yet" } : { tone: "neutral", label: "Can't vote" }
  }
  if (season.status === "nominating") {
    if (me.my_nominations.length > 0) return { tone: "green", label: `Nominated ${me.my_nominations.length}` }
    return me.can_nominate ? { tone: "accent", label: "Open" } : null
  }
  return null
}

const Timeline = <M>(h: Html.H<M>, season: Season) => {
  const now = Date.now()
  const current = season.status === "nominating" ? "nominating" : season.status === "voting" ? "voting" : season.status === "closed" || season.status === "published" ? "results" : null
  return h.ol.class("app-timeline").attr("aria-label", "Timeline").children(
    phases(season).map((phase) => {
      const done = phase.end !== null && new Date(phase.end).getTime() < now && phase.key !== current
      return h.li.key(phase.key).class("app-timeline-step").attrs({
        "data-current": phase.key === current ? "" : undefined,
        "data-done": done ? "" : undefined
      }).children(
        h.span.class("app-timeline-dot").children(done ? Icon(h, "check", { size: 10, weight: "bold" }) : null),
        h.span.class("app-timeline-label").children(phase.label),
        h.span.class("app-timeline-date").children(
          phase.key === "results"
            ? season.results_visibility === "live" ? "Live while voting" : season.status === "published" ? "Out now" : `After ${day(phase.start)}`
            : `${day(phase.start)} – ${day(phase.end)}`
        )
      )
    })
  )
}

export const SeasonPage = Html.component({
  name: "SeasonPage",
  props: Schema.Struct({ slug: Schema.String }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    me: { query: GetMe, args: () => ({}) },
    season: { query: GetSeason, args: ({ props }) => ({ slug: props.slug }) }
  }
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: ({ queries }) => [Head.title(AsyncResult.isSuccess(queries.season) ? queries.season.value.season.title : "Season")],
  view: (h) =>
    AsyncResult.match(h.queries.season, {
      onInitial: () => PageSkeleton(h),
      onFailure: (failure) => PageFailure(h, failure),
      onSuccess: ({ value: { season, awards, rules } }) => {
        const sorted = [...awards].sort((a, b) => a.position - b.position)
        return Page(h).children(
          h.div.class("app-award-top").children(Crumbs(h, [{ label: "Seasons", href: AppRoute.Home.href() }], season.title)),
          SeasonHero(h, { key: `hero-${season.slug}`, props: { season } }),
          Timeline(h, season),
          SectionTitle(h, "Awards", [h.span.class("app-count").children(plural(sorted.length, "award"))]),
          sorted.length === 0
            ? Empty(h, { emoji: "🏷️", title: "No awards yet", description: "The admins haven't added any awards to this season." })
            : h.div.class("app-award-cards").children(
              sorted.map((award) => {
                const state = myState(award, season)
                return h.a.key(String(award.id)).class("app-award-card").attrs({
                  href: awardHref(season.slug, award),
                  "data-track": "award-card"
                }).children(
                  h.div.class("app-award-card-top").children(
                    h.span.class("app-award-card-emoji").attr("aria-hidden", "true").children(award.emoji ?? "🏆"),
                    state !== null && Status(h, state.tone, state.label)
                  ),
                  h.h3.class("app-award-card-title").children(award.title),
                  h.div.class("app-award-card-meta").children(
                    Meta(h, [
                      methodLabel(award.method, rankedModeOf(award)),
                      season.status === "nominating" ? plural(award.stats.nominations, "nomination") : plural(award.stats.nominees, "nominee")
                    ])
                  )
                )
              })
            ),
          h.div.class("app-season-lower").children(
            season.description !== null &&
              Box(h, { title: "About this season" }).children(h.div.class("app-box-pad").children(Markdown(h, season.description))),
            rules.length > 0 &&
              Box(h, { title: "Season rules", description: "These apply to every award." }).children(
                h.ul.class("app-rule-list").children(
                  rules.map((rule) =>
                    h.li.key(String(rule.id)).class("app-rule").children(
                      h.div.class("app-rule-top").children(
                        h.span.class("app-rule-name").children(rule.name),
                        Badge(h, { tone: rule.kind === "weight" ? "yellow" : "neutral" }).children(rule.kind === "voter" ? "Who can vote" : rule.kind === "nominee" ? "Who can be nominated" : "Vote weight")
                      ),
                      rule.message !== null && h.p.class("app-rule-message").children(rule.message),
                      h.code.class("app-rule-code").children(rule.expression)
                    )
                  )
                )
              )
          ),
          (season.status === "closed" || season.status === "published") &&
            h.a.class("app-results-link").attr("href", AppRoute.SeasonResults.href({ params: { slug: season.slug } })).children(
              Icon(h, "trophy", { size: 18, weight: "fill" }),
              h.span.children(h.strong(statusLabel[season.status]), h.span(" See every winner")),
              Icon(h, "arrow-up-right", { size: 14, weight: "bold" })
            ),
          season.status === "draft" && Badge(h, { tone: statusTone(season.status) }).children("Draft: only admins can see this")
        )
      }
    })
})
