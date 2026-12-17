import { GetInsights, GetMe, ListSeasons } from "#api/queries"
import type { Insights } from "#domain/Api"
import { memberName } from "#domain/awards"
import { AppRoute } from "#routes"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { MemberLine, PageFailure, PageSkeleton } from "../../components/common.ts"
import { Avatar } from "../../ui/Avatar.ts"
import { BarChart } from "../../ui/BarChart.ts"
import { BarList } from "../../ui/BarList.ts"
import { count, percent } from "../../ui/format.ts"
import { Heatmap } from "../../ui/Heatmap.ts"
import { Box, Page, PageHeader } from "../../ui/Page.ts"
import { Select } from "../../ui/Select.ts"
import { StatTile, StatTiles } from "../../ui/StatTiles.ts"
import { Table, Td, Tr } from "../../ui/Table.ts"
import "./insights.css"

const InsightsRoute = AppRoute.subset(["Insights"])
const InsightsMessage = UiSchema.TaggedEnum({ PickedSeason: { slug: Schema.String } })

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const HOURS = Array.from({ length: 24 }, (_, i) => (i === 0 ? "12a" : i < 12 ? `${i}a` : i === 12 ? "12p" : `${i - 12}p`))
const shortDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
const shortMonth = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" })

const Dashboard = <M>(h: Html.H<M>, data: Insights) => {
  const turnout = data.turnout.eligible === 0 ? 0 : data.turnout.voted / data.turnout.eligible
  const ballots = data.ballots_over_time.reduce((a, d) => a + d.count, 0)
  const last = data.ballots_over_time.at(-1)?.count ?? 0
  const prev = data.ballots_over_time.at(-2)?.count ?? 0
  const growth = data.member_growth.at(-1)
  return h.div.class("app-insights").children(
    StatTiles(h, "Headline numbers").children(
      StatTile(h, { label: "Turnout", value: percent(turnout), note: `${count(data.turnout.voted)} of ${count(data.turnout.eligible)} eligible` }),
      StatTile(h, { label: "Ballots", value: count(ballots), delta: prev === 0 ? null : (last - prev) / prev, note: "vs yesterday" }),
      StatTile(h, { label: "Members", value: count(growth?.total ?? 0), note: `+${count(growth?.joins ?? 0)} this month` }),
      StatTile(h, { label: "Awards", value: count(data.award_participation.length) })
    ),
    Box(h, { title: "Ballots per day", description: "The last three weeks." }).children(
      h.div.class("app-box-pad").children(
        BarChart(h, {
          label: "Ballots per day",
          unit: "ballot",
          data: data.ballots_over_time.map((d) => ({ label: shortDay.format(new Date(d.date)), value: d.count }))
        })
      )
    ),
    h.div.class("app-insights-pair").children(
      Box(h, { title: "When people vote", description: "Votes and nominations by day and hour, UTC." }).children(
        h.div.class("app-box-pad").children(
          Heatmap(h, { label: "Activity by hour", rows: DAYS, columns: HOURS, values: data.activity_heatmap, unit: "action", every: 6 })
        )
      ),
      Box(h, { title: "Ballots per award" }).children(
        BarList(h, {
          unit: "ballot",
          rows: [...data.award_participation].sort((a, b) => b.ballots - a.ballots).map((a) => ({
            key: String(a.award_id),
            label: `${a.emoji ?? "🏆"} ${a.title}`,
            value: a.ballots,
            href: AppRoute.AwardById.href({ params: { id: String(a.award_id) } })
          }))
        })
      )
    ),
    h.div.class("app-insights-pair").children(
      Box(h, { title: "Most nominated" }).children(
        BarList(h, {
          unit: "nomination",
          rows: data.top_nominees.map((n, i) => ({
            key: n.member.id,
            label: MemberLine(h, n.member, { size: 20 }),
            value: n.nominations,
            highlight: i === 0,
            href: AppRoute.Member.href({ params: { id: n.member.id } })
          }))
        })
      ),
      Box(h, { title: "Most active voters" }).children(
        BarList(h, {
          unit: "ballot",
          rows: data.top_voters.map((n) => ({
            key: n.member.id,
            label: MemberLine(h, n.member, { size: 20 }),
            value: n.ballots,
            href: AppRoute.Member.href({ params: { id: n.member.id } })
          }))
        })
      )
    ),
    Box(h, { title: "Voting blocs", description: "Pairs who vote alike most often." }).children(
      Table(h, {
        minWidth: 520,
        head: [{ label: "Pair" }, { label: "Agreement", width: 220 }, { label: "Shared awards", width: 120, end: true }],
        rows: data.voting_blocs.map((b) =>
          Tr(h, `${b.a.id}-${b.b.id}`).children(
            Td(h).children(
              h.span.class("app-pair").children(
                Avatar(h, { id: b.a.id, name: memberName(b.a), image: b.a.avatar_url }, 20),
                Avatar(h, { id: b.b.id, name: memberName(b.b), image: b.b.avatar_url }, 20),
                h.span(`${memberName(b.a)} & ${memberName(b.b)}`)
              )
            ),
            Td(h).children(
              h.span.class("app-meter").children(
                h.span.class("app-meter-track").children(h.span.class("app-meter-fill").style({ width: `${b.similarity * 100}%` })),
                percent(b.similarity)
              )
            ),
            Td(h, { end: true, dim: true }).children(String(b.shared_awards))
          )
        )
      })
    ),
    h.div.class("app-insights-pair").children(
      Box(h, { title: "Server growth", description: "Joins per month." }).children(
        h.div.class("app-box-pad").children(
          BarChart(h, {
            label: "Joins per month",
            unit: "join",
            ticks: 6,
            data: data.member_growth.map((g) => ({ label: shortMonth.format(new Date(`${g.month}-01`)), value: g.joins }))
          })
        )
      ),
      Box(h, { title: "Roles" }).children(
        BarList(h, {
          unit: "member",
          rows: [...data.role_distribution].sort((a, b) => b.members - a.members).map((r) => ({
            key: r.role.id,
            label: h.span.class("app-role").style({ "--role": r.role.color ?? "#6c6e74" }).children(h.span.class("app-role-dot"), r.role.name),
            value: r.members,
            href: AppRoute.Members.href({ search: { role: r.role.id } })
          }))
        })
      )
    )
  )
}

