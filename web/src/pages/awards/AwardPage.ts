import { GetAward, GetAwardResults, GetMe } from "#api/queries"
import type { Award, AwardDetail, Nominee, Rule } from "#domain/Api"
import { methodLabel, nomineeTypeOf, rankedModeOf, statusLabel, statusTone, textMaxOf, tiersOf } from "#domain/awards"
import { AppRoute } from "#routes"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { LoginButton, PageFailure, PageSkeleton, SubjectView } from "../../components/common.ts"
import { Markdown } from "../../components/markdown.ts"
import { Badge } from "../../ui/Badge.ts"
import { Button } from "../../ui/Button.ts"
import { plural } from "../../ui/format.ts"
import { Icon } from "../../ui/Icon.ts"
import { Meta } from "../../ui/Meta.ts"
import { Box, Crumbs, Empty, Page } from "../../ui/Page.ts"
import { Skeleton } from "../../ui/Skeleton.ts"
import { TimeAgo } from "../../ui/TimeAgo.ts"
import "./award.css"
import { Ballot } from "./Ballot.ts"
import { NominatePanel } from "./Nominate.ts"
import { StarExplainer } from "./StarExplainer.ts"
import { ResultsView, revealText } from "./Results.ts"
import { readableOn } from "./tierColor.ts"

const closeFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

const sourceText = (award: Award) => {
  switch (award.nominee_source) {
    case "any_member":
      return "Any server member can be voted for."
    case "nominations":
      return award.min_nominations > 1
        ? `Nominees need ${award.min_nominations} nominations to make the ballot.`
        : "Everyone nominated makes the ballot."
    case "fixed":
      return "The admins picked the nominees."
    case "open":
      return "Anyone can add their own while voting."
  }
}

const AwardPageMessage = UiSchema.TaggedEnum({ ClickedShowResults: {}, ClickedHideResults: {} })

const kindLabel = { voter: "Who can vote", nominee: "Who can be nominated", weight: "Vote weight" } as const

const RuleList = <M>(h: Html.H<M>, rules: ReadonlyArray<Rule>) =>
  h.ul.class("app-rule-list").children(
    rules.map((rule) =>
      h.li.key(String(rule.id)).class("app-rule").children(
        h.div.class("app-rule-top").children(
          h.span.class("app-rule-name").children(rule.name),
          Badge(h, { tone: rule.kind === "weight" ? "yellow" : rule.kind === "nominee" ? "accent" : "neutral" }).children(kindLabel[rule.kind])
        ),
        rule.message !== null && h.p.class("app-rule-message").children(rule.message),
        h.code.class("app-rule-code").children(rule.expression)
      )
    )
  )

/** Everyone on the ballot or nominated so far, with why people nominated them. */
const NomineeList = <M>(h: Html.H<M>, nominees: ReadonlyArray<Nominee>, showCounts: boolean) =>
  nominees.length === 0
    ? Empty(h, { icon: "users", title: "No nominees yet", description: "Be the first to nominate someone." })
    : h.ul.class("app-nominee-list").children(
      nominees.map((n) =>
        h.li.key(n.id).class("app-nominee").attr("data-ineligible", n.eligible ? undefined : "").children(
          h.div.class("app-nominee-top").children(
            SubjectView(h, n, { size: 28, sub: n.member !== null ? `@${n.member.username}` : undefined }),
            showCounts && h.span.class("app-count").children(plural(n.nominations, "nomination"))
          ),
          !n.eligible && h.p.class("app-pick-why").children(Icon(h, "x-circle", { size: 12 }), n.ineligible_reason ?? "Not eligible"),
          n.reasons.length > 0 &&
            h.ul.class("app-reasons").children(
              n.reasons.slice(0, 2).map((r, i) =>
                h.li.key(String(i)).class("app-reason").children(
                  h.span.class("app-reason-text").children(r.text),
                  h.span.class("app-reason-by").children("— ", r.by.display_name)
                )
              ),
              n.reasons.length > 2 && h.li.class("app-reason-more").children(`+${n.reasons.length - 2} more`)
            )
        )
      )
    )

