import { AdminWrite } from "#api/commands"
import { GetRuleReference, GetSeason, ListRules, TestRule } from "#api/queries"
import { type Rule, RuleKind } from "#domain/Api"
import { applyCompletion, completeRule } from "#domain/ruleComplete"
import { tokenizeRule } from "#domain/ruleLanguage"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { MemberLine } from "../../components/common.ts"
import { Badge } from "../../ui/Badge.ts"
import { Button } from "../../ui/Button.ts"
import { CodeEditor } from "../../ui/CodeEditor.ts"
import { Field, Input } from "../../ui/Field.ts"
import { count } from "../../ui/format.ts"
import { Icon } from "../../ui/Icon.ts"
import { Box, ErrorState } from "../../ui/Page.ts"
import { Segmented } from "../../ui/Segmented.ts"
import { Select } from "../../ui/Select.ts"
import { Skeleton, Spinner } from "../../ui/Skeleton.ts"
import { Switch } from "../../ui/Switch.ts"
import { Table, Td, Tr } from "../../ui/Table.ts"
import { toast } from "../../ui/Toast.ts"

const RuleDraft = Schema.Struct({
  name: Schema.String,
  kind: RuleKind,
  award_id: Schema.NullOr(Schema.Number),
  expression: Schema.String,
  message: Schema.String,
  enabled: Schema.Boolean
})
type RuleDraft = typeof RuleDraft.Type

const blank: RuleDraft = { name: "", kind: "voter", award_id: null, expression: "", message: "", enabled: true }
const draftOf = (r: Rule): RuleDraft => ({
  name: r.name,
  kind: r.kind,
  award_id: r.award_id,
  expression: r.expression,
  message: r.message ?? "",
  enabled: r.enabled
})

const RulesMessage = UiSchema.TaggedEnum({
  LoadedRules: { first: Schema.NullOr(Schema.Number) },
  Selected: { id: Schema.Number },
  ClickedNew: {},
  Edited: { draft: RuleDraft },
  EditedExpression: { value: Schema.String, caret: Schema.NullOr(Schema.Number), inputType: Schema.String },
  MovedCaret: { caret: Schema.Number },
  OpenedSuggestions: { caret: Schema.Number },
  MovedPick: { by: Schema.Number },
  Accepted: { index: Schema.Number },
  ClosedSuggestions: {},
  BlurredExpression: {},
  PressedTab: { start: Schema.Number, end: Schema.Number },
  Placed: {},
  ClickedSave: {},
  Saved: { created: Schema.Boolean },
  Failed: { message: Schema.String, position: Schema.NullOr(Schema.Number) },
  Toggled: { id: Schema.Number, enabled: Schema.Boolean },
  ClickedDelete: {},
  Deleted: {},
  Wrote: { title: Schema.String },
  FilteredFilter: { filter: Schema.Literals(["all", "passed", "failed"]) }
})

const Expression = Html.ref("RuleExpression", "textarea")
const INDENT = "  "

const kindLabel = { voter: "Who can vote", nominee: "Who can be nominated", weight: "Vote weight" } as const
const kindHelp = {
  voter: "True lets a member vote. False blocks them, with your message as the reason.",
  nominee: "True lets someone be nominated or stay on the ballot.",
  weight: "A number. Each ballot counts this many times; 1 is normal."
} as const

const valueText = (value: unknown) =>
  value === null || value === undefined ? "null" : typeof value === "string" ? JSON.stringify(value) : typeof value === "object" ? JSON.stringify(value) : String(value)

