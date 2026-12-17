import { GetSeason, GetSeasonResults } from "#api/queries"
import type { Award, Results, Standing } from "#domain/Api"
import { methodLabel, rankedModeOf, subjectName } from "#domain/awards"
import { AppRoute, awardHref } from "#routes"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PageFailure, PageSkeleton, SubjectView } from "../../components/common.ts"
import { Button, LinkButton } from "../../ui/Button.ts"
import { percent, plural } from "../../ui/format.ts"
import { Icon } from "../../ui/Icon.ts"
import { Crumbs, Empty, Page, PageHeader } from "../../ui/Page.ts"
import "../awards/award.css"
import { ResultsView } from "../awards/Results.ts"
import "./season.css"

const RevealMessage = UiSchema.TaggedEnum({
  ClickedReveal: { id: Schema.Number },
  ClickedRevealAll: {},
  ClickedDetails: { id: Schema.Number }
})

const subjectOf = (s: Standing) => ({ id: s.nominee_id, kind: s.kind, member: s.member, entry: s.entry })

const Winner = <M>(h: Html.H<M>, award: Award, r: Results) => {
  if (!r.visible) return h.p.class("app-count").children("Hidden for now.")
  if (r.method === "text") {
    const top = (r.answers ?? [])[0]
    return top === undefined
      ? h.p.class("app-count").children("No answers.")
      : h.div.class("app-reveal-winner").children(
        h.span.class("app-reveal-quote").children(`“${top.text}”`),
        h.span.class("app-count").children(`${plural(top.count, "answer")} · ${percent(top.share)}`)
      )
  }
  const s = r.standings.find((x) => r.winners.includes(x.nominee_id)) ?? r.standings[0]
  if (s === undefined) return h.p.class("app-count").children("No votes.")
  return h.div.class("app-reveal-winner").children(
    SubjectView(h, subjectOf(s), { size: 40, sub: `${percent(s.share)} of the vote` }),
    h.ol.class("app-reveal-runners").children(
      r.standings.filter((x) => x.nominee_id !== s.nominee_id).slice(0, 2).map((x, i) =>
        h.li.key(x.nominee_id).children(h.span.class("app-count").children(`${i + 2}.`), subjectName(subjectOf(x)))
      )
    ),
    award.method !== "plurality" && h.span.class("app-count").children(methodLabel(award.method, rankedModeOf(award)))
  )
}

/** Every award's winner in a season, each behind a card you flip to reveal. */
export const SeasonResultsPage = Html.component({
  name: "SeasonResultsPage",
  props: Schema.Struct({ slug: Schema.String }),
  model: Schema.Struct({ revealed: Schema.Array(Schema.Number), open: Schema.NullOr(Schema.Number) }),
  message: RevealMessage,
  queries: {
    season: { query: GetSeason, args: ({ props }) => ({ slug: props.slug }) },
    results: { query: GetSeasonResults, args: ({ props }) => ({ slug: props.slug }) }
  }
}).make({
  init: () => ({ revealed: [], open: null }),
  update: ($, message) =>
    RevealMessage.match(message, {
      ClickedReveal: ({ id }) => $.evolve({ revealed: [...$.model.revealed, id] }),
      ClickedRevealAll: () => {
        const ids = AsyncResult.isSuccess($.queries.season) ? $.queries.season.value.awards.map((a) => a.id) : []
        return $.evolve({ revealed: ids })
      },
      ClickedDetails: ({ id }) => $.evolve({ open: $.model.open === id ? null : id })
    }),
  head: ({ queries }) => [Head.title(AsyncResult.isSuccess(queries.season) ? `Results · ${queries.season.value.season.title}` : "Results")],
  view: (h, model) =>
    AsyncResult.match(AsyncResult.all({ season: h.queries.season, results: h.queries.results }), {
      onInitial: () => PageSkeleton(h),
      onFailure: (failure) => PageFailure(h, failure),
      onSuccess: ({ value: { season: { season, awards }, results: { results } } }) => {
        const sorted = [...awards].sort((a, b) => a.position - b.position)
        const byAward = new Map(results.map((r) => [r.award_id, r]))
        const anyVisible = results.some((r) => r.visible)
        return Page(h).children(
          h.div.class("app-award-top").children(
            Crumbs(h, [{ label: "Seasons", href: AppRoute.Home.href() }, { label: season.title, href: AppRoute.Season.href({ params: { slug: season.slug } }) }], "Results")
          ),
          PageHeader(h, {
            title: `${season.banner_emoji ?? "🏆"} ${season.title} results`,
            description: season.status === "voting" ? "Live standings. They can still change until voting closes." : "Tap a card to reveal its winner.",
            actions: [
              Button(h, { variant: "secondary" }).attr("disabled", !anyVisible || model.revealed.length >= sorted.length ? "" : undefined)
                .on("click", RevealMessage.ClickedRevealAll()).children(Icon(h, "sparkle", { size: 14, weight: "fill" }), "Reveal all")
            ]
          }),
          !anyVisible
            ? Empty(h, { icon: "lock", title: "Results aren't out yet", description: "Check back after voting closes." })
            : h.div.class("app-reveal-grid").children(
              sorted.map((award) => {
                const r = byAward.get(award.id)
                const shown = model.revealed.includes(award.id)
                return h.article.key(String(award.id)).class("app-reveal-card").attr("data-revealed", shown ? "" : undefined).attr("data-open", model.open === award.id ? "" : undefined).children(
                  h.div.class("app-reveal-head").children(
                    h.span.class("app-award-card-emoji").attr("aria-hidden", "true").children(award.emoji ?? "🏆"),
                    h.h2.class("app-award-card-title").children(award.title)
                  ),
                  r === undefined || !r.visible
                    ? h.p.class("app-count").children("Hidden for now.")
                    : !shown
                    ? h.button.class("app-reveal-button").attrs({ type: "button", "data-track": "reveal" })
                      .on("click", RevealMessage.ClickedReveal({ id: award.id })).children(
                        Icon(h, "sparkle", { size: 18, weight: "fill" }),
                        "Reveal winner"
                      )
                    : h.div.class("app-reveal-body").children(
                      Winner(h, award, r),
                      h.div.class("app-reveal-actions").children(
                        Button(h, { variant: "ghost", size: "sm" }).attr("aria-expanded", model.open === award.id ? "true" : "false")
                          .on("click", RevealMessage.ClickedDetails({ id: award.id }))
                          .children(model.open === award.id ? "Hide details" : "Details"),
                        LinkButton(h, awardHref(season.slug, award), { variant: "ghost", size: "sm" }).children("Open award")
                      ),
                      model.open === award.id && h.div.class("app-reveal-details").children(ResultsView(h, award, r))
                    )
                )
              })
            )
        )
      }
    })
})
