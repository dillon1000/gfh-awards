import { ListMembers, ListRoles } from "#api/queries"
import type { Member } from "#domain/Api"
import { memberName } from "#domain/awards"
import { AppRoute } from "#routes"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PageFailure } from "../../components/common.ts"
import { Avatar } from "../../ui/Avatar.ts"
import { Button } from "../../ui/Button.ts"
import { SearchInput } from "../../ui/Field.ts"
import { count, plural } from "../../ui/format.ts"
import { Empty, ErrorState, Page, PageHeader } from "../../ui/Page.ts"
import { Select } from "../../ui/Select.ts"
import { Skeleton } from "../../ui/Skeleton.ts"
import "./members.css"

const MembersRoute = AppRoute.subset(["Members"])
const PAGE = 48

const MembersMessage = UiSchema.TaggedEnum({
  UpdatedSearch: { q: Schema.String },
  PickedRole: { role: Schema.String },
  ClickedMore: {}
})

export const RoleChip = <M>(h: Html.H<M>, role: { readonly id: string; readonly name: string; readonly color: string | null }) =>
  h.span.key(role.id).class("app-role").style({ "--role": role.color ?? "#6c6e74" }).children(
    h.span.class("app-role-dot").attr("aria-hidden", "true"),
    role.name
  )

const joined = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" })

const MemberCard = <M>(h: Html.H<M>, member: Member) =>
  h.a.key(member.id).class("app-member-card").attr("href", AppRoute.Member.href({ params: { id: member.id } })).children(
    Avatar(h, { id: member.id, name: memberName(member), image: member.avatar_url }, 40),
    h.span.class("app-member-card-text").children(
      h.span.class("app-member-name").children(memberName(member), member.is_bot && h.span.class("app-bot-tag").children("Bot")),
      h.span.class("app-member-sub").children(
        `@${member.username}`,
        member.joined_at !== null && ` · joined ${joined.format(new Date(member.joined_at))}`
      ),
      member.roles.length > 0 &&
        h.span.class("app-role-row").children(member.roles.slice(0, 3).map((r) => RoleChip(h, r)),
          member.roles.length > 3 && h.span.class("app-count").children(`+${member.roles.length - 3}`))
    )
  )

export const MembersPage = Html.component({
  name: "MembersPage",
  props: Schema.Struct({ route: MembersRoute }),
  model: Schema.Struct({ limit: Schema.Number }),
  message: MembersMessage,
  queries: {
    roles: { query: ListRoles, args: () => ({}) },
    members: {
      query: ListMembers,
      debounce: "250 millis",
      args: ({ props, model }) => ({ q: props.route.search.q ?? "", role: props.route.search.role ?? "", limit: model.limit, offset: 0 })
    }
  }
}).make({
  init: () => ({ limit: PAGE }),
  update: ($, message) =>
    MembersMessage.match(message, {
      UpdatedSearch: ({ q }) =>
        $.set({ limit: PAGE }).run(Router.patchSearch(AppRoute, $.props.route, { q: q || undefined }).pipe(Command.asNoop)),
      PickedRole: ({ role }) =>
        $.set({ limit: PAGE }).run(Router.patchSearch(AppRoute, $.props.route, { role: role || undefined }).pipe(Command.asNoop)),
      ClickedMore: () => $.evolve({ limit: $.model.limit + PAGE })
    }),
  head: () => [Head.title("Members")],
  view: (h) => {
    const { q, role } = h.props.route.search
    const roles = AsyncResult.isSuccess(h.queries.roles) ? h.queries.roles.value.roles : []
    const result = h.queries.members
    if (AsyncResult.isFailure(result) && !AsyncResult.isSuccess(result)) return PageFailure(h, result)
    return Page(h).children(
      PageHeader(h, {
        title: "Members",
        description: AsyncResult.isSuccess(result) ? `${count(result.value.total)} people in the server.` : "Everyone in the server."
      }),
      h.div.class("app-toolbar").children(
        h.div.class("app-toolbar-grow").children(
          SearchInput(h, { label: "Search members", placeholder: "Search by name", value: q ?? "", onInput: (text) => MembersMessage.UpdatedSearch({ q: text }) })
        ),
        Select(h, {
          key: "role",
          props: {
            label: "Role",
            value: role ?? "",
            variant: "inline",
            options: [{ value: "", label: "All roles" }, ...roles.map((r) => ({ value: r.id, label: r.name, hint: String(r.member_count) }))]
          },
          onEmit: { Picked: ({ value }) => MembersMessage.PickedRole({ role: value }) }
        })
      ),
      AsyncResult.match(result, {
        onInitial: () =>
          h.div.class("app-member-grid").children(
            Array.from({ length: 12 }, (_, i) =>
              h.div.key(String(i)).class("app-member-card").children(
                Skeleton(h, { width: 40, height: 40, radius: 99 }),
                h.span.class("app-member-card-text").children(Skeleton(h, { width: "60%", height: 12 }), Skeleton(h, { width: "40%", height: 10 }))
              ))
          ),
        onFailure: () => ErrorState(h, { message: "Members couldn't load." }),
        onSuccess: ({ value, waiting }) =>
          value.members.length === 0
            ? Empty(h, { icon: "users", title: "No one found", description: "Try another name or role." })
            : h.div.class("app-stack").children(
              h.div.class("app-member-grid").attr("aria-busy", waiting ? "true" : "false").children(value.members.map((m) => MemberCard(h, m))),
              value.total > value.members.length &&
                h.div.class("app-more").children(
                  h.span.class("app-count").children(`Showing ${value.members.length} of ${plural(value.total, "member")}`),
                  Button(h, { variant: "secondary" }).on("click", MembersMessage.ClickedMore()).children("Show more")
                )
            )
      })
    )
  }
})
