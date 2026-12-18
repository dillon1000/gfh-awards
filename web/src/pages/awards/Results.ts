import { type Award, type Results, Round, Standing, type VisibleResults } from "#domain/Api"
import { rankedModeOf, subjectName, type Subject, tiersOf } from "#domain/awards"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { SubjectView } from "../../components/common.ts"
import { BarList } from "../../ui/BarList.ts"
import { IconButton } from "../../ui/Button.ts"
import { count, percent, plural } from "../../ui/format.ts"
import { Icon } from "../../ui/Icon.ts"
import { Meta } from "../../ui/Meta.ts"
import { Empty } from "../../ui/Page.ts"
import { withTip } from "../../ui/Tooltip.ts"
import { readableOn } from "./tierColor.ts"

const subjectOf = (s: Standing): Subject => ({ id: s.nominee_id, kind: s.kind, member: s.member, entry: s.entry })

export const revealText = (reveal: string | null | undefined) =>
  reveal === "after_close" ? "Results show when voting closes." : reveal === "published" ? "Results show when the admins publish them." : "Results aren't public yet."

const pointsLabel = (award: Award, s: Standing) =>
  award.method === "plurality" || award.method === "approval" ? plural(s.votes, "vote")
  : award.method === "ranked" && rankedModeOf(award) === "irv" ? plural(s.votes, "first choice", "first choices")
  : award.method === "star" ? plural(s.points, "star")
  : `${count(s.points)} pts`

/** Ranked standings as bars, the winner marked. */
const Standings = <M>(h: Html.H<M>, award: Award, r: VisibleResults) =>
  BarList(h, {
    empty: "No votes yet.",
    rows: r.standings.map((s) => ({
      key: s.nominee_id,
      label: h.span.class("app-standing").children(
        h.span.class("app-standing-rank").attr("data-place", String(s.rank)).children(
          r.winners.includes(s.nominee_id) ? Icon(h, "trophy", { size: 13, weight: "fill" }) : String(s.rank)
        ),
        SubjectView(h, subjectOf(s), { size: 20, compact: true })
      ),
      value: s.points,
      display: percent(s.share),
      detail: pointsLabel(award, s),
      highlight: r.winners.includes(s.nominee_id)
    }))
  })

/** The tiers each nominee was placed in, as one bar of tier colours. */
const TierBar = <M>(h: Html.H<M>, award: Award, s: Standing) => {
  const tiers = tiersOf(award)
  const counts = s.tiers ?? {}
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  return h.div.class("app-tier-bar").attr("role", "img").attr(
    "aria-label",
    tiers.filter((t) => (counts[t.key] ?? 0) > 0).map((t) => `${t.label}: ${count(counts[t.key] ?? 0)}`).join(", ")
  ).children(
    tiers.map((t) => {
      const n = counts[t.key] ?? 0
      return n === 0
        ? null
        : withTip(h.span.key(t.key).class("app-tier-bar-seg"), `${t.label}: ${count(n)} (${percent(n / Math.max(1, total))})`)
          .style({ flexGrow: String(n), backgroundColor: t.color, color: readableOn(t.color) })
          .children(n / Math.max(1, total) >= 0.12 ? t.label : "")
    })
  )
}

/** The community tier list: nominees grouped by their average tier, then each one's spread. */
const TierResults = <M>(h: Html.H<M>, award: Award, r: VisibleResults) => {
  const tiers = tiersOf(award)
  const tierOf = (key: string | null | undefined) => tiers.find((t) => t.key === key)
  return h.div.class("app-tier-results").children(
    h.div.class("app-tier-board", "app-tier-board-static").attr("aria-label", "Community tier list").children(
      tiers.map((tier) => {
        const here = r.standings.filter((s) => s.average_tier === tier.key)
        return h.div.key(tier.key).class("app-tier-row").children(
          h.div.class("app-tier-label").style({ backgroundColor: tier.color, color: readableOn(tier.color) }).children(
            h.span.class("app-tier-letter").children(tier.label)
          ),
          h.div.class("app-tier-zone").children(
            here.length === 0 && h.span.class("app-tier-none").children("—"),
            here.map((s) =>
              h.div.key(s.nominee_id).class("app-tier-chip").attr("data-entry", s.kind === "entry" ? "" : undefined).children(
                h.span.class("app-tier-chip-body").children(SubjectView(h, subjectOf(s), { size: 20, compact: true }))
              )
            )
          )
        )
      })
    ),
    h.h3.class("app-sub-title").children("How everyone placed them"),
    h.ul.class("app-tier-spread").children(
      r.standings.map((s) => {
        const avg = tierOf(s.average_tier)
        return h.li.key(s.nominee_id).class("app-tier-spread-row").children(
          h.span.class("app-tier-spread-name").children(SubjectView(h, subjectOf(s), { size: 20, compact: true })),
          TierBar(h, award, s),
          avg === undefined
            ? h.span.class("app-tier-avg").children("–")
            : withTip(h.span.class("app-tier-avg"), `Average tier ${avg.label}, ${count(s.points)} pts`)
              .style({ backgroundColor: avg.color, color: readableOn(avg.color) }).children(avg.label)
        )
      })
    )
  )
}