const Facts = <M>(h: Html.H<M>, award: Award) =>
  h.dl.class("app-facts").children(
    h.div.children(h.dt("Method"), h.dd(methodLabel(award.method, rankedModeOf(award)))),
    (award.method === "approval" || award.method === "ranked" || award.method === "text") &&
      h.div.children(h.dt(award.method === "text" ? "Answers" : "Picks"), h.dd(`Up to ${award.max_choices}`)),
    award.method === "score" && h.div.children(h.dt("Scale"), h.dd(`1 to ${award.score_max}`)),
    award.method === "star" && h.div.children(h.dt("Stars"), h.dd(`0 to ${award.score_max}, then a runoff`)),
    award.method === "text" && h.div.children(h.dt("Length"), h.dd(`${textMaxOf(award)} characters`)),
    award.method !== "text" &&
      h.div.children(h.dt("Nominees"), h.dd(nomineeTypeOf(award) === "message" ? "Discord messages" : nomineeTypeOf(award) === "entry" ? "Write-ins" : nomineeTypeOf(award) === "mixed" ? "Members and write-ins" : "Members")),
    award.method !== "text" && h.div.children(h.dt("Ballot"), h.dd(sourceText(award))),
    award.method !== "text" && h.div.children(h.dt("Self votes"), h.dd(award.allow_self_vote ? "Allowed" : "Not allowed")),
    award.method === "tier" &&
      h.div.children(
        h.dt("Tiers"),
        h.dd.class("app-fact-tiers").children(
          tiersOf(award).map((t) =>
            h.span.key(t.key).class("app-mini-tier").style({ backgroundColor: t.color, color: readableOn(t.color) }).children(`${t.label} ${t.points}`)
          )
        )
      )
  )

