import { CommandsLayer } from "#api/commands"
import { GetMe, GetUnlock, QueriesLayer } from "#api/queries"
import { Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html, HtmlHead } from "effect/ui/html"
import { TrackPageView } from "./analytics/Analytics.ts"
import { DiscordLogo, LoginButton, loginHref, PageSkeleton } from "./components/common.ts"
import { ErrorState, Page } from "./ui/Page.ts"
import { LogOut } from "./components/LogOut.ts"
import { VoteGate } from "./components/VoteGate.ts"
import { AwardPage } from "./pages/awards/AwardPage.ts"
import { HomePage } from "./pages/HomePage.ts"
import { MemberPage } from "./pages/members/MemberPage.ts"
import { MembersPage } from "./pages/members/MembersPage.ts"
import { NotFoundPage } from "./pages/NotFoundPage.ts"
import { SeasonResultsPage } from "./pages/seasons/SeasonResultsPage.ts"
import { SeasonPage } from "./pages/seasons/SeasonPage.ts"
import { AppRoute, awardIdOf } from "./routes.ts"
import { Avatar } from "./ui/Avatar.ts"
import { IconButton } from "./ui/Button.ts"
import { NavDrawer } from "./ui/Dialog.ts"
import { Icon, type IconName } from "./ui/Icon.ts"
import { Menu } from "./ui/Menu.ts"
import { Toaster } from "./ui/Toast.ts"
import { Toaster as KitToaster } from "effect/ui/kit"

const AppNavigation = Router.navigable(AppRoute)

const AdminPage = Component.lazy("AdminPage", () => import("./pages/admin/AdminPage.ts").then((m) => m.AdminPage))
const InsightsPage = Component.lazy("InsightsPage", () => import("./pages/insights/InsightsPage.ts").then((m) => m.InsightsPage))
const WrappedPage = Component.lazy("WrappedPage", () => import("./pages/wrapped/WrappedPage.ts").then((m) => m.WrappedPage))
const WhoSaidItPage = Component.lazy("WhoSaidItPage", () => import("./pages/game/WhoSaidItPage.ts").then((m) => m.WhoSaidItPage))

const lazyFallback = <M>(h: Html.H<M>) => (result: { readonly _tag: string }) =>
  result._tag === "Failure"
    ? Page(h).children(ErrorState(h, { message: "This page couldn't load. Check your connection and reload." }))
    : PageSkeleton(h, 4)

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  ClickedMenuButton: {},
  RequestedCloseDrawer: {},
  PickedUserMenu: { value: Schema.String },
  ClickedHome: {}
})

type Section = "seasons" | "members" | "insights" | "wrapped" | "game" | "admin" | null

const sectionOf = (route: AppRoute): Section => {
  switch (route._tag) {
    case "Home":
    case "Season":
    case "SeasonResults":
    case "Award":
    case "AwardById":
      return "seasons"
    case "Members":
    case "Member":
      return "members"
    case "Insights":
      return "insights"
    case "Wrapped":
      return "wrapped"
    case "WhoSaidIt":
      return "game"
    case "Admin":
      return "admin"
    case "NotFound":
      return null
  }
}