/** Rule editing with live feedback: the expression is parsed and tried on every member as you type. */
export const RulesTab = Html.component({
  name: "RulesTab",
  props: Schema.Struct({ seasonId: Schema.Number, seasonSlug: Schema.String }),
  model: Schema.Struct({
    selected: Schema.NullOr(Schema.Number),
    loaded: Schema.Boolean,
    draft: RuleDraft,
    saving: Schema.Boolean,
    error: Schema.NullOr(Schema.Struct({ message: Schema.String, position: Schema.NullOr(Schema.Number) })),
    filter: Schema.Literals(["all", "passed", "failed"]),
    caret: Schema.Number,
    suggest: Schema.Boolean,
    pick: Schema.Number,
    escaped: Schema.Boolean
  }),
  message: RulesMessage,
  queries: {
    rules: {
      query: ListRules,
      args: ({ props }) => ({ seasonId: props.seasonId }),
      onChange: (result) =>
        AsyncResult.isSuccess(result) ? RulesMessage.LoadedRules({ first: [...result.value.rules].sort((a, b) => a.position - b.position)[0]?.id ?? null }) : undefined
    },
    reference: { query: GetRuleReference, args: () => ({}) },
    season: { query: GetSeason, args: ({ props }) => ({ slug: props.seasonSlug }) },
    test: {
      query: TestRule,
      debounce: "350 millis",
      args: ({ props, model }) =>
        model.draft.expression.trim() === ""
          ? undefined
          : { kind: model.draft.kind, expression: model.draft.expression, awardId: model.draft.award_id, seasonId: props.seasonId, voterId: null }
    }
  }
}).make({
  init: () => ({
    selected: null,
    loaded: false,
    draft: blank,
    saving: false,
    error: null,
    filter: "all" as const,
    caret: 0,
    suggest: false,
    pick: 0,
    escaped: false
  }),
  update: ($, message) => {
    const rules = AsyncResult.isSuccess($.queries.rules) ? $.queries.rules.value.rules : []
    const ruleBy = (id: number) => rules.find((r) => r.id === id)
    const reference = AsyncResult.isSuccess($.queries.reference) ? $.queries.reference.value : null
    const expression = $.model.draft.expression
    const place = (value: string, caret: number, suggest: boolean) =>
      $.evolve({ draft: { ...$.model.draft, expression: value }, caret, suggest, pick: 0, escaped: false, error: null })
        .run(HtmlCommand.select(Expression, () => RulesMessage.Placed(), { start: caret }))
    return RulesMessage.match(message, {
      LoadedRules: ({ first }) => {
        if ($.model.loaded) return $.model
        const rule = first === null ? undefined : ruleBy(first)
        return $.evolve({ loaded: true, selected: rule?.id ?? null, draft: rule === undefined ? blank : draftOf(rule) })
      },
      Selected: ({ id }) => {
        const rule = ruleBy(id)
        return rule === undefined ? $.model : $.evolve({ selected: id, draft: draftOf(rule), error: null })
      },
      ClickedNew: () => $.evolve({ selected: null, draft: { ...blank, name: "New rule", expression: "voter.days_in_server >= 7" }, error: null }),
      Edited: ({ draft }) => $.evolve({ draft, error: null, ...(draft.expression === expression ? {} : { suggest: false }) }),
      EditedExpression: ({ value, caret, inputType }) =>
        $.evolve({
          draft: { ...$.model.draft, expression: value },
          caret: caret ?? value.length,
          suggest: inputType === "insertText" || ($.model.suggest && inputType.startsWith("delete")),
          pick: 0,
          escaped: false,
          error: null
        }),
      MovedCaret: ({ caret }) => (caret === $.model.caret ? $.model : $.evolve({ caret, suggest: false })),
      OpenedSuggestions: ({ caret }) => $.evolve({ caret, suggest: true, pick: 0 }),
      MovedPick: ({ by }) => {
        const count = completeRule(expression, $.model.caret, reference)?.items.length ?? 0
        return count === 0 ? $.model : $.evolve({ pick: ((($.model.pick + by) % count) + count) % count })
      },
      Accepted: ({ index }) => {
        const completions = completeRule(expression, $.model.caret, reference)
        const item = completions?.items[Math.min(index, completions.items.length - 1)]
        if (completions === null || item === undefined) return $.evolve({ suggest: false })
        const next = applyCompletion(expression, completions, item)
        return place(next.value, next.caret, false)
      },
      ClosedSuggestions: () => $.evolve({ suggest: false, escaped: !$.model.suggest }),
      BlurredExpression: () => $.evolve({ suggest: false, escaped: false }),
      PressedTab: ({ start, end }) => place(expression.slice(0, start) + INDENT + expression.slice(end), start + INDENT.length, false),
      Placed: () => $.model,
      ClickedSave: () => {
        const d = $.model.draft
        if (d.name.trim() === "") return $.evolve({ error: { message: "Give the rule a name.", position: null } })
        const body = {
          name: d.name.trim(),
          kind: d.kind,
          scope: d.award_id === null ? "season" : "award",
          season_id: $.props.seasonId,
          award_id: d.award_id,
          expression: d.expression,
          message: d.message.trim() === "" ? null : d.message.trim(),
          enabled: d.enabled
        }
        const created = $.model.selected === null
        return $.evolve({ saving: true }).run(AdminWrite.make({
          method: created ? "POST" : "PATCH",
          path: created ? "/api/admin/rules" : `/api/admin/rules/${$.model.selected}`,
          body,
          touches: ["rules", "awards", "seasons"]
        }).pipe(Command.match({
          onSuccess: () => RulesMessage.Saved({ created }),
          onFailure: (e) => RulesMessage.Failed({ message: e.message, position: e.position })
        })))
      },
      Saved: ({ created }) =>
        $.evolve({ saving: false, ...(created ? { loaded: false } : {}) }).send(ToastProvider, toast("success", created ? "Rule added" : "Rule saved")),
      Failed: ({ message, position }) => $.evolve({ saving: false, error: { message, position } }),
      Toggled: ({ id, enabled }) =>
        $.evolve(id === $.model.selected ? { draft: { ...$.model.draft, enabled } } : {}).run(AdminWrite.make({
          method: "PATCH",
          path: `/api/admin/rules/${id}`,
          body: { enabled },
          touches: ["rules", "awards", "seasons"]
        }).pipe(Command.match({
          onSuccess: () => RulesMessage.Wrote({ title: enabled ? "Rule on" : "Rule off" }),
          onFailure: (e) => RulesMessage.Failed({ message: e.message, position: null })
        }))),
      ClickedDelete: () =>
        $.model.selected === null
          ? $.evolve({ draft: blank })
          : $.evolve({ saving: true }).run(AdminWrite.make({
            method: "DELETE",
            path: `/api/admin/rules/${$.model.selected}`,
            touches: ["rules", "awards", "seasons"]
          }).pipe(Command.match({
            onSuccess: () => RulesMessage.Deleted(),
            onFailure: (e) => RulesMessage.Failed({ message: e.message, position: null })
          }))),
      Deleted: () => $.evolve({ saving: false, loaded: false, selected: null }).send(ToastProvider, toast("info", "Rule deleted")),
      Wrote: ({ title }) => $.send(ToastProvider, toast("success", title)),
      FilteredFilter: ({ filter }) => $.evolve({ filter })
    })
  },
  view: (h, model) => {
    const d = model.draft
    const set = (patch: Partial<RuleDraft>) => RulesMessage.Edited({ draft: { ...d, ...patch } })
    const rules = AsyncResult.isSuccess(h.queries.rules) ? [...h.queries.rules.value.rules].sort((a, b) => a.position - b.position) : null
    const awards = AsyncResult.isSuccess(h.queries.season) ? h.queries.season.value.awards : []
    const reference = AsyncResult.isSuccess(h.queries.reference) ? h.queries.reference.value : null
    const test = h.queries.test
    const tested = AsyncResult.isSuccess(test) ? test.value : null
    const parseError = tested !== null && !tested.ok && tested.error !== null ? tested.error : null
    const shownError = model.error?.position !== null && model.error !== null ? model.error : parseError
    const saved = model.selected === null ? null : rules?.find((r) => r.id === model.selected) ?? null
    const dirty = saved === null || JSON.stringify(draftOf(saved)) !== JSON.stringify(d)
    const testing = AsyncResult.isInitial(test) && d.expression.trim() !== "" || (AsyncResult.isSuccess(test) && test.waiting)
    const completions = model.suggest ? completeRule(d.expression, model.caret, reference) : null
    const pick = completions === null ? 0 : Math.min(model.pick, completions.items.length - 1)
    const onKeyDown = (k: Html.KeyPayload) => {
      if (k.composing) return undefined
      if (completions !== null) {
        if (k.key === "ArrowDown") return RulesMessage.MovedPick({ by: 1 })
        if (k.key === "ArrowUp") return RulesMessage.MovedPick({ by: -1 })
        if ((k.key === "Tab" && !k.shift) || k.key === "Enter") return RulesMessage.Accepted({ index: pick })
        if (k.key === "Escape") return RulesMessage.ClosedSuggestions()
      }
      if (k.key === "Escape") return RulesMessage.ClosedSuggestions()
      if (k.key === " " && k.ctrl && k.selectionStart !== null) return RulesMessage.OpenedSuggestions({ caret: k.selectionStart })
      if (k.key === "Tab" && !k.shift && !k.ctrl && !k.alt && !k.meta && !model.escaped && k.selectionStart !== null) {
        return RulesMessage.PressedTab({ start: k.selectionStart, end: k.selectionEnd ?? k.selectionStart })
      }
      return undefined
    }
    const results = tested === null ? [] : tested.results.filter((r) => model.filter === "all" || (model.filter === "passed" ? r.passed : !r.passed))

    return h.div.class("app-admin-split").children(
      h.div.class("app-admin-list").children(
        h.div.class("app-admin-list-head").children(
          h.span.class("app-col-title").children(rules === null ? "Rules" : `${rules.length} rules`),
          Button(h, { size: "sm" }).on("click", RulesMessage.ClickedNew()).children(Icon(h, "plus", { size: 13, weight: "bold" }), "New")
        ),
        rules === null
          ? Skeleton(h, { width: "100%", height: 120, radius: 12 })
          : h.ol.class("app-admin-items").children(
            rules.map((r) =>
              h.li.key(String(r.id)).class("app-admin-item").attr("data-active", r.id === model.selected ? "" : undefined).children(
                h.button.class("app-admin-item-main").attrs({ type: "button", "aria-current": r.id === model.selected ? "true" : undefined })
                  .on("click", RulesMessage.Selected({ id: r.id })).children(
                    h.span.class("app-admin-item-text").children(
                      h.span.class("app-admin-item-title").attr("data-off", r.enabled ? undefined : "").children(r.name),
                      h.span.class("app-member-sub").children(
                        kindLabel[r.kind],
                        " · ",
                        r.award_id === null ? "Whole season" : awards.find((a) => a.id === r.award_id)?.title ?? `Award ${r.award_id}`
                      )
                    )
                  ),
                Switch(h, { label: `${r.name} on`, checked: r.enabled, onToggle: (enabled) => RulesMessage.Toggled({ id: r.id, enabled }) })
              )
            ),
            model.selected === null && model.loaded &&
              h.li.key("new").class("app-admin-item").attr("data-active", "").children(
                h.span.class("app-admin-item-main").children(h.span.class("app-admin-item-title").children(d.name || "New rule"), h.span.class("app-new-tag").children("Draft"))
              )
          )
      ),
      h.div.class("app-editor").children(
        Box(h, { title: model.selected === null ? "New rule" : "Edit rule" }).children(
          h.div.class("app-box-pad", "app-form-grid").children(
            h.div.class("app-form-row").children(
              Field(h, { label: "Name", id: "r-name", children: [Input(h, { id: "r-name", value: d.name, onInput: (name) => set({ name }) })] }),
              Field(h, {
                label: "Applies to",
                children: [
                  Select(h, {
                    key: "scope",
                    props: {
                      label: "Applies to",
                      value: d.award_id === null ? "" : String(d.award_id),
                      options: [{ value: "", label: "Whole season" }, ...awards.map((a) => ({ value: String(a.id), label: `${a.emoji ?? ""} ${a.title}`.trim() }))]
                    },
                    onEmit: { Picked: ({ value }) => set({ award_id: value === "" ? null : Number(value) }) }
                  })
                ]
              })
            ),
            Field(h, {
              label: "Kind",
              hint: kindHelp[d.kind],
              children: [
                Segmented(h, {
                  key: "kind",
                  label: "Kind",
                  value: d.kind,
                  full: true,
                  options: [{ value: "voter", label: "Voter" }, { value: "nominee", label: "Nominee" }, { value: "weight", label: "Weight" }],
                  onChange: (v) => set({ kind: RuleKind.literals.find((k) => k === v) ?? "voter" })
                })
              ]
            }),
            Field(h, {
              label: "Expression",
              id: "r-expr",
              children: [
                CodeEditor(h, {
                  id: "r-expr",
                  label: "Expression",
                  language: "GFH rules",
                  value: d.expression,
                  tokenize: tokenizeRule,
                  placeholder: "voter.days_in_server >= 30",
                  error: shownError,
                  status: testing ? "Checking…" : tested?.ok === true ? "Looks good" : "Ctrl+Space for suggestions",
                  ref: Expression,
                  onInput: (value, { caret, inputType }) => RulesMessage.EditedExpression({ value, caret, inputType }),
                  onKeyDown,
                  onCaret: (caret) => RulesMessage.MovedCaret({ caret }),
                  onBlur: RulesMessage.BlurredExpression(),
                  suggestions: completions === null ? null : {
                    items: completions.items,
                    active: pick,
                    caret: completions.to,
                    onPick: (index) => RulesMessage.Accepted({ index })
                  }
                })
              ]
            }),
            d.kind !== "weight" &&
              Field(h, {
                label: "Message",
                id: "r-msg",
                hint: "Shown to people the rule blocks.",
                children: [Input(h, { id: "r-msg", value: d.message, placeholder: "You need 30 days in the server to vote.", onInput: (message) => set({ message }) })]
              }),
            h.div.class("app-switch-rows").children(Switch(h, { label: "On", showLabel: true, checked: d.enabled, onToggle: (enabled) => set({ enabled }) }))
          )
        ),
        Box(h, {
          title: "Test",
          description: "Your expression, tried on every member as you type.",
          aside: [
            Segmented(h, {
              key: "filter",
              label: "Show",
              value: model.filter,
              options: [{ value: "all", label: "All" }, { value: "passed", label: d.kind === "weight" ? "Numbers" : "Pass" }, { value: "failed", label: "Fail" }],
              onChange: (v) => RulesMessage.FilteredFilter({ filter: v === "passed" ? "passed" : v === "failed" ? "failed" : "all" })
            })
          ]
        }).children(
          d.expression.trim() === ""
            ? h.p.class("app-box-pad", "app-count").children("Write an expression to test it.")
            : tested === null
            ? AsyncResult.isFailure(test) ? ErrorState(h, { message: "The test couldn't run." }) : h.div.class("app-box-pad", "app-test-wait").children(Spinner(h, { size: 14 }), "Testing…")
            : !tested.ok
            ? h.div.class("app-box-pad", "app-test-error").children(Icon(h, "warning-circle", { size: 16, weight: "fill" }), tested.error?.message ?? "The expression doesn't parse.")
            : h.div.class("app-test").attr("aria-busy", testing ? "true" : "false").children(
              h.div.class("app-test-summary").children(
                h.span.class("app-test-stat").children(h.strong(count(tested.summary.evaluated)), " members"),
                h.span.class("app-test-stat", "app-test-pass").children(h.strong(count(tested.summary.passed)), d.kind === "weight" ? " numbers" : " pass"),
                h.span.class("app-test-stat", "app-test-fail").children(h.strong(count(tested.summary.failed)), " fail"),
                tested.summary.errors > 0 && h.span.class("app-test-stat", "app-test-err").children(h.strong(count(tested.summary.errors)), " errors")
              ),
              Table(h, {
                minWidth: 460,
                head: [{ label: "Member" }, { label: "Result", width: 140 }, { label: "", width: 70, end: true }],
                rows: results.slice(0, 60).map((r) =>
                  Tr(h, r.member.id).children(
                    Td(h).children(MemberLine(h, r.member, { size: 20 })),
                    Td(h, { dim: true }).children(h.code.class("app-test-value").children(r.error ?? valueText(r.value))),
                    Td(h, { end: true }).children(
                      Badge(h, { tone: r.error !== null ? "red" : r.passed ? "green" : "neutral" }).children(r.error !== null ? "Error" : r.passed ? (d.kind === "weight" ? "OK" : "Pass") : "Fail")
                    )
                  )
                )
              }),
              results.length > 60 && h.p.class("app-count", "app-box-pad").children(`And ${results.length - 60} more.`)
            )
        ),
        reference !== null &&
          Box(h, { title: "Reference" }).children(
            h.div.class("app-box-pad", "app-reference").children(
              h.div.children(
                h.p.class("app-col-title").children("Variables"),
                h.dl.class("app-ref-list").children(
                  reference.variables.map((v) =>
                    h.div.key(v.name).children(
                      h.dt.children(h.code(v.name), h.span.class("app-ref-type").children(v.type)),
                      h.dd(v.doc)
                    )
                  )
                )
              ),
              h.div.children(
                h.p.class("app-col-title").children("Functions"),
                h.dl.class("app-ref-list").children(
                  reference.functions.map((f) => h.div.key(f.name).children(h.dt.children(h.code(f.signature)), h.dd(f.doc)))
                ),
                h.p.class("app-col-title").children("Examples"),
                h.ul.class("app-ref-examples").children(
                  reference.examples.map((e, i) =>
                    h.li.key(String(i)).children(
                      h.button.class("app-ref-example").attrs({ type: "button", title: "Use this" })
                        .on("click", set({ expression: e.expression, kind: RuleKind.literals.find((k) => k === e.kind) ?? d.kind }))
                        .children(h.code(e.expression), h.span(e.doc))
                    )
                  )
                )
              )
            )
          ),
        h.div.class("app-ballot-bar", "app-editor-bar").children(
          h.div.class("app-ballot-status").children(
            model.error !== null
              ? h.span.class("app-ballot-notice").children(Icon(h, "warning-circle", { size: 14, weight: "fill" }), model.error.message)
              : dirty ? h.span.class("app-ballot-dirty").children(h.span.class("app-dirty-dot"), "Unsaved changes") : h.span("All saved.")
          ),
          h.div.class("app-ballot-actions").children(
            Button(h, { variant: "danger" }).attr("disabled", model.saving ? "" : undefined).on("click", RulesMessage.ClickedDelete())
              .children(model.selected === null ? "Discard" : "Delete"),
            Button(h, { variant: "primary" }).attr("disabled", model.saving || !dirty || parseError !== null ? "" : undefined)
              .on("click", RulesMessage.ClickedSave()).children(model.saving ? "Saving…" : model.selected === null ? "Add rule" : "Save")
          )
        )
      )
    )
  }
})
