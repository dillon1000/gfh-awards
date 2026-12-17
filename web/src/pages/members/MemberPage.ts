import { GetMember } from "#api/queries"
import { memberName, methodLabel, rankedModeOf } from "#domain/awards"
import { AppRoute, awardHref } from "#routes"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { PageFailure, PageSkeleton } from "../../components/common.ts"
import { Avatar } from "../../ui/Avatar.ts"
import { count } from "../../ui/format.ts"
import { Icon } from "../../ui/Icon.ts"
import { Box, Crumbs, Empty, Page } from "../../ui/Page.ts"
import { StatTile, StatTiles } from "../../ui/StatTiles.ts"
import { TimeAgo } from "../../ui/TimeAgo.ts"
import { RoleChip } from "./MembersPage.ts"
import "./members.css"

export const MemberPage = Html.component({
  name: "MemberPage",
  props: Schema.Struct({ id: Schema.String }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { profile: { query: GetMember, args: ({ props }) => ({ id: props.id }) } }
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: ({ queries }) => [Head.title(AsyncResult.isSuccess(queries.profile) ? memberName(queries.profile.value.member) : "Member")],
  view: (h) =>
    AsyncResult.match(h.queries.profile, {
      onInitial: () => PageSkeleton(h, 3),
      onFailure: (failure) => PageFailure(h, failure),
      onSuccess: ({ value: { member, stats, wins, nominations } }) =>
        Page(h).children(
          h.div.class("app-award-top").children(Crumbs(h, [{ label: "Members", href: AppRoute.Members.href() }], memberName(member))),
          h.header.class("app-profile-head").children(
            Avatar(h, { id: member.id, name: memberName(member), image: member.avatar_url }, 64),
            h.div.class("app-profile-text").children(
              h.h1.class("app-award-title").children(memberName(member), member.is_bot && h.span.class("app-bot-tag").children("Bot")),
              h.p.class("app-member-sub").children(
                `@${member.username}`,
                member.joined_at !== null && h.span.children(" · joined ", TimeAgo(h, member.joined_at, { inline: true })),
                !member.in_guild && " · left the server"
              ),
              member.roles.length > 0 && h.div.class("app-role-row").children(member.roles.map((r) => RoleChip(h, r)))
            )
          ),
          StatTiles(h, "Stats").children(
            StatTile(h, { label: "Awards won", value: count(stats.awards_won) }),
            StatTile(h, { label: "Nominations", value: count(stats.nominations_received) }),
            StatTile(h, { label: "Votes cast", value: count(stats.votes_cast) })
          ),
          h.div.class("app-season-lower").children(
            Box(h, { title: "Trophy case" }).children(
              wins.length === 0
                ? Empty(h, { emoji: "🏅", title: "No wins yet", description: "Wins from published seasons show up here." })
                : h.ul.class("app-trophies").children(
                  wins.map(({ award, season }) =>
                    h.li.key(String(award.id)).children(
                      h.a.class("app-trophy").attr("href", awardHref(season.slug, award)).children(
                        h.span.class("app-award-card-emoji").children(award.emoji ?? "🏆"),
                        h.span.class("app-trophy-text").children(h.strong(award.title), h.span.class("app-member-sub").children(season.title)),
                        Icon(h, "trophy", { size: 16, weight: "fill" })
                      )
                    )
                  )
                )
            ),
            Box(h, { title: "Nominated for" }).children(
              nominations.length === 0
                ? Empty(h, { icon: "medal", title: "No nominations", description: "Nobody has nominated them yet." })
                : h.ul.class("app-trophies").children(
                  nominations.map(({ award, count: n }) =>
                    h.li.key(String(award.id)).children(
                      h.a.class("app-trophy").attr("href", AppRoute.AwardById.href({ params: { id: `${award.id}-${award.slug}` } })).children(
                        h.span.class("app-award-card-emoji").children(award.emoji ?? "🏆"),
                        h.span.class("app-trophy-text").children(h.strong(award.title), h.span.class("app-member-sub").children(methodLabel(award.method, rankedModeOf(award)))),
                        h.span.class("app-count").children(`×${n}`)
                      )
                    )
                  )
                )
            )
          )
        )
    })
})