const AppNoDeps = Html.component({
  name: "App",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({ route: AppRoute, drawer: Schema.Boolean }),
  message: AppMessage,
  queries: {
    me: { query: GetMe, args: () => ({}) },
    unlock: {
      query: GetUnlock,
      args: ({ model }) => (model.route._tag === "Wrapped" || model.route._tag === "WhoSaidIt" ? {} : undefined)
    }
  }
}).make({
  init: ($) => ({ route: $.props.route, drawer: false }),
  update: ($, message) =>
    AppMessage.match(message, {
      ChangedRoute: ({ route }) =>
        $.set({ route, drawer: false }).run(TrackPageView.make({ path: AppRoute.print(route) }).pipe(Command.asNoop)),
      ClickedMenuButton: () => $.evolve({ drawer: true }),
      RequestedCloseDrawer: () => $.evolve({ drawer: false }),
      PickedUserMenu: ({ value }) =>
        value === "logout" ? $.run(LogOut.make().pipe(Command.asNoop)) : $.model,
      ClickedHome: () => $.run(AppNavigation.Home.push().pipe(Command.asNoop))
    }),
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route }))
  ],
  head: () => [
    Head.titleTemplate((title) => `${title} · GFH Awards`),
    HtmlHead.lang("en")
  ],
  view: (h, model) => {
    const me = AsyncResult.isSuccess(h.queries.me) ? h.queries.me.value : null
    const user = me?.user ?? null
    const section = sectionOf(model.route)
    const allowed = user !== null && (user.is_member || user.is_admin)
    const links: ReadonlyArray<{ key: Section; label: string; href: string; icon: IconName }> = [
      ...(allowed
        ? [
          { key: "seasons" as const, label: "Seasons", href: AppRoute.Home.href(), icon: "trophy" as const },
          { key: "members" as const, label: "Members", href: AppRoute.Members.href(), icon: "users" as const },
          { key: "insights" as const, label: "Insights", href: AppRoute.Insights.href(), icon: "chart-bar" as const },
          { key: "wrapped" as const, label: "Wrapped", href: AppRoute.Wrapped.href(), icon: "sparkle" as const },
          { key: "game" as const, label: "Who said it", href: AppRoute.WhoSaidIt.href(), icon: "chats-circle" as const }
        ]
        : []),
      ...(user?.is_admin === true
        ? [{ key: "admin" as const, label: "Admin", href: AppRoute.Admin.href(), icon: "gear-six" as const }]
        : [])
    ]
    const navLink = (link: (typeof links)[number], drawer: boolean) =>
      h.a.key(link.label).class(drawer ? "app-drawer-link" : "app-nav-link").attrs({
        href: link.href,
        "aria-current": link.key === section ? "page" : undefined,
        "data-track": "nav",
        "data-track-to": link.label
      }).children(drawer && Icon(h, link.icon, { size: 18 }), link.label)
    const route = model.route
    const gated = <A>(feature: string, page: () => A) =>
      user === null
        ? page()
        : AsyncResult.match(h.queries.unlock, {
          onInitial: () => PageSkeleton(h, 3),
          onFailure: () => page(),
          onSuccess: ({ value }) => (value.unlocked ? page() : VoteGate(h, value, feature))
        })
    const page = AppRoute.match(route, {
      Home: (route) => HomePage(h, { key: AppRoute.printPath(route) }),
      Season: (route) => SeasonPage(h, { key: AppRoute.printPath(route), props: { slug: route.params.slug } }),
      SeasonResults: (route) =>
        SeasonResultsPage(h, { key: AppRoute.printPath(route), props: { slug: route.params.slug } }),
      Award: (route) => {
        const id = awardIdOf(route.params.award)
        return id === null
          ? NotFoundPage(h, { key: "missing-award" })
          : AwardPage(h, { key: AppRoute.printPath(route), props: { id, slug: route.params.slug } })
      },
      AwardById: (route) => {
        const id = awardIdOf(route.params.id)
        return id === null
          ? NotFoundPage(h, { key: "missing-award" })
          : AwardPage(h, { key: AppRoute.printPath(route), props: { id, slug: null } })
      },
      Members: (route) => MembersPage(h, { key: AppRoute.printPath(route), props: { route } }),
      Member: (route) => MemberPage(h, { key: AppRoute.printPath(route), props: { id: route.params.id } }),
      Insights: (route) => InsightsPage(h, { key: AppRoute.printPath(route), props: { route }, fallback: lazyFallback(h) }),
      Wrapped: (route) => gated("Wrapped", () => WrappedPage(h, { key: "wrapped", props: { route }, fallback: lazyFallback(h) })),
      WhoSaidIt: () => gated("Who said it", () => WhoSaidItPage(h, { key: "who-said-it", fallback: lazyFallback(h) })),
      Admin: (route) => AdminPage(h, { key: AppRoute.printPath(route), props: { route }, fallback: lazyFallback(h) }),
      NotFound: (route) => NotFoundPage(h, { key: AppRoute.printPath(route) })
    })
    return Toaster(h, [
      h.div.class("app").children(
        h.header.class("app-top").children(
          h.div.class("app-top-start").children(
            IconButton(h, { label: "Menu", tipSide: "bottom" }).class("app-menu-button")
              .on("click", AppMessage.ClickedMenuButton()).children(Icon(h, "list", { size: 18 })),
            h.a.class("app-logo").attrs({ href: AppRoute.Home.href(), "aria-label": "GFH Awards home" }).children(
              h.span.class("app-logo-mark").attr("aria-hidden", "true").children(Icon(h, "trophy", { size: 16, weight: "fill" })),
              h.span.class("app-logo-word").children("GFH ", h.span.class("app-logo-dim").children("Awards"))
            ),
            h.nav.class("app-nav").attr("aria-label", "Main").children(links.map((link) => navLink(link, false)))
          ),
          h.div.class("app-top-end").children(
            me === null
              ? h.span.class("app-top-placeholder")
              : user === null
              ? h.a.class("ui-button").attrs({
                href: loginHref(),
                rel: "external",
                "data-variant": "primary",
                "data-size": "sm",
                "data-track": "login"
              }).children(DiscordLogo(h), "Log in with Discord")
              : Menu(h, {
                key: "user",
                props: {
                  label: `Account: ${user.display_name}`,
                  align: "end",
                  triggerClass: "app-user-button",
                  items: [
                    { value: "profile", label: "Your profile", icon: "user", href: AppRoute.Member.href({ params: { id: user.id } }) },
                    ...(user.is_admin ? [{ value: "admin", label: "Admin", icon: "gear-six", href: AppRoute.Admin.href() }] : []),
                    { value: "logout", label: "Log out", icon: "sign-out", separator: true }
                  ]
                },
                slots: {
                  trigger: [
                    Avatar(h, { id: user.id, name: user.display_name, image: user.avatar_url }, 28),
                    h.span.class("app-user-name").children(user.display_name),
                    Icon(h, "caret-down", { size: 12, weight: "bold" })
                  ]
                },
                onEmit: { Picked: ({ value }) => AppMessage.PickedUserMenu({ value }) }
              })
          )
        ),
        h.main.class("app-main").attr("id", "main").children(
          me === null
            ? PageSkeleton(h, 3)
            : user === null
            ? Page(h).children(
              h.div.class("app-signin").children(
                h.span.class("app-signin-icon").children(Icon(h, "lock", { size: 24, weight: "fill" })),
                h.h1.class("app-signin-title").children("Sign in to see the awards"),
                h.p.class("app-signin-text").children(`Everything here is for members of ${me.guild?.name ?? "the server"}.`),
                LoginButton(h)
              )
            )
            : !allowed
            ? Page(h).children(
              h.div.class("app-signin").children(
                h.span.class("app-signin-icon").children(Icon(h, "lock", { size: 24, weight: "fill" })),
                h.h1.class("app-signin-title").children("Members only"),
                h.p.class("app-signin-text").children(`You're signed in, but not in ${me.guild?.name ?? "the server"}, so there's nothing to show you.`)
              )
            )
            : page
        )
      ),
      NavDrawer(h, {
        key: "drawer",
        open: model.drawer,
        onClose: AppMessage.RequestedCloseDrawer(),
        label: "Menu",
        children: [
          h.div.class("app-drawer-head").children(
            h.span.class("app-logo").children(
              h.span.class("app-logo-mark").attr("aria-hidden", "true").children(Icon(h, "trophy", { size: 16, weight: "fill" })),
              h.span.class("app-logo-word").children("GFH ", h.span.class("app-logo-dim").children("Awards"))
            )
          ),
          h.nav.class("app-drawer-nav").attr("aria-label", "Main").children(links.map((link) => navLink(link, true))),
          user === null
            ? h.div.class("app-drawer-foot").children(
              h.a.class("ui-button").attrs({ href: loginHref(), rel: "external", "data-variant": "primary", "data-size": "md" })
                .children(DiscordLogo(h), "Log in with Discord")
            )
            : h.div.class("app-drawer-foot").children(
              h.a.class("app-drawer-link").attr("href", AppRoute.Member.href({ params: { id: user.id } })).children(
                Avatar(h, { id: user.id, name: user.display_name, image: user.avatar_url }, 20),
                user.display_name
              ),
              h.button.class("app-drawer-link").attr("type", "button")
                .on("click", AppMessage.PickedUserMenu({ value: "logout" }))
                .children(Icon(h, "sign-out", { size: 18 }), "Log out")
            )
        ]
      })
    ])
  }
})

export const App = AppNoDeps.pipe(Component.provide(Layer.mergeAll(QueriesLayer, CommandsLayer, LogOut.layer, KitToaster.layer)))