/** Free-text answers, merged when they match; hover a row for the spellings that were merged. */
const Answers = <M>(h: Html.H<M>, r: VisibleResults) =>
  BarList(h, {
    empty: "No answers yet.",
    rows: (r.answers ?? []).map((a) => ({
      key: a.text,
      label: withTip(h.span.class("app-answer"), a.variants.length > 1 ? `Also written as: ${a.variants.slice(1).join(" · ")}` : undefined)
        .attr("tabindex", a.variants.length > 1 ? "0" : undefined)
        .children(
          h.span.class("app-answer-text").children(`“${a.text}”`),
          a.variants.length > 1 && h.span.class("app-answer-variants").children(`+${a.variants.length - 1}`)
        ),
      value: a.points,
      display: percent(a.share),
      detail: plural(a.count, "answer"),
      highlight: a.rank === 1
    }))
  })

const RoundsMessage = UiSchema.TaggedEnum({ Stepped: { round: Schema.Number } })

/** Instant runoff, one round at a time: who was counted and who dropped out. */
export const RoundsStepper = Html.component({
  name: "RoundsStepper",
  props: Schema.Struct({ rounds: Schema.Array(Round), standings: Schema.Array(Standing) }),
  model: Schema.Struct({ round: Schema.Number }),
  message: RoundsMessage
}).make({
  init: ($) => ({ round: Math.max(0, $.props.rounds.length - 1) }),
  update: (_, { round }) => ({ round }),
  view: (h, model) => {
    const { rounds, standings } = h.props
    const round = rounds[Math.min(model.round, rounds.length - 1)]
    if (round === undefined) return h.div.class("app-rounds")
    const byId = new Map(standings.map((s) => [s.nominee_id, subjectOf(s)]))
    const last = model.round >= rounds.length - 1
    const total = round.tallies.reduce((a, t) => a + t.points, 0)
    return h.div.class("app-rounds").children(
      h.div.class("app-rounds-bar").children(
        IconButton(h, { label: "Previous round", size: "sm" }).attr("disabled", model.round === 0 ? "" : undefined)
          .on("click", RoundsMessage.Stepped({ round: model.round - 1 })).children(Icon(h, "caret-left", { size: 14, weight: "bold" })),
        h.ol.class("app-rounds-dots").children(
          rounds.map((r, i) =>
            h.li.key(String(r.round)).children(
              h.button.class("app-rounds-dot").attrs({
                type: "button",
                "aria-label": `Round ${r.round}`,
                "aria-current": i === model.round ? "step" : undefined
              }).on("click", RoundsMessage.Stepped({ round: i })).children(String(r.round))
            )
          )
        ),
        IconButton(h, { label: "Next round", size: "sm" }).attr("disabled", last ? "" : undefined)
          .on("click", RoundsMessage.Stepped({ round: model.round + 1 })).children(Icon(h, "caret-right", { size: 14, weight: "bold" })),
        h.span.class("app-rounds-caption").children(
          last ? `Round ${round.round}: a majority` : `Round ${round.round}: lowest drops out`
        )
      ),
      BarList(h, {
        rows: round.tallies.map((t) => {
          const out = round.eliminated.includes(t.nominee_id)
          const subject = byId.get(t.nominee_id)
          return {
            key: t.nominee_id,
            label: h.span.class("app-standing").children(
              subject === undefined ? t.nominee_id : SubjectView(h, subject, { size: 20, compact: true }),
              out && h.span.class("app-out-tag").children("Out")
            ),
            value: t.points,
            display: percent(t.points / Math.max(1, total)),
            detail: `${count(t.points)} votes`,
            muted: out,
            highlight: last && t === round.tallies[0]
          }
        })
      })
    )
  }
})

