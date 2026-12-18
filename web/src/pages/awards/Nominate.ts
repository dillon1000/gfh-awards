import { Nominate, WithdrawNomination } from "#api/commands"
import { ListMembers } from "#api/queries"
import { Award, DiscordMessage, Member, Nominee } from "#domain/Api"
import { memberName, nomineeTypeOf, subjectName, textMaxOf } from "#domain/awards"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { MemberLine, SubjectView } from "../../components/common.ts"
import { MessageCard } from "../../components/DiscordMessage.ts"
import { MemberSearch } from "../../components/MemberSearch.ts"
import { MessageSearch } from "../../components/MessageSearch.ts"
import { MessageSuggestions } from "../../components/MessageSuggestions.ts"
import { PeoplePicker } from "../../components/PeoplePicker.ts"
import { Button, IconButton } from "../../ui/Button.ts"
import { Field, Textarea } from "../../ui/Field.ts"
import { Icon } from "../../ui/Icon.ts"
import { Segmented } from "../../ui/Segmented.ts"
import { Spinner } from "../../ui/Skeleton.ts"
import { toast } from "../../ui/Toast.ts"

const Mode = Schema.Literals(["member", "entry", "message"])

const NominateMessage = UiSchema.TaggedEnum({
  SwitchedMode: { mode: Mode },
  EditedQuery: { q: Schema.String },
  PickedMember: { member: Member },
  ClearedPick: {},
  EditedReason: { text: Schema.String },
  EditedWriteIn: { text: Schema.String },
  LinkedPeople: { members: Schema.Array(Member) },
  OpenedSearch: {},
  ClosedSearch: {},
  PickedMessage: { message: DiscordMessage },
  ClearedMessage: {},
  Submitted: {},
  Nominated: { name: Schema.String },
  Failed: { message: Schema.String },
  ClickedWithdraw: { id: Schema.String, name: Schema.String },
  Withdrew: { name: Schema.String }
})

