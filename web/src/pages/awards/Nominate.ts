import { Nominate, WithdrawNomination } from "#api/commands"
import { ListMembers } from "#api/queries"
import { Award, Member, Nominee } from "#domain/Api"
import { memberName, nomineeTypeOf, subjectName, textMaxOf } from "#domain/awards"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { MemberLine, SubjectView } from "../../components/common.ts"
import { Button, IconButton } from "../../ui/Button.ts"
import { Field, Textarea } from "../../ui/Field.ts"
import { Icon } from "../../ui/Icon.ts"
import { Segmented } from "../../ui/Segmented.ts"
import { Spinner } from "../../ui/Skeleton.ts"
import { toast } from "../../ui/Toast.ts"

const Mode = Schema.Literals(["member", "entry"])

const NominateMessage = UiSchema.TaggedEnum({
  SwitchedMode: { mode: Mode },
  EditedQuery: { q: Schema.String },
  MovedHighlight: { by: Schema.Number },
  PressedEnter: {},
  PressedEscape: {},
  PickedMember: { member: Member },
  ClearedPick: {},
  EditedReason: { text: Schema.String },
  EditedWriteIn: { text: Schema.String },
  Submitted: {},
  Nominated: { name: Schema.String },
  Failed: { message: Schema.String },
  ClickedWithdraw: { id: Schema.String, name: Schema.String },
  Withdrew: { name: Schema.String }
})

/** Nominating for one award: find a member, or write in an entry, and say why. */
export const NominatePanel = Html.component({
  name: "NominatePanel",
  props: Schema.Struct({ award: Award, nominees: Schema.Array(Nominee), viewerId: Schema.NullOr(Schema.String) }),
  model: Schema.Struct({
    mode: Mode,
    q: Schema.String,
    highlight: Schema.Number,
    picked: Schema.NullOr(Member),
    reason: Schema.String,
    writeIn: Schema.String,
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
    mode: nomineeTypeOf($.props.award) === "entry" ? "entry" as const : "member" as const,
    q: "",
    highlight: 0,
    picked: null,
    reason: "",
    writeIn: "",
    saving: false,
    error: null
  }),
  update: ($, message) => {
    const { award } = $.props
    const results = AsyncResult.isSuccess($.queries.search) ? $.queries.search.value.members : []
    return NominateMessage.match(message, {
      SwitchedMode: ({ mode }) => $.evolve({ mode, error: null }),
      EditedQuery: ({ q }) => $.evolve({ q, highlight: 0, error: null }),
      MovedHighlight: ({ by }) =>
        results.length === 0 ? $.model : $.evolve({ highlight: (($.model.highlight + by) % results.length + results.length) % results.length }),
      PressedEnter: () => {
        const member = results[$.model.highlight]
        return member === undefined ? $.model : $.evolve({ picked: member, q: "" })
      },
      PressedEscape: () => $.evolve({ q: "" }),
      PickedMember: ({ member }) => $.evolve({ picked: member, q: "", error: null }),
      ClearedPick: () => $.evolve({ picked: null }),
      EditedReason: ({ text }) => $.evolve({ reason: text }),
      EditedWriteIn: ({ text }) => $.evolve({ writeIn: text, error: null }),
      Submitted: () => {
        const { mode, picked, writeIn, reason } = $.model
        if (mode === "member" && picked === null) return $.evolve({ error: "Pick someone first." })
        if (mode === "entry" && writeIn.trim() === "") return $.evolve({ error: "Write something first." })
        if (mode === "entry" && writeIn.length > textMaxOf(award)) return $.evolve({ error: `Keep it under ${textMaxOf(award)} characters.` })
        if (mode === "member" && picked !== null && picked.id === $.props.viewerId && !award.allow_self_nomination) {
          return $.evolve({ error: "You can't nominate yourself here." })
        }
        const name = mode === "member" && picked !== null ? memberName(picked) : `“${writeIn.trim()}”`
        return $.evolve({ saving: true, error: null }).run(
          Nominate.make({
            awardId: award.id,
            nomineeId: mode === "member" ? picked?.id ?? null : null,
            text: mode === "entry" ? writeIn.trim() : null,
            reason: reason.trim()
          }).pipe(Command.match({
            onSuccess: () => NominateMessage.Nominated({ name }),
            onFailure: (error) => NominateMessage.Failed({ message: error.message })
          }))
        )
      },
      Nominated: ({ name }) =>
        $.evolve({ saving: false, picked: null, writeIn: "", reason: "", q: "" })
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
      : h.div.class("app-combobox").children(
        h.span.class("ui-input-wrap").children(
          h.span.class("ui-input-lead").children(Icon(h, "magnifying-glass", { size: 15 })),
          h.input.class("ui-control", "ui-input").attrs({
            id: "nominee-search",
            type: "text",
            role: "combobox",
            autocomplete: "off",
            placeholder: "Search members",
            "aria-expanded": listOpen ? "true" : "false",
            "aria-controls": "nominee-options",
            "aria-activedescendant": listOpen && results[model.highlight] !== undefined ? `opt-${results[model.highlight]!.id}` : undefined
          }).value(model.q)
            .on("input", ({ value }) => NominateMessage.EditedQuery({ q: value }))
            .on("keydown", ({ key }) =>
              key === "ArrowDown" ? NominateMessage.MovedHighlight({ by: 1 })
              : key === "ArrowUp" ? NominateMessage.MovedHighlight({ by: -1 })
              : key === "Enter" ? NominateMessage.PressedEnter()
              : key === "Escape" ? NominateMessage.PressedEscape()
              : undefined, { preventDefault: true })
        ),
        listOpen &&
          h.ul.class("app-combobox-list", "ui-popup").attrs({ id: "nominee-options", role: "listbox", "aria-label": "Members" }).children(
            AsyncResult.isInitial(search) || (AsyncResult.isSuccess(search) && search.waiting && results.length === 0)
              ? h.li.class("app-combobox-note").children(Spinner(h, { size: 14 }), "Searching…")
              : results.length === 0
              ? h.li.class("app-combobox-note").children("No one by that name.")
              : results.map((member, i) =>
                h.li.key(member.id).class("app-combobox-option").attrs({
                  id: `opt-${member.id}`,
                  role: "option",
                  "aria-selected": i === model.highlight ? "true" : "false",
                  "data-highlighted": i === model.highlight ? "" : undefined
                }).on("click", NominateMessage.PickedMember({ member })).children(
                  MemberLine(h, member, { size: 24, sub: `@${member.username}` }),
                  nominees.some((n) => n.id === member.id) && h.span.class("app-count").children("Nominated")
                )
              )
          )
      )

    return h.section.class("app-nominate").attr("aria-label", "Nominate").children(
      h.div.class("app-ballot-head").children(
        h.div.class("app-ballot-head-text").children(
          h.h2.class("ui-section").children("Nominate"),
          h.p.class("app-ballot-help").children(
            type === "entry" ? "Write in something that deserves this." : type === "mixed" ? "Nominate a member, or write something in." : "Who deserves this? Add a reason if you like."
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
        model.mode === "member"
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