/** STAR: the star totals that picked the finalists, then the runoff between them. */
const StarResults = <M>(h: Html.H<M>, r: VisibleResults) => {
  const [scoring, runoff] = r.rounds
  if (scoring === undefined) return h.div.class("app-results-stack")
  const byId = new Map(r.standings.map((s) => [s.nominee_id, subjectOf(s)]))
  const who = (id: string) => {
    const subject = byId.get(id)
    return subject === undefined ? id : SubjectView(h, subject, { size: 20, compact: true })
  }
  const stars = scoring.tallies.reduce((a, t) => a + t.points, 0)
  const voters = runoff === undefined ? 0 : runoff.tallies.reduce((a, t) => a + t.points, 0)
  return h.div.class("app-results-stack").children(
    h.section.class("app-star-step").children(
      h.h3.class("app-star-title").children("Stars"),
      h.p.class("app-star-note").children(runoff === undefined ? "Only one nominee got stars." : "The two with the most stars go to the runoff."),
      BarList(h, {
        rows: scoring.tallies.map((t) => {
          const out = scoring.eliminated.includes(t.nominee_id)
          return {
            key: t.nominee_id,
            label: h.span.class("app-standing").children(who(t.nominee_id), runoff !== undefined && !out && h.span.class("app-star-tag").children("Finalist")),
            value: t.points,
            display: percent(t.points / Math.max(1, stars)),
            detail: plural(t.points, "star"),
            muted: out,
            highlight: false
          }
        })
      })
    ),
    runoff !== undefined && h.section.class("app-star-step").children(
      h.h3.class("app-star-title").children("Runoff"),
      h.p.class("app-star-note").children(
        "Each ballot backs the finalist it gave more stars.",
        (runoff.no_preference ?? 0) > 0 ? ` ${plural(runoff.no_preference ?? 0, "vote")} gave both the same stars, so they sit this one out.` : ""
      ),
      BarList(h, {
        rows: runoff.tallies.map((t) => ({
          key: t.nominee_id,
          label: h.span.class("app-standing").children(
            r.winners.includes(t.nominee_id) ? Icon(h, "trophy", { size: 13, weight: "fill" }) : null,
            who(t.nominee_id)
          ),
          value: t.points,
          display: percent(t.points / Math.max(1, voters)),
          detail: plural(t.points, "vote"),
          muted: runoff.eliminated.includes(t.nominee_id),
          highlight: r.winners.includes(t.nominee_id)
        }))
      })
    )
  )
}

/** An award's results in the shape its method needs. */
export const ResultsView = <M>(h: Html.H<M>, award: Award, results: Results) => {
  if (!results.visible) {
    return Empty(h, { icon: "lock", title: "Results are hidden", description: revealText(results.reveal) })
  }
  const winner = results.method === "text"
    ? (results.answers ?? [])[0]?.text ?? null
    : (() => {
      const s = results.standings.find((x) => results.winners.includes(x.nominee_id))
      return s === undefined ? null : subjectName(subjectOf(s))
    })()
  const body = (() => {
    switch (results.method) {
      case "tier":
        return TierResults(h, award, results)
      case "text":
        return Answers(h, results)
      case "star":
        return StarResults(h, results)
      case "ranked":
        return rankedModeOf(award) === "irv" && results.rounds.length > 0
          ? h.div.class("app-results-stack").children(
            RoundsStepper(h, { key: `rounds-${award.id}`, props: { rounds: results.rounds, standings: results.standings } })
          )
          : Standings(h, award, results)
      default:
        return Standings(h, award, results)
    }
  })()
  return h.div.class("app-results").children(
    h.div.class("app-results-meta").children(
      Meta(h, [
        plural(results.total_ballots, "ballot"),
        results.total_weight !== results.total_ballots && `${count(Math.round(results.total_weight * 10) / 10)} weighted`,
        winner !== null && results.total_ballots > 0 && h.span.class("app-results-leader").children(
          Icon(h, "trophy", { size: 12, weight: "fill" }),
          results.method === "text" ? `“${winner}”` : winner
        )
      ])
    ),
    results.total_ballots === 0 ? Empty(h, { icon: "chart-bar", title: "No votes yet", description: "Results fill in as votes come in." }) : body
  )
}
