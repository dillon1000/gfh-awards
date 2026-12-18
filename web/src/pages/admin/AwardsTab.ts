import { AdminWrite } from "#api/commands"
import { GetAward, GetSeason, ListHiddenEntries, ListMembers } from "#api/queries"
import { Award, DEFAULT_TIERS, DiscordMessage, Member, Method, NomineeSource, NomineeType, RankedMode, Tier } from "#domain/Api"
import { entryIdOf, memberName, methodLabel, nomineeTypeOf, rankedModeOf, subjectName, textMaxOf, tiersOf } from "#domain/awards"
import { awardHref } from "#routes"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { MemberLine, SubjectView } from "../../components/common.ts"
import { MemberSearch } from "../../components/MemberSearch.ts"
import { MessageSearch } from "../../components/MessageSearch.ts"
import { MessageSuggestions } from "../../components/MessageSuggestions.ts"
import { PeoplePicker } from "../../components/PeoplePicker.ts"
import { Avatar } from "../../ui/Avatar.ts"
import { Button, IconButton, LinkButton } from "../../ui/Button.ts"
import { ColorPicker } from "../../ui/ColorPicker.ts"
import { Field, Input, Textarea } from "../../ui/Field.ts"
import { Icon } from "../../ui/Icon.ts"
import { Box, Empty, ErrorState } from "../../ui/Page.ts"
import { Segmented } from "../../ui/Segmented.ts"
import { Select } from "../../ui/Select.ts"
import { Skeleton } from "../../ui/Skeleton.ts"
import { Switch } from "../../ui/Switch.ts"
import { toast } from "../../ui/Toast.ts"
import { readableOn } from "../awards/tierColor.ts"

const AwardDraft = Schema.Struct({
  title: Schema.String,
  slug: Schema.String,
  emoji: Schema.String,
  description: Schema.String,
  search_description: Schema.String,
  method: Method,
  ranked_mode: RankedMode,
  max_choices: Schema.Number,
  score_max: Schema.Number,
  tiers: Schema.Array(Tier),
  text_max_length: Schema.Number,
  nominee_type: NomineeType,
  nominee_source: NomineeSource,
  min_nominations: Schema.Number,
  nominations_per_voter: Schema.Number,
  allow_self_vote: Schema.Boolean,
  allow_self_nomination: Schema.Boolean
})
type AwardDraft = typeof AwardDraft.Type

const draftOf = (a: Award): AwardDraft => ({
  title: a.title,
  slug: a.slug,
  emoji: a.emoji ?? "",
  description: a.description ?? "",
  search_description: a.search_description ?? "",
  method: a.method,
  ranked_mode: rankedModeOf(a),
  max_choices: a.max_choices,
  score_max: a.score_max,
  tiers: tiersOf(a),
  text_max_length: textMaxOf(a),
  nominee_type: nomineeTypeOf(a),
  nominee_source: a.nominee_source,
  min_nominations: a.min_nominations,
  nominations_per_voter: a.nominations_per_voter,
  allow_self_vote: a.allow_self_vote,
  allow_self_nomination: a.allow_self_nomination
})

const SWATCHES = ["#ff7f7f", "#ffbf7f", "#ffdf7f", "#ffff7f", "#bfff7f", "#7fff7f", "#7fffff", "#7fbfff", "#7f7fff", "#ff7fff", "#bf7fbf", "#3b3b3b"]

const slugify = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48)

const problemsOf = (d: AwardDraft): ReadonlyArray<string> => {
  const out: Array<string> = []
  if (d.title.trim() === "") out.push("Give it a title.")
  if (!/^[a-z0-9-]+$/.test(d.slug)) out.push("The slug can only have a-z, 0-9 and dashes.")
  if (d.max_choices < 1) out.push("Picks must be at least 1.")
  if (d.method === "score" && (d.score_max < 2 || d.score_max > 10)) out.push("The score scale must be 2 to 10.")
  if (d.method === "tier") {
    if (d.tiers.length < 2) out.push("A tier list needs at least 2 tiers.")
    if (d.tiers.some((t) => t.label.trim() === "")) out.push("Every tier needs a label.")
    if (new Set(d.tiers.map((t) => t.key)).size !== d.tiers.length) out.push("Tier labels must be different.")
  }
  if ((d.method === "text" || d.nominee_type === "entry" || d.nominee_type === "mixed") && (d.text_max_length < 10 || d.text_max_length > 500)) {
    out.push("Text length must be 10 to 500.")
  }
  return out
}