export const InsightsPage = Html.component({
  name: "InsightsPage",
  props: Schema.Struct({ route: InsightsRoute }),
  model: Schema.Struct({}),
  message: InsightsMessage,
  queries: {
    me: { query: GetMe, args: () => ({}) },
    seasons: { query: ListSeasons, args: () => ({}) },
    insights: {
      query: GetInsights,
      args: ({ props, queries }) => {
        const slug = props.route.search.season
        if (slug === undefined) return { seasonId: null }
        if (!AsyncResult.isSuccess(queries.seasons)) return undefined
        return { seasonId: queries.seasons.value.seasons.find((s) => s.slug === slug)?.id ?? null }
      }
    }
  }
}).make({
  init: () => ({}),
  update: ($, { slug }) => $.run(Router.patchSearch(AppRoute, $.props.route, { season: slug || undefined }).pipe(Command.asNoop)),
  head: () => [Head.title("Insights")],
  view: (h) => {
    const seasons = AsyncResult.isSuccess(h.queries.seasons) ? h.queries.seasons.value.seasons : []
    return AsyncResult.match(h.queries.insights, {
      onInitial: () => PageSkeleton(h, 4),
      onFailure: (failure) => PageFailure(h, failure),
      onSuccess: ({ value, waiting }) =>
        Page(h).children(
          PageHeader(h, {
            title: "Insights",
            description: "How the server votes.",
            actions: [
              Select(h, {
                key: "season",
                props: {
                  label: "Season",
                  variant: "inline",
                  value: h.props.route.search.season ?? "",
                  options: [{ value: "", label: "All seasons" }, ...seasons.map((s) => ({ value: s.slug, label: s.title }))]
                },
                onEmit: { Picked: ({ value }) => InsightsMessage.PickedSeason({ slug: value }) }
              })
            ]
          }),
          h.div.attr("aria-busy", waiting ? "true" : "false").class("app-insights-wrap").children(Dashboard(h, value))
        )
    })
  }
})