export const AwardPage = Html.component({
  name: "AwardPage",
  props: Schema.Struct({ id: Schema.Number, slug: Schema.NullOr(Schema.String) }),
  model: Schema.Struct({ peek: Schema.Boolean }),
  message: AwardPageMessage,
  queries: {
    me: { query: GetMe, args: () => ({}) },
    detail: { query: GetAward, args: ({ props }) => ({ id: props.id }) },
    results: { query: GetAwardResults, args: ({ props }) => ({ id: props.id }) }
  }
}).make({
  init: () => ({ peek: false }),
  update: ($, message) =>
    AwardPageMessage.match(message, {
      ClickedShowResults: () => $.evolve({ peek: true }),
      ClickedHideResults: () => $.evolve({ peek: false })
    }),
  head: ({ queries }) => [Head.title(AsyncResult.isSuccess(queries.detail) ? queries.detail.value.award.title : "Award")],
  view: (h, model) =>
    AsyncResult.match(h.queries.detail, {
      onInitial: () => PageSkeleton(h, 4),
      onFailure: (failure) => PageFailure(h, failure),
      onSuccess: ({ value: detail }) => {
        const { award, season, nominees, rules } = detail
        const me = AsyncResult.isSuccess(h.queries.me) ? h.queries.me.value : null
        const user = me?.user ?? null
        const my = award.me ?? null
        const status = season.status
        const voting = status === "voting"
        const nominating = status === "nominating"
        const showResults = status === "voting" || status === "closed" || status === "published"
        const results = AsyncResult.isSuccess(h.queries.results) ? h.queries.results.value : null
        const adminOnly = results !== null && results.visible && results.admin_only === true
        const seasonHref = AppRoute.Season.href({ params: { slug: season.slug } })
        const blocked = user !== null && my !== null && !my.can_vote && !my.can_nominate && my.reasons.length > 0 &&
          (voting || nominating)

        const main = (() => {
          if (voting && my?.can_vote === true) {
            const ballot = Ballot(h, {
              key: `ballot-${award.id}-${my.ballot?.updated_at ?? "none"}`,
              props: { award, nominees, viewerId: user?.id ?? null }
            })
            return my.can_nominate
              ? h.div.class("app-stack").children(
                ballot,
                NominatePanel(h, { key: `nominate-${award.id}`, props: { award, nominees, viewerId: user?.id ?? null, voting: true } })
              )
              : ballot
          }
          if ((nominating || voting) && my?.can_nominate === true) {
            return h.div.class("app-stack").children(
              voting && season.nominations_close_at !== null &&
                h.p.class("app-count").children(`Voting on this one opens when nominations close, ${closeFormat.format(new Date(season.nominations_close_at))}.`),
              NominatePanel(h, { key: `nominate-${award.id}`, props: { award, nominees, viewerId: user?.id ?? null } }),
              h.section.class("app-panel").children(
                h.div.class("app-panel-head").children(h.h2.class("ui-section").children("Nominated so far"), h.span.class("app-count").children(String(nominees.length))),
                NomineeList(h, nominees, true)
              )
            )
          }
          if (award.method === "text") return null
          return h.section.class("app-panel").children(
            h.div.class("app-panel-head").children(
              h.h2.class("ui-section").children(nominating ? "Nominated so far" : "Nominees"),
              h.span.class("app-count").children(String(nominees.length))
            ),
            NomineeList(h, nominees, nominating)
          )
        })()

        return Page(h).children(
          h.div.class("app-award-top").children(
            Crumbs(h, [{ label: "Seasons", href: AppRoute.Home.href() }, { label: season.title, href: seasonHref }], award.title)
          ),
          h.header.class("app-award-head").children(
            h.div.class("app-award-emoji").attr("aria-hidden", "true").children(award.emoji ?? "🏆"),
            h.div.class("app-award-head-text").children(
              h.div.class("app-hero-badges").children(
                Badge(h, { tone: statusTone(status) }).children(statusLabel[status]),
                Badge(h, { tone: "neutral" }).children(methodLabel(award.method, rankedModeOf(award))),
                Meta(h, [
                  plural(award.stats.nominees, "nominee"),
                  plural(award.stats.ballots, "vote"),
                  (nominating || (voting && award.nominee_source === "nominations")) && plural(award.stats.nominations, "nomination")
                ])
              ),
              h.h1.class("app-award-title").children(award.title)
            )
          ),
          h.div.class("app-award-grid").children(
            h.div.class("app-award-main").children(
              user === null && me !== null && (voting || nominating) &&
                h.div.class("app-callout").children(
                  h.div.class("app-callout-text").children(
                    h.strong(voting ? "Log in to vote" : "Log in to nominate"),
                    h.span("Use your Discord account. Only server members can take part.")
                  ),
                  LoginButton(h)
                ),
              blocked &&
                h.div.class("app-callout", "app-callout-warn").attr("role", "note").children(
                  h.span.class("app-callout-icon").children(Icon(h, "lock", { size: 16, weight: "fill" })),
                  h.div.class("app-callout-text").children(
                    h.strong(voting ? "You can't vote in this one" : "You can't nominate in this one"),
                    h.ul.class("app-callout-reasons").children(my.reasons.map((r, i) => h.li.key(String(i)).children(r)))
                  )
                ),
              voting && my !== null && !my.can_vote && my.ballot !== null &&
                h.p.class("app-count").children("You voted ", TimeAgo(h, my.ballot.updated_at, { inline: true }), "."),
              main,
              showResults &&
                h.section.class("app-panel").attr("aria-label", "Results").children(
                  h.div.class("app-panel-head").children(
                    h.h2.class("ui-section").children(status === "voting" && !adminOnly ? "Live results" : "Results"),
                    adminOnly
                      ? model.peek &&
                        Button(h, { size: "sm", variant: "ghost" }).on("click", AwardPageMessage.ClickedHideResults())
                          .children(Icon(h, "eye-slash", { size: 14 }), "Hide")
                      : status === "voting" && h.span.class("app-live").children(h.span.class("app-live-dot"), "Live")
                  ),
                  AsyncResult.match(h.queries.results, {
                    onInitial: () => h.div.class("app-stack").children(Skeleton(h, { width: "80%", height: 28, radius: 8 }), Skeleton(h, { width: "60%", height: 28, radius: 8 })),
                    onFailure: () => h.p.class("ui-field-error").children("Results couldn't load."),
                    onSuccess: ({ value }) =>
                      value.visible && value.admin_only === true && !model.peek
                        ? Empty(h, {
                          icon: "eye-slash",
                          title: "Results are hidden",
                          description: `${revealText(value.reveal)} You're an admin, so you can look now.`,
                          action: [Button(h, { size: "sm" }).on("click", AwardPageMessage.ClickedShowResults()).children("Show results")]
                        })
                        : h.div.class("app-stack").children(
                          value.visible && value.admin_only === true &&
                            h.p.class("app-admin-preview").children(Icon(h, "eye", { size: 14 }), revealText(value.reveal), " Only admins can see these now."),
                          ResultsView(h, award, value)
                        )
                  })
                )
            ),
            h.aside.class("app-award-side").children(
              award.description !== null && award.description !== "" &&
                Box(h, { title: "About" }).children(h.div.class("app-box-pad").children(Markdown(h, award.description))),
              Box(h, { title: "How it works" }).children(h.div.class("app-box-pad").children(Facts(h, award))),
              award.method === "star" &&
                Box(h, { title: "How does STAR voting work?" }).children(StarExplainer(h, { key: "star", props: {} })),
              rules.length > 0 &&
                Box(h, { title: "Rules", description: "Checked when you vote or nominate." }).children(RuleList(h, rules))
            )
          )
        )
      }
    })
})