const EditorMessage = UiSchema.TaggedEnum({
  Edited: { draft: AwardDraft },
  ClickedSave: {},
  Saved: {},
  Failed: { message: Schema.String },
  ClickedReset: {},
  ClickedDelete: {},
  ClickedConfirmDelete: {},
  Deleted: {},
  EditedSearch: { q: Schema.String },
  ClickedAddMember: { id: Schema.String, name: Schema.String },
  EditedEntry: { text: Schema.String },
  LinkedPeople: { members: Schema.Array(Member) },
  ClickedUnlink: { entryId: Schema.Number, memberIds: Schema.Array(Schema.String), name: Schema.String },
  SubmittedEntry: {},
  ClickedRemoveNominee: { id: Schema.String },
  ClickedHideEntry: { entryId: Schema.Number },
  ClickedRestoreEntry: { entryId: Schema.Number, name: Schema.String },
  OpenedSearch: {},
  ClosedSearch: {},
  PickedMessage: { message: DiscordMessage },
  Wrote: { title: Schema.String }
})

const write = (method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown) =>
  AdminWrite.make({ method, path, ...(body === undefined ? {} : { body }), touches: ["seasons", "awards", "results"] })

/** One award's settings, with its tier list and fixed nominees. Keyed by award, so it starts from the saved award. */
export const AwardEditor = Html.component({
  name: "AwardEditor",
  props: Schema.Struct({ award: Award, seasonSlug: Schema.String }),
  model: Schema.Struct({
    draft: AwardDraft,
    saving: Schema.Boolean,
    confirming: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
    q: Schema.String,
    entry: Schema.String,
    links: Schema.Array(Member),
    searching: Schema.Boolean
  }),
  message: EditorMessage,
  queries: {
    detail: { query: GetAward, args: ({ props }) => ({ id: props.award.id }) },
    hidden: { query: ListHiddenEntries, args: ({ props }) => ({ awardId: props.award.id }) },
    search: {
      query: ListMembers,
      debounce: "200 millis",
      args: ({ model }) => (model.q.trim() === "" ? undefined : { q: model.q.trim(), role: "", limit: 6, offset: 0 })
    }
  }
}).make({
  init: ($) => ({ draft: draftOf($.props.award), saving: false, confirming: false, error: null, q: "", entry: "", links: [], searching: false }),
  update: ($, message) => {
    const id = $.props.award.id
    const done = (title: string) => Command.match({
      onSuccess: () => EditorMessage.Wrote({ title }),
      onFailure: (e: { readonly message: string }) => EditorMessage.Failed({ message: e.message })
    })
    return EditorMessage.match(message, {
      Edited: ({ draft }) => $.evolve({ draft, error: null }),
      ClickedSave: () => {
        const problems = problemsOf($.model.draft)
        if (problems.length > 0) return $.evolve({ error: problems[0] ?? null })
        const d = $.model.draft
        return $.evolve({ saving: true, error: null }).run(
          write("PATCH", `/api/admin/awards/${id}`, {
            ...d,
            emoji: d.emoji === "" ? null : d.emoji,
            description: d.description === "" ? null : d.description
          }).pipe(Command.match({
            onSuccess: () => EditorMessage.Saved(),
            onFailure: (e) => EditorMessage.Failed({ message: e.message })
          }))
        )
      },
      Saved: () => $.evolve({ saving: false }).send(ToastProvider, toast("success", "Award saved")),
      Failed: ({ message }) => $.evolve({ saving: false, error: message }).send(ToastProvider, toast("error", "That didn't work", { description: message })),
      ClickedReset: () => $.evolve({ draft: draftOf($.props.award), error: null }),
      ClickedDelete: () => $.evolve({ confirming: !$.model.confirming }),
      ClickedConfirmDelete: () =>
        $.evolve({ saving: true }).run(write("DELETE", `/api/admin/awards/${id}`).pipe(Command.match({
          onSuccess: () => EditorMessage.Deleted(),
          onFailure: (e) => EditorMessage.Failed({ message: e.message })
        }))),
      Deleted: () => $.evolve({ saving: false, confirming: false }).send(ToastProvider, toast("info", "Award deleted")),
      EditedSearch: ({ q }) => $.evolve({ q }),
      ClickedAddMember: ({ id: nomineeId, name }) =>
        $.evolve({ q: "" }).run(write("POST", `/api/admin/awards/${id}/nominees`, { nominee_id: nomineeId }).pipe(done(`Added ${name}`))),
      EditedEntry: ({ text }) => $.evolve({ entry: text }),
      LinkedPeople: ({ members }) => $.evolve({ links: members }),
      SubmittedEntry: () => {
        const text = $.model.entry.trim()
        if (text === "") return $.model
        const memberIds = $.model.links.map((m) => m.id)
        return $.evolve({ entry: "", links: [] }).run(
          write("POST", `/api/admin/awards/${id}/nominees`, memberIds.length === 0 ? { text } : { text, member_ids: memberIds })
            .pipe(done("Entry added"))
        )
      },
      ClickedUnlink: ({ entryId, memberIds, name }) =>
        $.run(AdminWrite.make({
          method: "PUT",
          path: `/api/admin/entries/${entryId}/members`,
          body: { member_ids: memberIds },
          touches: ["seasons", "awards", "results"]
        }).pipe(done(`Unlinked ${name}`))),
      ClickedRemoveNominee: ({ id: nomineeId }) =>
        $.run(write("DELETE", `/api/admin/awards/${id}/nominees/${encodeURIComponent(nomineeId)}`).pipe(done("Removed from the ballot"))),
      ClickedHideEntry: ({ entryId }) =>
        $.run(write("DELETE", `/api/admin/entries/${entryId}`).pipe(done("Entry hidden. Restore it under Hidden entries."))),
      ClickedRestoreEntry: ({ entryId, name }) =>
        $.run(write("POST", `/api/admin/entries/${entryId}/restore`).pipe(done(`Restored ${name}`))),
      OpenedSearch: () => $.evolve({ searching: true }),
      ClosedSearch: () => $.evolve({ searching: false }),
      PickedMessage: ({ message }) =>
        $.evolve({ searching: false }).run(
          write("POST", `/api/admin/awards/${id}/nominees`, { message_id: message.id, channel_id: message.channel_id })
            .pipe(done(`Added ${message.author.display_name ?? message.author.username ?? "their"}'s message`))
        ),
      Wrote: ({ title }) => $.send(ToastProvider, toast("success", title))
    })
  },
  view: (h, model) => {
    const { award, seasonSlug } = h.props
    const d = model.draft
    const set = (patch: Partial<AwardDraft>) => EditorMessage.Edited({ draft: { ...d, ...patch } })
    const num = (value: string, fallback: number) => (Number.isFinite(Number(value)) && value !== "" ? Math.round(Number(value)) : fallback)
    const dirty = JSON.stringify(d) !== JSON.stringify(draftOf(award))
    const textual = d.method === "text" || d.nominee_type === "entry" || d.nominee_type === "mixed" || (d.nominee_source === "open" && d.nominee_type !== "message")
    const messages = d.nominee_type === "message"
    const nominees = AsyncResult.isSuccess(h.queries.detail) ? h.queries.detail.value.nominees : null
    const results = AsyncResult.isSuccess(h.queries.search) ? h.queries.search.value.members : []

    const setTier = (i: number, patch: Partial<Tier>) => set({ tiers: d.tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)) })
    const moveTier = (i: number, by: number) => {
      const tiers = [...d.tiers]
      const [t] = tiers.splice(i, 1)
      if (t !== undefined) tiers.splice(Math.max(0, Math.min(tiers.length, i + by)), 0, t)
      return set({ tiers })
    }
    const nextKey = () => {
      const used = new Set(d.tiers.map((t) => t.key))
      return "SABCDEFGHIJKLMNOPQRTUVWXYZ".split("").find((k) => !used.has(k)) ?? `T${d.tiers.length + 1}`
    }

    const tierEditor = h.div.class("app-tier-editor").children(
      h.ol.class("app-tier-edit-list").children(
        d.tiers.map((tier, i) =>
          h.li.key(tier.key).class("app-tier-edit-row").children(
            h.span.class("app-tier-edit-swatch").style({ backgroundColor: tier.color, color: readableOn(tier.color) }).children(tier.label || "?"),
            ColorPicker(h, {
              key: `color-${tier.key}`,
              props: { value: tier.color, label: `${tier.label} colour`, swatches: SWATCHES },
              onEmit: { Changed: ({ value }) => setTier(i, { color: value }) }
            }),
            Input(h, { value: tier.label, placeholder: "Label", onInput: (label) => setTier(i, { label, key: tier.key }) })
              .attrs({ "aria-label": "Label", maxlength: "12" }).class("app-tier-edit-label"),
            h.span.class("app-tier-edit-points").children(
              Input(h, { type: "number", value: String(tier.points), onInput: (v) => setTier(i, { points: num(v, tier.points) }) })
                .attrs({ "aria-label": "Points", step: "1" }),
              h.span.class("app-count").children("pts")
            ),
            h.span.class("app-rank-actions").children(
              IconButton(h, { label: "Move up", size: "sm" }).attr("disabled", i === 0 ? "" : undefined).on("click", moveTier(i, -1)).children(Icon(h, "arrow-up", { size: 14 })),
              IconButton(h, { label: "Move down", size: "sm" }).attr("disabled", i === d.tiers.length - 1 ? "" : undefined).on("click", moveTier(i, 1)).children(Icon(h, "arrow-down", { size: 14 })),
              IconButton(h, { label: "Remove tier", size: "sm" }).attr("disabled", d.tiers.length <= 2 ? "" : undefined)
                .on("click", set({ tiers: d.tiers.filter((_, j) => j !== i) })).children(Icon(h, "trash", { size: 14 }))
            )
          )
        )
      ),
      h.div.class("app-tier-edit-foot").children(
        Button(h, { size: "sm" }).attr("disabled", d.tiers.length >= 10 ? "" : undefined).on("click", set({
          tiers: [...d.tiers, { key: nextKey(), label: nextKey(), points: Math.max(0, Math.min(...d.tiers.map((t) => t.points)) - 1), color: "#7f7fff" }]
        })).children(Icon(h, "plus", { size: 13, weight: "bold" }), "Add tier"),
        Button(h, { size: "sm", variant: "ghost" }).on("click", set({ tiers: DEFAULT_TIERS })).children("Reset to S–F"),
        h.span.class("app-count").children("Points decide the order in results. Up and down set the order on the board.")
      )
    )

    const nomineesBox = d.nominee_source === "fixed" || d.nominee_source === "open"
      ? Box(h, {
        title: d.nominee_source === "fixed" ? "Nominees" : "Starting entries",
        description: d.nominee_source === "fixed" ? "Only these are on the ballot." : "Voters can add more while voting."
      }).children(
        h.div.class("app-box-pad", "app-stack").children(
          messages &&
            h.div.class("app-add-own").children(
              h.span.class("app-add-own-icon").children(Icon(h, "chat-circle-text", { size: 15 })),
              h.span.class("app-add-own-text").children("Add Discord messages to the ballot."),
              Button(h, { size: "sm" }).on("click", EditorMessage.OpenedSearch()).children(Icon(h, "magnifying-glass", { size: 13 }), "Search messages"),
              MessageSearch(h, {
                key: "admin-message-search",
                props: {
                  open: model.searching,
                  title: "Add a message",
                  actionLabel: "Add",
                  marked: (nominees ?? []).flatMap((n) => n.entry?.message?.id ?? []),
                  markLabel: "Added",
                  blockedAuthor: null,
                  blockedLabel: ""
                },
                onEmit: {
                  Picked: ({ message }) => EditorMessage.PickedMessage({ message }),
                  Closed: () => EditorMessage.ClosedSearch()
                }
              })
            ),
          messages && MessageSuggestions(h, {
            key: `admin-suggestions-${award.id}`,
            props: {
              awardId: award.id,
              actionLabel: "Add",
              marked: (nominees ?? []).flatMap((n) => n.entry?.message?.id ?? []),
              markLabel: "Added",
              blockedAuthor: null,
              blockedLabel: ""
            },
            onEmit: { Picked: ({ message }) => EditorMessage.PickedMessage({ message }) }
          }),
          d.nominee_type !== "entry" && !messages &&
            MemberSearch(h, {
              key: "add-member",
              props: {
                label: "Add a member",
                placeholder: "Add a member",
                query: model.q,
                results,
                loading: AsyncResult.isInitial(h.queries.search) || h.queries.search.waiting,
                marked: (nominees ?? []).map((n) => n.id),
                markLabel: "Added"
              },
              onEmit: {
                Typed: ({ q }) => EditorMessage.EditedSearch({ q }),
                Picked: ({ member }) => EditorMessage.ClickedAddMember({ id: member.id, name: memberName(member) })
              }
            }),
          (d.nominee_type === "entry" || d.nominee_type === "mixed") &&
            h.form.class("app-add-own").on("submit", EditorMessage.SubmittedEntry()).children(
              h.span.class("app-add-own-icon").children(Icon(h, "pencil-simple", { size: 15 })),
              h.input.class("ui-control", "ui-input", "app-add-own-input").attrs({ placeholder: "Write an entry", "aria-label": "Write an entry", maxlength: String(d.text_max_length) })
                .value(model.entry).on("input", ({ value }) => EditorMessage.EditedEntry({ text: value })),
              Button(h, { size: "sm" }).attr("type", "submit").children("Add")
            ),
          (d.nominee_type === "entry" || d.nominee_type === "mixed") &&
            Field(h, {
              label: "People in the entry (optional)",
              hint: "Linked people can be matched with involves(nominee, voter) in rules. Adding the same text again links more people.",
              children: [
                PeoplePicker(h, {
                  key: "links",
                  props: { label: "People in the entry", placeholder: "Link a person", selected: model.links, max: 10 },
                  onEmit: { Changed: ({ members }) => EditorMessage.LinkedPeople({ members }) }
                })
              ]
            }),
          nominees === null
            ? Skeleton(h, { width: "70%", height: 14 })
            : nominees.length === 0
            ? h.p.class("app-count").children("No nominees yet.")
            : h.ul.class("app-mine-list").children(
              nominees.map((n) => {
                const entryId = entryIdOf(n.id)
                const linked = n.entry?.members ?? []
                return h.li.key(n.id).class("app-mine-row").children(
                  h.span.class("app-entry-admin").children(
                    SubjectView(h, n, { size: 24, compact: true, people: false }),
                    entryId !== null && linked.length > 0 && (n.entry?.message ?? null) === null &&
                      h.span.class("app-people-chips").children(
                        linked.map((p) =>
                          h.span.key(p.id).class("app-people-chip").children(
                            Avatar(h, { id: p.id, name: memberName(p), image: p.avatar_url }, 20),
                            h.span.class("app-people-chip-name").children(memberName(p)),
                            h.button.class("app-people-chip-remove").attrs({ type: "button", "aria-label": `Unlink ${memberName(p)}` })
                              .on("click", EditorMessage.ClickedUnlink({
                                entryId,
                                memberIds: linked.filter((x) => x.id !== p.id).map((x) => x.id),
                                name: memberName(p)
                              }))
                              .children(Icon(h, "x", { size: 12, weight: "bold" }))
                          )
                        )
                      )
                  ),
                  h.span.class("app-rank-actions").children(
                    entryId !== null &&
                      IconButton(h, { label: "Hide this entry everywhere", size: "sm" }).on("click", EditorMessage.ClickedHideEntry({ entryId }))
                        .children(Icon(h, "eye-slash", { size: 14 })),
                    IconButton(h, { label: `Remove ${subjectName(n)}`, size: "sm" }).on("click", EditorMessage.ClickedRemoveNominee({ id: n.id }))
                      .children(Icon(h, "x", { size: 14 }))
                  )
                )
              })
            )
        )
      )
      : null

    const hidden = AsyncResult.isSuccess(h.queries.hidden) ? h.queries.hidden.value.entries : []
    const hiddenBox = hidden.length > 0 &&
      Box(h, { title: "Hidden entries", description: "Hidden everywhere, and their votes don't count. Restore one to bring it and its votes back." }).children(
        h.div.class("app-box-pad").children(
          h.ul.class("app-mine-list").children(
            hidden.map((entry) => {
              const subject = { id: `entry:${entry.id}`, kind: "entry" as const, member: null, entry }
              return h.li.key(String(entry.id)).class("app-mine-row").children(
                h.span.class("app-entry-admin").children(SubjectView(h, subject, { size: 24, compact: true, people: false })),
                Button(h, { size: "sm" }).on("click", EditorMessage.ClickedRestoreEntry({ entryId: entry.id, name: subjectName(subject) }))
                  .children(Icon(h, "arrow-counter-clockwise", { size: 13 }), "Restore")
              )
            })
          )
        )
      )

    return h.div.class("app-editor").children(
      h.div.class("app-editor-head").children(
        h.span.class("app-award-card-emoji").children(d.emoji || "🏆"),
        h.h2.class("ui-section").children(d.title || "Untitled award"),
        LinkButton(h, awardHref(seasonSlug, award), { variant: "ghost", size: "sm" }).children("View", Icon(h, "arrow-up-right", { size: 12, weight: "bold" }))
      ),
      Box(h, { title: "Basics" }).children(
        h.div.class("app-box-pad", "app-form-grid").children(
          h.div.class("app-form-row").children(
            h.div.class("app-emoji-field").children(
              Field(h, { label: "Emoji", id: "a-emoji", children: [Input(h, { id: "a-emoji", value: d.emoji, onInput: (emoji) => set({ emoji }) }).attr("maxlength", "8")] })
            ),
            Field(h, {
              label: "Title",
              id: "a-title",
              children: [Input(h, { id: "a-title", value: d.title, onInput: (title) => set({ title, ...(d.slug === slugify(d.title) ? { slug: slugify(title) } : {}) }) })]
            })
          ),
          Field(h, {
            label: "Slug",
            id: "a-slug",
            hint: `/s/${seasonSlug}/a/${award.id}-${d.slug}`,
            children: [Input(h, { id: "a-slug", mono: true, value: d.slug, invalid: !/^[a-z0-9-]+$/.test(d.slug), onInput: (slug) => set({ slug }) })]
          }),
          Field(h, { label: "Description", id: "a-desc", hint: "Markdown: **bold**, *italics*, lists and links.", children: [Textarea(h, { id: "a-desc", value: d.description, rows: 3, onInput: (description) => set({ description }) })] }),
          d.nominee_type === "message" &&
            Field(h, {
              label: "Search description",
              id: "a-search",
              hint: "Only admins see this. It's added to the title and description to find suggested messages, so describe what a winning message looks like.",
              children: [Textarea(h, { id: "a-search", value: d.search_description, rows: 3, placeholder: "Unhinged takes that got ratioed, hot takes about food", onInput: (search_description) => set({ search_description }) })]
            })
        )
      ),
      Box(h, { title: "Voting" }).children(
        h.div.class("app-box-pad", "app-form-grid").children(
          Field(h, {
            label: "Method",
            children: [
              Select(h, {
                key: "method",
                props: {
                  label: "Method",
                  value: d.method,
                  options: Method.literals.filter((m) => m !== "ranked" || award.method === "ranked").map((m) => ({ value: m, label: methodLabel(m) }))
                },
                onEmit: {
                  Picked: ({ value }) => {
                    const method = Method.literals.find((m) => m === value) ?? d.method
                    return set({ method, ...(method === "plurality" ? { max_choices: 1 } : {}), ...(method === "star" ? { score_max: 5 } : {}), ...(method === "text" && d.nominee_source === "nominations" ? { nominee_source: "fixed" } : {}) })
                  }
                }
              })
            ]
          }),
          d.method === "ranked" &&
            Field(h, {
              label: "Counting",
              hint: d.ranked_mode === "irv" ? "Instant runoff: the lowest drops out each round until someone has a majority." : "Borda: each place is worth points, higher places more.",
              children: [
                Segmented(h, {
                  key: "mode",
                  label: "Counting",
                  value: d.ranked_mode,
                  full: true,
                  options: [{ value: "irv", label: "Instant runoff" }, { value: "borda", label: "Borda points" }],
                  onChange: (v) => set({ ranked_mode: v === "borda" ? "borda" : "irv" })
                })
              ]
            }),
          h.div.class("app-form-row").children(
            d.method !== "plurality" && d.method !== "score" && d.method !== "star" && d.method !== "tier" &&
              Field(h, {
                label: d.method === "text" ? "Answers per voter" : "Picks per voter",
                id: "a-max",
                children: [Input(h, { id: "a-max", type: "number", value: String(d.max_choices), onInput: (v) => set({ max_choices: num(v, d.max_choices) }) }).attrs({ min: "1", max: "20" })]
              }),
            d.method === "score" &&
              Field(h, { label: "Top score", id: "a-score", children: [Input(h, { id: "a-score", type: "number", value: String(d.score_max), onInput: (v) => set({ score_max: num(v, d.score_max) }) }).attrs({ min: "2", max: "10" })] }),
            textual &&
              Field(h, { label: "Max text length", id: "a-text", hint: "For answers and write-ins.", children: [Input(h, { id: "a-text", type: "number", value: String(d.text_max_length), onInput: (v) => set({ text_max_length: num(v, d.text_max_length) }) }).attrs({ min: "10", max: "500" })] })
          ),
          d.method === "tier" && Field(h, { label: "Tiers", children: [tierEditor] }),
          h.div.class("app-switch-rows").children(
            Switch(h, { label: "Voters can vote for themselves", showLabel: true, checked: d.allow_self_vote, onToggle: (allow_self_vote) => set({ allow_self_vote }) })
          )
        )
      ),
      d.method !== "text" && Box(h, { title: "Nominees" }).children(
        h.div.class("app-box-pad", "app-form-grid").children(
          Field(h, {
            label: "What can be nominated",
            children: [
              Segmented(h, {
                key: "type",
                label: "Nominee type",
                value: d.nominee_type,
                full: true,
                options: [{ value: "member", label: "Members" }, { value: "entry", label: "Write-ins" }, { value: "mixed", label: "Both" }, { value: "message", label: "Messages" }],
                onChange: (v) => set({ nominee_type: NomineeType.literals.find((t) => t === v) ?? "member" })
              })
            ]
          }),
          Field(h, {
            label: "Who's on the ballot",
            children: [
              Select(h, {
                key: "source",
                props: {
                  label: "Nominee source",
                  value: d.nominee_source,
                  options: [
                    { value: "nominations", label: "Nominated by members" },
                    { value: "any_member", label: "Every member", hint: d.nominee_type === "entry" || d.nominee_type === "message" ? "Members only" : undefined },
                    { value: "fixed", label: "Picked by admins" },
                    { value: "open", label: "Open: voters add their own" }
                  ].map((o) => (o.hint === undefined ? { value: o.value, label: o.label } : { value: o.value, label: o.label, hint: o.hint }))
                },
                onEmit: { Picked: ({ value }) => set({ nominee_source: NomineeSource.literals.find((s) => s === value) ?? d.nominee_source }) }
              })
            ]
          }),
          d.nominee_source === "nominations" &&
            h.div.class("app-form-row").children(
              Field(h, { label: "Nominations needed", id: "a-min", children: [Input(h, { id: "a-min", type: "number", value: String(d.min_nominations), onInput: (v) => set({ min_nominations: num(v, d.min_nominations) }) }).attr("min", "1")] }),
              Field(h, { label: "Nominations per member", id: "a-per", children: [Input(h, { id: "a-per", type: "number", value: String(d.nominations_per_voter), onInput: (v) => set({ nominations_per_voter: num(v, d.nominations_per_voter) }) }).attr("min", "1")] })
            ),
          d.nominee_source === "nominations" && d.nominee_type !== "entry" &&
            h.div.class("app-switch-rows").children(
              Switch(h, { label: messages ? "Members can nominate their own messages" : "Members can nominate themselves", showLabel: true, checked: d.allow_self_nomination, onToggle: (allow_self_nomination) => set({ allow_self_nomination }) })
            )
        )
      ),
      nomineesBox,
      hiddenBox,
      h.div.class("app-ballot-bar", "app-editor-bar").children(
        h.div.class("app-ballot-status").children(
          model.error !== null
            ? h.span.class("app-ballot-notice").children(Icon(h, "warning-circle", { size: 14, weight: "fill" }), model.error)
            : dirty
            ? h.span.class("app-ballot-dirty").children(h.span.class("app-dirty-dot"), "Unsaved changes")
            : h.span("All saved.")
        ),
        h.div.class("app-ballot-actions").children(
          model.confirming
            ? Button(h, { variant: "dangerFilled" }).on("click", EditorMessage.ClickedConfirmDelete()).children("Delete for good")
            : Button(h, { variant: "danger" }).on("click", EditorMessage.ClickedDelete()).children("Delete"),
          model.confirming && Button(h, { variant: "ghost" }).on("click", EditorMessage.ClickedDelete()).children("Keep it"),
          dirty && Button(h, { variant: "ghost" }).on("click", EditorMessage.ClickedReset()).children("Undo"),
          Button(h, { variant: "primary" }).attr("disabled", model.saving || !dirty ? "" : undefined).on("click", EditorMessage.ClickedSave())
            .children(model.saving ? "Saving…" : "Save")
        )
      )
    )
  }
})