/** Nominating for one award: find a member, or write in an entry, and say why. */
export const NominatePanel = Html.component({
  name: "NominatePanel",
  props: Schema.Struct({ award: Award, nominees: Schema.Array(Nominee), viewerId: Schema.NullOr(Schema.String), voting: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({
    mode: Mode,
    q: Schema.String,
    picked: Schema.NullOr(Member),
    reason: Schema.String,
    writeIn: Schema.String,
    linked: Schema.Array(Member),
    message: Schema.NullOr(DiscordMessage),
    searching: Schema.Boolean,
    saving: Schema.Boolean,
    error: Schema.NullOr(Schema.String)
  }),
  message: NominateMessage,
  queries: {
    search: {
      query: ListMembers,
      debounce: "200 millis",
      args: ({ model }) => (model.q.trim() === "" || model.picked !== null ? undefined : { q: model.q.trim(), role: "", limit: 8, offset: 0 })
    }
  }
}).make({
  init: ($) => ({
    mode: nomineeTypeOf($.props.award) === "entry" ? "entry" as const : nomineeTypeOf($.props.award) === "message" ? "message" as const : "member" as const,
    q: "",
    picked: null,
    reason: "",
    writeIn: "",
    linked: [],
    message: null,
    searching: false,
    saving: false,
    error: null
  }),
  update: ($, message) => {
    const { award } = $.props
    const results = AsyncResult.isSuccess($.queries.search) ? $.queries.search.value.members : []
    return NominateMessage.match(message, {
      SwitchedMode: ({ mode }) => $.evolve({ mode, error: null }),
      EditedQuery: ({ q }) => $.evolve({ q, error: null }),
      PickedMember: ({ member }) => $.evolve({ picked: member, q: "", error: null }),
      ClearedPick: () => $.evolve({ picked: null }),
      EditedReason: ({ text }) => $.evolve({ reason: text }),
      EditedWriteIn: ({ text }) => $.evolve({ writeIn: text, error: null }),
      LinkedPeople: ({ members }) => $.evolve({ linked: members, error: null }),
      OpenedSearch: () => $.evolve({ searching: true }),
      ClosedSearch: () => $.evolve({ searching: false }),
      PickedMessage: ({ message }) => $.evolve({ message, searching: false, error: null }),
      ClearedMessage: () => $.evolve({ message: null }),
      Submitted: () => {
        const { mode, picked, writeIn, reason } = $.model
        if (mode === "member" && picked === null) return $.evolve({ error: "Pick someone first." })
        const msg = $.model.message
        if (mode === "message" && msg === null) return $.evolve({ error: "Find a message first." })
        if (mode === "message" && msg !== null && msg.author.id === $.props.viewerId && !award.allow_self_nomination) {
          return $.evolve({ error: "You can't nominate your own message here." })
        }
        if (mode === "entry" && writeIn.trim() === "") return $.evolve({ error: "Write something first." })
        if (mode === "entry" && writeIn.length > textMaxOf(award)) return $.evolve({ error: `Keep it under ${textMaxOf(award)} characters.` })
        if (mode === "member" && picked !== null && picked.id === $.props.viewerId && !award.allow_self_nomination) {
          return $.evolve({ error: "You can't nominate yourself here." })
        }
        const name = mode === "member" && picked !== null
          ? memberName(picked)
          : mode === "message" && msg !== null
          ? `${msg.author.display_name ?? msg.author.username ?? "their"}'s message`
          : `“${writeIn.trim()}”`
        return $.evolve({ saving: true, error: null }).run(
          Nominate.make({
            awardId: award.id,
            nomineeId: mode === "member" ? picked?.id ?? null : null,
            text: mode === "entry" ? writeIn.trim() : null,
            memberIds: mode === "entry" ? $.model.linked.map((m) => m.id) : [],
            ...(mode === "message" && msg !== null ? { message: { id: msg.id, channel_id: msg.channel_id } } : {}),
            reason: reason.trim()
          }).pipe(Command.match({
            onSuccess: () => NominateMessage.Nominated({ name }),
            onFailure: (error) => NominateMessage.Failed({ message: error.message })
          }))
        )
      },
      Nominated: ({ name }) =>
        $.evolve({ saving: false, picked: null, writeIn: "", linked: [], message: null, reason: "", q: "" })
          .send(ToastProvider, toast("success", `Nominated ${name}`)),
      Failed: ({ message }) => $.evolve({ saving: false, error: message }),
      ClickedWithdraw: ({ id, name }) =>
        $.run(WithdrawNomination.make({ awardId: award.id, nomineeId: id }).pipe(Command.match({
          onSuccess: () => NominateMessage.Withdrew({ name }),
          onFailure: (error) => NominateMessage.Failed({ message: error.message })
        }))),
      Withdrew: ({ name }) => $.send(ToastProvider, toast("info", `Withdrew ${name}`))
    })
  },
  view: (h, model) => {
    const { award, nominees } = h.props
    const type = nomineeTypeOf(award)
    const mine = award.me?.my_nominations ?? []
    const left = award.nominations_per_voter - mine.length
    const search = h.queries.search
    const results = AsyncResult.isSuccess(search) ? search.value.members : []
    const listOpen = model.mode === "member" && model.picked === null && model.q.trim() !== ""
    const limit = textMaxOf(award)

    const memberPicker = model.picked !== null
      ? h.div.class("app-picked").children(
        MemberLine(h, model.picked, { size: 28, sub: `@${model.picked.username}` }),
        IconButton(h, { label: "Pick someone else", size: "sm" }).on("click", NominateMessage.ClearedPick()).children(Icon(h, "x", { size: 14 }))
      )
      : MemberSearch(h, {
        key: "nominee-search",
        props: {
          id: "nominee-search",
          label: "Search members",
          placeholder: "Search members",
          query: model.q,
          results,
          loading: AsyncResult.isInitial(search) || search.waiting,
          marked: nominees.map((n) => n.id),
          markLabel: "Nominated"
        },
        onEmit: {
          Typed: ({ q }) => NominateMessage.EditedQuery({ q }),
          Picked: ({ member }) => NominateMessage.PickedMember({ member })
        }
      })

    return h.section.class("app-nominate").attr("aria-label", "Nominate").children(
      h.div.class("app-ballot-head").children(
        h.div.class("app-ballot-head-text").children(
          h.h2.class("ui-section").children(h.props.voting ? "Nominate more" : "Nominate"),
          h.p.class("app-ballot-help").children(
            h.props.voting
              ? award.min_nominations <= 1
                ? `Missing ${type === "member" ? "someone" : "something"}? Nominate ${type === "member" ? "them and they join" : "it and it joins"} the ballot for everyone straight away.`
                : `Missing ${type === "member" ? "someone" : "something"}? Nominate ${type === "member" ? "them" : "it"}. ${type === "member" ? "They join" : "It joins"} the ballot once ${award.min_nominations} people have nominated ${type === "member" ? "them" : "it"}.`
              : type === "entry" ? "Write in something that deserves this." : type === "message" ? "Find the Discord message that deserves this." : type === "mixed" ? "Nominate a member, or write something in." : "Who deserves this? Add a reason if you like."
          )
        ),
        h.span.class("app-count").children(left > 0 ? `${left} of ${award.nominations_per_voter} left` : "All used")
      ),
      left > 0 && h.form.class("app-nominate-form").on("submit", NominateMessage.Submitted()).children(
        type === "mixed" && Segmented(h, {
          key: "mode",
          label: "What to nominate",
          value: model.mode,
          options: [
            { value: "member", label: "A member" },
            { value: "entry", label: "Write in" }
          ],
          onChange: (value) => NominateMessage.SwitchedMode({ mode: value === "entry" ? "entry" : "member" })
        }),
        model.mode === "message"
          ? Field(h, {
            label: "Message",
            id: "message-pick",
            children: [
              model.message !== null
                ? h.div.class("app-picked-message").children(
                  MessageCard(h, model.message, {
                    compact: false,
                    action: [Button(h, { size: "sm", variant: "ghost" }).on("click", NominateMessage.OpenedSearch()).children("Change")]
                  })
                )
                : Button(h, { size: "md" }).class("app-find-message").attrs({ id: "message-pick", type: "button" })
                  .on("click", NominateMessage.OpenedSearch()).children(Icon(h, "magnifying-glass", { size: 15 }), "Search messages")
            ]
          })
          : model.mode === "member"
          ? Field(h, { label: "Member", id: "nominee-search", children: [memberPicker] })
          : Field(h, {
            label: "Write in",
            id: "write-in",
            aside: `${model.writeIn.length}/${limit}`,
            children: [
              h.input.class("ui-control", "ui-input").attrs({ id: "write-in", maxlength: String(limit), placeholder: "The cheese incident" })
                .value(model.writeIn).on("input", ({ value }) => NominateMessage.EditedWriteIn({ text: value }))
            ]
          }),
        model.mode === "entry" &&
          Field(h, {
            label: "Who's it about? (optional)",
            id: "linked-people",
            hint: "Link the people in it, like both halves of a couple. Rules can use this, and the same people always count as one entry.",
            children: [
              PeoplePicker(h, {
                key: "linked",
                props: { id: "linked-people", label: "Who's it about", placeholder: "Add a person", selected: model.linked, max: 10 },
                onEmit: { Changed: ({ members }) => NominateMessage.LinkedPeople({ members }) }
              })
            ]
          }),
        Field(h, {
          label: "Why? (optional)",
          id: "reason",
          children: [Textarea(h, { id: "reason", value: model.reason, rows: 2, placeholder: "Make your case", onInput: (text) => NominateMessage.EditedReason({ text }) })]
        }),
        model.error !== null && h.p.class("ui-field-error").attr("role", "alert").children(model.error),
        h.div.class("app-nominate-actions").children(
          Button(h, { variant: "primary" }).attrs({ type: "submit", disabled: model.saving ? "" : undefined, "data-track": "nominate" })
            .children(model.saving ? "Nominating…" : "Nominate")
        )
      ),
      type === "message" && MessageSearch(h, {
        key: "nominate-message-search",
        props: {
          open: model.searching,
          title: "Nominate a message",
          actionLabel: "Pick",
          marked: nominees.flatMap((n) => n.entry?.message?.id ?? []),
          markLabel: "Nominated",
          blockedAuthor: award.allow_self_nomination ? null : h.props.viewerId,
          blockedLabel: "Yours"
        },
        onEmit: {
          Picked: ({ message }) => NominateMessage.PickedMessage({ message }),
          Closed: () => NominateMessage.ClosedSearch()
        }
      }),
      type === "message" && model.message === null && MessageSuggestions(h, {
        key: "nominate-suggestions",
        props: {
          awardId: award.id,
          actionLabel: "Pick",
          marked: nominees.flatMap((n) => n.entry?.message?.id ?? []),
          markLabel: "Nominated",
          blockedAuthor: award.allow_self_nomination ? null : h.props.viewerId,
          blockedLabel: "Yours"
        },
        onEmit: { Picked: ({ message }) => NominateMessage.PickedMessage({ message }) }
      }),
      mine.length > 0 && h.div.class("app-mine").children(
        h.p.class("app-col-title").children("Your nominations"),
        h.ul.class("app-mine-list").children(
          mine.map((id) => {
            const nominee = nominees.find((n) => n.id === id)
            const name = nominee === undefined ? id : subjectName(nominee)
            return h.li.key(id).class("app-mine-row").children(
              nominee === undefined ? h.span(id) : SubjectView(h, nominee, { size: 24, compact: true }),
              Button(h, { variant: "ghost", size: "sm" }).on("click", NominateMessage.ClickedWithdraw({ id, name })).children("Withdraw")
            )
          })
        )
      )
    )
  }
})
