import { GetMe, ListSeasons } from "#api/queries"
import { statusLabel } from "#domain/awards"
import { AdminTab, AppRoute } from "#routes"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { LoginButton, PageSkeleton } from "../../components/common.ts"
import { Empty, Page, PageHeader } from "../../ui/Page.ts"
import { Select } from "../../ui/Select.ts"
import { Tabs } from "../../ui/Tabs.ts"
import "./admin.css"
import { AwardsTab } from "./AwardsTab.ts"
import { DataTab, UsersTab } from "./DataTab.ts"
import { RulesTab } from "./RulesTab.ts"
import { SeasonsTab } from "./SeasonsTab.ts"

const AdminRoute = AppRoute.subset(["Admin"])

const AdminMessage = UiSchema.TaggedEnum({
  PickedTab: { tab: Schema.String },
  PickedSeason: { slug: Schema.String }
})

const TABS: ReadonlyArray<{ value: AdminTab; label: string }> = [
  { value: "seasons", label: "Seasons" },
  { value: "awards", label: "Awards" },
  { value: "rules", label: "Rules" },
  { value: "data", label: "Data" },
  { value: "users", label: "Users" }
]

export const AdminPage = Html.component({
  name: "AdminPage",
  props: Schema.Struct({ route: AdminRoute }),
  model: Schema.Struct({}),
  message: AdminMessage,
  queries: {
    me: { query: GetMe, args: () => ({}) },
    seasons: { query: ListSeasons, args: () => ({}) }
  }
}).make({
  init: () => ({}),
  update: ($, message) =>
    AdminMessage.match(message, {
      PickedTab: ({ tab }) =>
        $.run(Router.patchSearch(AppRoute, $.props.route, { tab: AdminTab.literals.find((t) => t === tab) ?? "seasons" }, { history: "push" }).pipe(Command.asNoop)),
      PickedSeason: ({ slug }) => $.run(Router.patchSearch(AppRoute, $.props.route, { season: slug }).pipe(Command.asNoop))
    }),
  head: () => [Head.title("Admin")],
  view: (h) => {
    const me = h.queries.me
    if (!AsyncResult.isSuccess(me)) return PageSkeleton(h, 3)
    const user = me.value.user
    if (user === null) {
      return Page(h).children(Empty(h, { icon: "lock", title: "Log in to continue", description: "Admin is for the server's admins.", action: [LoginButton(h)] }))
    }
    if (!user.is_admin) return Page(h).children(Empty(h, { icon: "lock", title: "Admins only", description: "Ask a server admin if you need access." }))
    const { tab } = h.props.route.search
    const seasons = AsyncResult.isSuccess(h.queries.seasons) ? h.queries.seasons.value.seasons : []
    const season = seasons.find((s) => s.slug === h.props.route.search.season) ??
      seasons.find((s) => s.status === "voting") ?? seasons.find((s) => s.status === "nominating") ?? seasons[0]
    const needsSeason = tab === "awards" || tab === "rules"
    return Page(h, { wide: true }).class("app-admin").children(
      PageHeader(h, {
        title: "Admin",
        description: "Seasons, awards, rules and data.",
        actions: needsSeason && season !== undefined
          ? [
            Select(h, {
              key: "season",
              props: {
                label: "Season",
                variant: "inline",
                value: season.slug,
                options: seasons.map((s) => ({ value: s.slug, label: `${s.banner_emoji ?? "🏆"} ${s.title}`, hint: statusLabel[s.status] }))
              },
              onEmit: { Picked: ({ value }) => AdminMessage.PickedSeason({ slug: value }) }
            })
          ]
          : []
      }),
      Tabs(h, { key: "tabs", label: "Admin sections", value: tab, tabs: TABS, onChange: (value) => AdminMessage.PickedTab({ tab: value }) }),
      h.div.class("app-admin-body").children(
        tab === "seasons"
          ? SeasonsTab(h, { key: "seasons" })
          : tab === "awards"
          ? season === undefined ? Empty(h, { title: "No seasons", description: "Make a season first." }) : AwardsTab(h, { key: `awards-${season.slug}`, props: { seasonSlug: season.slug } })
          : tab === "rules"
          ? season === undefined ? Empty(h, { title: "No seasons", description: "Make a season first." }) : RulesTab(h, { key: `rules-${season.slug}`, props: { seasonId: season.id, seasonSlug: season.slug } })
          : tab === "data"
          ? DataTab(h, { key: "data" })
          : UsersTab(h, { key: "users" })
      )
    )
  }
})