const AwardsTabMessage = UiSchema.TaggedEnum({
  Selected: { id: Schema.Number },
  ClickedNew: {},
  Moved: { id: Schema.Number, by: Schema.Number },
  Wrote: { title: Schema.String },
  Failed: { message: Schema.String }
})

/** A season's awards: the list on the left, in ballot order, and the chosen one's editor. */
export const AwardsTab = Html.component({
  name: "AwardsTab",
  props: Schema.Struct({ seasonSlug: Schema.String }),
  model: Schema.Struct({ selected: Schema.NullOr(Schema.Number) }),
  message: AwardsTabMessage,
  queries: { season: { query: GetSeason, args: ({ props }) => ({ slug: props.seasonSlug }) } }
}).make({
  init: () => ({ selected: null }),
  update: ($, message) => {
    const detail = AsyncResult.isSuccess($.queries.season) ? $.queries.season.value : null
    return AwardsTabMessage.match(message, {
      Selected: ({ id }) => $.evolve({ selected: id }),
      ClickedNew: () =>
        detail === null ? $.model : $.run(AdminWrite.make({
          method: "POST",
          path: `/api/admin/seasons/${detail.season.id}/awards`,
          body: { title: "New award", slug: `new-award-${detail.awards.length + 1}`, emoji: "🏆", method: "plurality", nominee_source: "nominations" },
          touches: ["seasons", "awards"]
        }).pipe(Command.match({
          onSuccess: () => AwardsTabMessage.Wrote({ title: "Award added at the end" }),
          onFailure: (e) => AwardsTabMessage.Failed({ message: e.message })
        }))),
      Moved: ({ id, by }) => {
        if (detail === null) return $.model
        const ids = [...detail.awards].sort((a, b) => a.position - b.position).map((a) => a.id)
        const at = ids.indexOf(id)
        ids.splice(at, 1)
        ids.splice(Math.max(0, Math.min(ids.length, at + by)), 0, id)
        return $.run(AdminWrite.make({
          method: "POST",
          path: `/api/admin/seasons/${detail.season.id}/awards/order`,
          body: { ids },
          touches: ["seasons", "awards"]
        }).pipe(Command.match({
          onSuccess: () => AwardsTabMessage.Wrote({ title: "Order saved" }),
          onFailure: (e) => AwardsTabMessage.Failed({ message: e.message })
        })))
      },
      Wrote: ({ title }) => $.send(ToastProvider, toast("success", title)),
      Failed: ({ message }) => $.send(ToastProvider, toast("error", "That didn't work", { description: message }))
    })
  },
  view: (h, model) =>
    AsyncResult.match(h.queries.season, {
      onInitial: () => h.div.class("app-admin-split").children(Skeleton(h, { width: "100%", height: 240, radius: 16 })),
      onFailure: () => ErrorState(h, { message: "Awards couldn't load." }),
      onSuccess: ({ value: { season, awards } }) => {
        const sorted = [...awards].sort((a, b) => a.position - b.position)
        const current = sorted.find((a) => a.id === model.selected) ?? sorted[0]
        return h.div.class("app-admin-split").children(
          h.div.class("app-admin-list").children(
            h.div.class("app-admin-list-head").children(
              h.span.class("app-col-title").children(`${sorted.length} awards`),
              Button(h, { size: "sm" }).on("click", AwardsTabMessage.ClickedNew()).children(Icon(h, "plus", { size: 13, weight: "bold" }), "New")
            ),
            h.ol.class("app-admin-items").children(
              sorted.map((a, i) =>
                h.li.key(String(a.id)).class("app-admin-item").attr("data-active", a.id === current?.id ? "" : undefined).children(
                  h.button.class("app-admin-item-main").attrs({ type: "button", "aria-current": a.id === current?.id ? "true" : undefined })
                    .on("click", AwardsTabMessage.Selected({ id: a.id })).children(
                      h.span.class("app-admin-item-emoji").children(a.emoji ?? "🏆"),
                      h.span.class("app-admin-item-text").children(
                        h.span.class("app-admin-item-title").children(a.title),
                        h.span.class("app-member-sub").children(methodLabel(a.method, rankedModeOf(a)))
                      )
                    ),
                  h.span.class("app-admin-item-move").children(
                    IconButton(h, { label: "Move up", size: "sm" }).attr("disabled", i === 0 ? "" : undefined).on("click", AwardsTabMessage.Moved({ id: a.id, by: -1 })).children(Icon(h, "arrow-up", { size: 13 })),
                    IconButton(h, { label: "Move down", size: "sm" }).attr("disabled", i === sorted.length - 1 ? "" : undefined).on("click", AwardsTabMessage.Moved({ id: a.id, by: 1 })).children(Icon(h, "arrow-down", { size: 13 }))
                  )
                )
              )
            )
          ),
          current === undefined
            ? Empty(h, { emoji: "🏷️", title: "No awards", description: "Add the first award for this season.", action: [Button(h, { variant: "primary" }).on("click", AwardsTabMessage.ClickedNew()).children("New award")] })
            : AwardEditor(h, { key: `award-${current.id}`, props: { award: current, seasonSlug: season.slug } })
        )
      }
    })
})
