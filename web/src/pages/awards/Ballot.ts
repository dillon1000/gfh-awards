import { CastBallot, ClearBallot } from "#api/commands"
import { Award, type Choice, DiscordMessage, Nominee } from "#domain/Api"
import { methodHelp, nomineeTypeOf, rankedModeOf, subjectName, type Subject, textMaxOf, tiersOf } from "#domain/awards"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { SubjectView } from "../../components/common.ts"
import { MessageSearch } from "../../components/MessageSearch.ts"
import { MessageSuggestions } from "../../components/MessageSuggestions.ts"
import { Button, IconButton } from "../../ui/Button.ts"
import { Icon } from "../../ui/Icon.ts"
import { Menu } from "../../ui/Menu.ts"
import { TimeAgo } from "../../ui/TimeAgo.ts"
import { toast } from "../../ui/Toast.ts"
import { readableOn } from "./tierColor.ts"

const DRAG = "application/x-gfh-nominee"
/** The chip or row the keyboard just moved, which keeps focus as it changes place. */
const Moved = Html.ref("BallotMoved", "div")
const MovedRow = Html.ref("BallotMovedRow", "li")
const UNPLACED = "unplaced"

const Draft = Schema.Struct({
  picks: Schema.Array(Schema.String),
  scores: Schema.Record(Schema.String, Schema.Number),
  tiers: Schema.Record(Schema.String, Schema.String),
  texts: Schema.Array(Schema.String),
  added: Schema.Array(Schema.String),
  messages: Schema.Array(DiscordMessage)
})
type Draft = typeof Draft.Type

const BallotMessage = UiSchema.TaggedEnum({
  Picked: { id: Schema.String },
  Toggled: { id: Schema.String },
  Ranked: { id: Schema.String },
  Unranked: { id: Schema.String },
  MovedRank: { id: Schema.String, by: Schema.Number },
  DroppedOnRank: { id: Schema.String, target: Schema.String, after: Schema.Boolean },
  Scored: { id: Schema.String, score: Schema.NullOr(Schema.Number) },
  Placed: { id: Schema.String, tier: Schema.NullOr(Schema.String) },
  MovedTier: { id: Schema.String, by: Schema.Number },
  StartedDrag: { id: Schema.String },
  EndedDrag: {},
  EditedText: { index: Schema.Number, text: Schema.String },
  AddedTextField: {},
  RemovedTextField: { index: Schema.Number },
  EditedAdd: { text: Schema.String },
  SubmittedAdd: {},
  OpenedSearch: {},
  ClosedSearch: {},
  AddedMessage: { message: DiscordMessage },
  ClickedSave: {},
  SavedBallot: {},
  FailedSave: { message: Schema.String },
  ClickedClear: {},
  ClearedBallot: {},
  ClickedReset: {},
  Focused: {}
})

const isNew = (id: string) => id.startsWith("new:") || id.startsWith("msg:")
const newText = (id: string) => id.slice(4)
const norm = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ")

const draftOf = (award: Award): Draft => {
  const choices = award.me?.ballot?.choices ?? []
  const idOf = (c: Choice) => c.nominee_id ?? (c.text !== undefined && c.text !== null ? `new:${c.text}` : "")
  const sorted = award.method === "ranked" ? [...choices].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)) : choices
  return {
    picks: award.method === "plurality" || award.method === "approval" || award.method === "ranked" ? sorted.map(idOf) : [],
    scores: Object.fromEntries(
      choices.filter((c) => c.score !== undefined && c.score !== null).map((c) => [idOf(c), c.score ?? 0])
    ),
    tiers: Object.fromEntries(
      choices.filter((c) => c.tier !== undefined && c.tier !== null).map((c) => [idOf(c), c.tier ?? ""])
    ),
    texts: award.method === "text" ? (choices.length === 0 ? [""] : choices.map((c) => c.text ?? "")) : [],
    added: [],
    messages: []
  }
}

const choicesOf = (award: Award, draft: Draft): ReadonlyArray<Choice> => {
  const choiceFor = (id: string, extra: Omit<Choice, "nominee_id" | "text">): Choice => {
    if (id.startsWith("msg:")) {
      const m = draft.messages.find((x) => `msg:${x.id}` === id)
      return { message_id: m?.id ?? id.slice(4), channel_id: m?.channel_id ?? "", ...extra }
    }
    return isNew(id) ? { text: newText(id), ...extra } : { nominee_id: id, ...extra }
  }
  switch (award.method) {
    case "plurality":
    case "approval":
      return draft.picks.map((id) => choiceFor(id, {}))
    case "ranked":
      return draft.picks.map((id, i) => choiceFor(id, { rank: i + 1 }))
    case "star":
    case "score":
      return Object.entries(draft.scores).map(([id, score]) => choiceFor(id, { score }))
    case "tier":
      return Object.entries(draft.tiers).map(([id, tier]) => choiceFor(id, { tier }))
    case "text":
      return draft.texts.map((t) => t.trim()).filter((t) => t !== "").map((text) => ({ text }))
  }
}

/** Why the ballot can't be saved yet, or null when it can. */
const problemOf = (award: Award, draft: Draft): string | null => {
  const n = choicesOf(award, draft).length
  switch (award.method) {
    case "plurality":
      return n === 1 ? null : "Pick a nominee."
    case "approval":
    case "ranked":
      return n === 0 ? "Pick at least one." : n > award.max_choices ? `Pick up to ${award.max_choices}.` : null
    case "star":
      return choicesOf(award, draft).some((c) => (c.score ?? 0) > 0) ? null : "Give at least one nominee a star."
    case "score":
      return n === 0 ? "Score at least one nominee." : null
    case "tier":
      return n === 0 ? "Place at least one nominee in a tier." : null
    case "text":
      return n === 0
        ? "Write an answer."
        : draft.texts.some((t) => t.length > textMaxOf(award))
        ? `Answers can be up to ${textMaxOf(award)} characters.`
        : null
  }
}

interface Item {
  readonly id: string
  readonly subject: Subject
  readonly disabled: string | null
  readonly isNew: boolean
}

const move = <A>(list: ReadonlyArray<A>, from: number, to: number): Array<A> => {
  const out = [...list]
  const [item] = out.splice(from, 1)
  if (item !== undefined) out.splice(Math.max(0, Math.min(out.length, to)), 0, item)
  return out
}

const without = <V>(record: Readonly<Record<string, V>>, key: string): Record<string, V> => {
  const { [key]: _, ...rest } = record
  return rest
}

/**
 * My ballot for one award, in the shape its method asks for: pick one, approve several, rank, score,
 * sort into tiers, or write answers. Keyed by the saved ballot, so a save remounts it from the server.
 */
export const Ballot = Html.component({
  name: "Ballot",
  props: Schema.Struct({ award: Award, nominees: Schema.Array(Nominee), viewerId: Schema.NullOr(Schema.String) }),
  model: Schema.Struct({
    draft: Draft,
    dragging: Schema.NullOr(Schema.String),
    moved: Schema.NullOr(Schema.String),
    addText: Schema.String,
    searching: Schema.Boolean,
    saving: Schema.Boolean,
    notice: Schema.NullOr(Schema.String)
  }),
  message: BallotMessage
}).make({
  init: ($) => ({ draft: draftOf($.props.award), dragging: null, moved: null, addText: "", searching: false, saving: false, notice: null }),
  update: ($, message) => {
    const { award } = $.props
    const { draft } = $.model
    const edit = (next: Partial<Draft>) => $.evolve({ draft: { ...draft, ...next }, notice: null })
    const max = award.method === "plurality" ? 1 : award.max_choices
    const tiers = tiersOf(award)
    return BallotMessage.match(message, {
      Picked: ({ id }) => edit({ picks: draft.picks[0] === id ? [] : [id] }),
      Toggled: ({ id }) =>
        draft.picks.includes(id)
          ? edit({ picks: draft.picks.filter((p) => p !== id) })
          : draft.picks.length >= max
          ? $.evolve({ notice: `You can pick up to ${max}. Unpick one first.` })
          : edit({ picks: [...draft.picks, id] }),
      Ranked: ({ id }) =>
        draft.picks.includes(id)
          ? $.model
          : draft.picks.length >= max
          ? $.evolve({ notice: `You can rank up to ${max}. Remove one first.` })
          : edit({ picks: [...draft.picks, id] }),
      Unranked: ({ id }) => edit({ picks: draft.picks.filter((p) => p !== id) }),
      MovedRank: ({ id, by }) => {
        const at = draft.picks.indexOf(id)
        return at < 0
          ? $.model
          : $.evolve({ moved: id, notice: null, draft: { ...draft, picks: move(draft.picks, at, at + by) } })
            .run(HtmlCommand.focus(MovedRow, () => BallotMessage.Focused()))
      },
      DroppedOnRank: ({ id, target, after }) => {
        if (id === target) return $.evolve({ dragging: null })
        const rest = draft.picks.filter((p) => p !== id)
        if (!draft.picks.includes(id) && rest.length >= max) {
          return $.evolve({ dragging: null, notice: `You can rank up to ${max}. Remove one first.` })
        }
        const at = target === "" ? rest.length : rest.indexOf(target) + (after ? 1 : 0)
        return $.evolve({ dragging: null, notice: null, draft: { ...draft, picks: [...rest.slice(0, at), id, ...rest.slice(at)] } })
      },
      Scored: ({ id, score }) =>
        edit({ scores: score === null || draft.scores[id] === score ? without(draft.scores, id) : { ...draft.scores, [id]: score } }),
      Placed: ({ id, tier }) =>
        $.evolve({
          dragging: null,
          notice: null,
          draft: { ...draft, tiers: tier === null || tier === UNPLACED ? without(draft.tiers, id) : { ...draft.tiers, [id]: tier } }
        }),
      MovedTier: ({ id, by }) => {
        const keys = [...tiers.map((t) => t.key), UNPLACED]
        const at = keys.indexOf(draft.tiers[id] ?? UNPLACED)
        const next = keys[Math.max(0, Math.min(keys.length - 1, at + by))] ?? UNPLACED
        return $.evolve({
          moved: id,
          notice: null,
          draft: { ...draft, tiers: next === UNPLACED ? without(draft.tiers, id) : { ...draft.tiers, [id]: next } }
        }).run(HtmlCommand.focus(Moved, () => BallotMessage.Focused()))
      },
      StartedDrag: ({ id }) => $.evolve({ dragging: id }),
      EndedDrag: () => $.evolve({ dragging: null }),
      EditedText: ({ index, text }) => edit({ texts: draft.texts.map((t, i) => (i === index ? text : t)) }),
      AddedTextField: () => draft.texts.length >= max ? $.model : edit({ texts: [...draft.texts, ""] }),
      RemovedTextField: ({ index }) => {
        const texts = draft.texts.filter((_, i) => i !== index)
        return edit({ texts: texts.length === 0 ? [""] : texts })
      },
      EditedAdd: ({ text }) => $.evolve({ addText: text }),
      SubmittedAdd: () => {
        const text = $.model.addText.trim()
        if (text === "") return $.model
        if (text.length > textMaxOf(award)) return $.evolve({ notice: `Keep it under ${textMaxOf(award)} characters.` })
        const taken = [...draft.added, ...$.props.nominees.map((n) => n.entry?.text ?? n.member?.display_name ?? "")]
        if (taken.some((t) => norm(t) === norm(text))) return $.evolve({ notice: "That one's already on the list." })
        const id = `new:${text}`
        const added = [...draft.added, text]
        const next: Draft = award.method === "plurality"
          ? { ...draft, added, picks: [id] }
          : (award.method === "approval" || award.method === "ranked") && draft.picks.length < max
          ? { ...draft, added, picks: [...draft.picks, id] }
          : { ...draft, added }
        return $.evolve({ addText: "", notice: null, draft: next })
      },
      OpenedSearch: () => $.evolve({ searching: true }),
      ClosedSearch: () => $.evolve({ searching: false }),
      AddedMessage: ({ message }) => {
        const id = `msg:${message.id}`
        const existing = $.props.nominees.find((n) => n.entry?.message?.id === message.id)
        const pickId = existing?.id ?? id
        const messages = existing !== undefined || draft.messages.some((m) => m.id === message.id) ? draft.messages : [...draft.messages, message]
        const withPick = (d: Draft): Draft =>
          d.picks.includes(pickId)
            ? d
            : award.method === "plurality"
            ? { ...d, picks: [pickId] }
            : (award.method === "approval" || award.method === "ranked") && d.picks.length < max
            ? { ...d, picks: [...d.picks, pickId] }
            : d
        return $.evolve({ searching: false, notice: null, draft: withPick({ ...draft, messages }) })
      },
      ClickedSave: () => {
        if (problemOf(award, draft) !== null) return $.evolve({ notice: problemOf(award, draft) })
        return $.evolve({ saving: true, notice: null }).run(
          CastBallot.make({ awardId: award.id, choices: choicesOf(award, draft) }).pipe(
            Command.match({
              onSuccess: () => BallotMessage.SavedBallot(),
              onFailure: (error) => BallotMessage.FailedSave({ message: error.message })
            })
          )
        )
      },
      SavedBallot: () =>
        $.evolve({ saving: false }).send(
          ToastProvider,
          toast("success", award.me?.ballot === null || award.me?.ballot === undefined ? "Vote saved" : "Vote updated", {
            id: `ballot-${award.id}`
          })
        ),
      FailedSave: ({ message }) =>
        $.evolve({ saving: false, notice: message }).send(ToastProvider, toast("error", "Your vote wasn't saved", { description: message })),
      ClickedClear: () =>
        $.evolve({ saving: true }).run(
          ClearBallot.make({ awardId: award.id }).pipe(
            Command.match({
              onSuccess: () => BallotMessage.ClearedBallot(),
              onFailure: (error) => BallotMessage.FailedSave({ message: error.message })
            })
          )
        ),
      ClearedBallot: () => $.evolve({ saving: false }).send(ToastProvider, toast("info", "Vote removed")),
      ClickedReset: () => $.evolve({ draft: draftOf(award), notice: null }),
      Focused: () => $.model
    })
  },
  view: (h, model) => {
    const { award, nominees, viewerId } = h.props
    const { draft } = model
    const saved = award.me?.ballot ?? null
    const items: ReadonlyArray<Item> = [
      ...nominees.map((n): Item => ({
        id: n.id,
        subject: n,
        isNew: false,
        disabled: !n.eligible
          ? n.ineligible_reason ?? "Not eligible"
          : !award.allow_self_vote && viewerId !== null && n.member?.id === viewerId
          ? "You can't vote for yourself"
          : !award.allow_self_vote && viewerId !== null && n.entry?.message?.author.id === viewerId
          ? "You can't vote for your own message"
          : null
      })),
      ...draft.added.map((text): Item => ({
        id: `new:${text}`,
        isNew: true,
        disabled: null,
        subject: { id: `new:${text}`, kind: "entry", member: null, entry: { id: 0, text, created_by: null, created_at: null } }
      })),
      ...draft.messages.map((message): Item => ({
        id: `msg:${message.id}`,
        isNew: true,
        disabled: null,
        subject: { id: `msg:${message.id}`, kind: "entry", member: null, entry: { id: 0, text: "", created_by: null, created_at: null, message } }
      }))
    ]
    const byId = new Map(items.map((item) => [item.id, item]))
    const dirty = JSON.stringify(choicesOf(award, draft)) !== JSON.stringify(choicesOf(award, draftOf(award)))
    const problem = problemOf(award, draft)
    const newTag = (item: Item) => item.isNew && h.span.class("app-new-tag").children("New")

    const label = (item: Item, compact = false) =>
      h.span.class("app-ballot-subject").children(SubjectView(h, item.subject, { size: 28, compact }), newTag(item))

    const pickGrid = (multi: boolean) =>
      h.div.class("app-pick-grid").attrs({
        role: multi ? "group" : "radiogroup",
        "aria-label": award.title
      }).children(
        items.map((item) => {
          const on = draft.picks.includes(item.id)
          const message = item.subject.entry?.message ?? null
          const pick = item.disabled === null ? (multi ? BallotMessage.Toggled({ id: item.id }) : BallotMessage.Picked({ id: item.id })) : BallotMessage.EndedDrag()
          if (message !== null) {
            return h.div.key(item.id).class("app-pick").attrs({
              "data-on": on ? "" : undefined,
              "data-entry": "",
              "data-message": "",
              "aria-disabled": item.disabled === null ? undefined : "true"
            }).children(
              h.button.class("app-pick-hit").attrs({
                type: "button",
                role: multi ? "checkbox" : "radio",
                "aria-checked": on ? "true" : "false",
                "aria-disabled": item.disabled === null ? undefined : "true",
                "aria-label": subjectName(item.subject),
                title: item.disabled ?? undefined
              }).on("click", pick),
              h.span.class("app-pick-mark").attr("data-multi", multi ? "" : undefined).children(
                on && Icon(h, "check", { size: 12, weight: "bold" })
              ),
              label(item),
              item.disabled !== null && h.span.class("app-pick-why").children(item.disabled)
            )
          }
          return h.button.key(item.id).class("app-pick").attrs({
            type: "button",
            role: multi ? "checkbox" : "radio",
            "aria-checked": on ? "true" : "false",
            "aria-disabled": item.disabled === null ? undefined : "true",
            "data-on": on ? "" : undefined,
            "data-entry": item.subject.kind === "entry" ? "" : undefined,
            title: item.disabled ?? undefined
          }).on("click", item.disabled === null ? (multi ? BallotMessage.Toggled({ id: item.id }) : BallotMessage.Picked({ id: item.id })) : BallotMessage.EndedDrag()).children(
            h.span.class("app-pick-mark").attr("data-multi", multi ? "" : undefined).children(
              on && Icon(h, "check", { size: 12, weight: "bold" })
            ),
            label(item),
            item.disabled !== null && h.span.class("app-pick-why").children(item.disabled)
          )
        })
      )

    const ranked = () => {
      const pool = items.filter((item) => !draft.picks.includes(item.id))
      return h.div.class("app-rank").children(
        h.div.class("app-rank-col").children(
          h.p.class("app-col-title").children("Your ranking", h.span.class("app-count").children(`${draft.picks.length} of ${award.max_choices}`)),
          h.ol.class("app-rank-list").dropTarget({ accepts: [DRAG], dropEffect: "move" })
            .on("drop", ({ data }) => BallotMessage.DroppedOnRank({ id: data[DRAG] ?? "", target: "", after: true }))
            .children(
              draft.picks.length === 0 && h.li.class("app-rank-empty").children("Drag nominees here, or press Add."),
              draft.picks.map((id, i) => {
                const item = byId.get(id)
                if (item === undefined) return null
                const row = h.li.key(id).class("app-rank-row")
                return (model.moved === id ? row.ref(MovedRow) : row).attrs({
                  tabindex: "0",
                  "aria-label": `${i + 1}. ${subjectName(item.subject)}. Alt and arrow keys to move.`,
                  "data-dragging": model.dragging === id ? "" : undefined
                })
                  .draggable({ [DRAG]: id }, { effectAllowed: "move" })
                  .on("dragstart", BallotMessage.StartedDrag({ id }))
                  .on("dragend", BallotMessage.EndedDrag())
                  .dropTarget({ accepts: [DRAG], dropEffect: "move" })
                  .on("drop", ({ data, y, height }) => BallotMessage.DroppedOnRank({ id: data[DRAG] ?? "", target: id, after: y > height / 2 }))
                  .on("keydown", ({ key, alt }) =>
                    alt && key === "ArrowUp" ? BallotMessage.MovedRank({ id, by: -1 })
                    : alt && key === "ArrowDown" ? BallotMessage.MovedRank({ id, by: 1 })
                    : key === "Delete" || key === "Backspace" ? BallotMessage.Unranked({ id })
                    : undefined, { preventDefault: true })
                  .children(
                    h.span.class("app-rank-grip").attr("aria-hidden", "true").children(Icon(h, "dots-six-vertical", { size: 16, weight: "bold" })),
                    h.span.class("app-rank-number").attr("data-place", String(i + 1)).children(String(i + 1)),
                    label(item, true),
                    h.span.class("app-rank-actions").children(
                      IconButton(h, { label: "Move up", size: "sm" }).attr("disabled", i === 0 ? "" : undefined)
                        .on("click", BallotMessage.MovedRank({ id, by: -1 })).children(Icon(h, "arrow-up", { size: 14 })),
                      IconButton(h, { label: "Move down", size: "sm" }).attr("disabled", i === draft.picks.length - 1 ? "" : undefined)
                        .on("click", BallotMessage.MovedRank({ id, by: 1 })).children(Icon(h, "arrow-down", { size: 14 })),
                      IconButton(h, { label: "Remove", size: "sm" })
                        .on("click", BallotMessage.Unranked({ id })).children(Icon(h, "x", { size: 14 }))
                    )
                  )
              })
            )
        ),
        h.div.class("app-rank-col").children(
          h.p.class("app-col-title").children("Nominees"),
          h.ul.class("app-rank-pool").children(
            pool.length === 0 && h.li.class("app-rank-empty").children("Everyone's ranked."),
            pool.map((item) =>
              h.li.key(item.id).class("app-rank-pool-row").attrs({ "data-disabled": item.disabled === null ? undefined : "" })
                .draggable({ [DRAG]: item.id }, { effectAllowed: "move" })
                .on("dragstart", BallotMessage.StartedDrag({ id: item.id }))
                .on("dragend", BallotMessage.EndedDrag())
                .children(
                  label(item, true),
                  item.disabled === null
                    ? Button(h, { size: "sm", variant: "ghost" }).attr("disabled", draft.picks.length >= award.max_choices ? "" : undefined)
                      .on("click", BallotMessage.Ranked({ id: item.id })).children(Icon(h, "plus", { size: 13, weight: "bold" }), "Add")
                    : h.span.class("app-pick-why").children(item.disabled)
                )
            )
          )
        )
      )
    }

    const star = award.method === "star"
    const scores = () =>
      h.ul.class("app-score-list").children(
        items.map((item) => {
          const current = draft.scores[item.id] ?? null
          return h.li.key(item.id).class("app-score-row").children(
            label(item, true),
            item.disabled !== null
              ? h.span.class("app-pick-why").children(item.disabled)
              : h.span.class("app-score-pills").attrs({ role: "radiogroup", "aria-label": `Score for ${subjectName(item.subject)}` }).children(
                Array.from({ length: award.score_max + (star ? 1 : 0) }, (_, i) => i + (star ? 0 : 1)).map((score) =>
                  h.button.key(String(score)).class("app-score-pill").attrs({
                    type: "button",
                    role: "radio",
                    "aria-checked": current === score ? "true" : "false",
                    "data-filled": current !== null && score > 0 && score <= current ? "" : undefined
                  }).on("click", BallotMessage.Scored({ id: item.id, score })).children(String(score))
                ),
                IconButton(h, { label: "Clear score", size: "sm" }).attr("disabled", current === null ? "" : undefined)
                  .on("click", BallotMessage.Scored({ id: item.id, score: null })).children(Icon(h, "x", { size: 13 }))
              )
          )
        })
      )

    const tierBoard = () => {
      const tiers = tiersOf(award)
      const keys = [...tiers.map((t) => t.key), UNPLACED]
      const chip = (item: Item) => {
        const at = draft.tiers[item.id] ?? UNPLACED
        const base = h.div.key(item.id).class("app-tier-chip")
        return (model.moved === item.id ? base.ref(Moved) : base).attrs({
          tabindex: "0",
          "data-dragging": model.dragging === item.id ? "" : undefined,
          "data-entry": item.subject.kind === "entry" ? "" : undefined,
          "aria-label": `${subjectName(item.subject)}, ${at === UNPLACED ? "not placed" : `tier ${at}`}. Up and down arrows move it.`
        })
          .draggable({ [DRAG]: item.id }, { effectAllowed: "move" })
          .on("dragstart", BallotMessage.StartedDrag({ id: item.id }))
          .on("dragend", BallotMessage.EndedDrag())
          .on("keydown", ({ key }) =>
            key === "ArrowUp" ? BallotMessage.MovedTier({ id: item.id, by: -1 })
            : key === "ArrowDown" ? BallotMessage.MovedTier({ id: item.id, by: 1 })
            : undefined, { preventDefault: true })
          .children(
            h.span.class("app-tier-chip-body").children(label(item, true)),
            Menu(h, {
              key: `tier-${item.id}`,
              props: {
                label: `Move ${subjectName(item.subject)} to a tier`,
                align: "end",
                triggerClass: "app-tier-chip-menu",
                items: [
                  ...tiers.map((t) => ({ value: t.key, label: `${t.label} tier`, hint: at === t.key ? "Here" : `${t.points} pts` })),
                  { value: UNPLACED, label: "Unplaced", separator: true, disabled: at === UNPLACED }
                ]
              },
              slots: { trigger: [Icon(h, "caret-down", { size: 12, weight: "bold" })] },
              onEmit: { Picked: ({ value }) => BallotMessage.Placed({ id: item.id, tier: value }) }
            })
          )
      }
      const zone = (key: string) =>
        h.div.class("app-tier-zone").attr("data-active", model.dragging !== null ? "" : undefined)
          .dropTarget({ accepts: [DRAG], dropEffect: "move" })
          .on("drop", ({ data }) => BallotMessage.Placed({ id: data[DRAG] ?? "", tier: key }))
          .children(
            items.filter((item) => item.disabled === null && (draft.tiers[item.id] ?? UNPLACED) === key).map(chip)
          )
      return h.div.class("app-tier-board").attr("aria-label", "Tier board").children(
        tiers.map((tier) =>
          h.div.key(tier.key).class("app-tier-row").children(
            h.div.class("app-tier-label").style({ backgroundColor: tier.color, color: readableOn(tier.color) }).children(
              h.span.class("app-tier-letter").children(tier.label),
              h.span.class("app-tier-points").children(`${tier.points} pts`)
            ),
            zone(tier.key)
          )
        ),
        h.div.key(UNPLACED).class("app-tier-row", "app-tier-pool").children(
          h.div.class("app-tier-label", "app-tier-label-pool").children(
            h.span.class("app-tier-pool-title").children("Unplaced"),
            h.span.class("app-tier-points").children(String(items.filter((i) => i.disabled === null && draft.tiers[i.id] === undefined).length))
          ),
          zone(UNPLACED)
        ),
        keys.length > 0 && null
      )
    }

    const textBallot = () => {
      const limit = textMaxOf(award)
      return h.div.class("app-text-ballot").children(
        draft.texts.map((text, index) =>
          h.div.key(String(index)).class("app-text-answer").children(
            h.label.class("app-text-label").attr("for", `answer-${index}`).children(
              draft.texts.length > 1 || award.max_choices > 1 ? `Answer ${index + 1}` : "Your answer"
            ),
            h.div.class("app-text-field").children(
              h.textarea.class("ui-control", "ui-textarea", "app-text-input").attrs({
                id: `answer-${index}`,
                rows: "2",
                maxlength: String(limit),
                placeholder: index === 0 ? "Type it exactly as you remember it" : "Another one",
                "aria-invalid": text.length > limit ? "true" : undefined
              }).value(text).on("input", ({ value }) => BallotMessage.EditedText({ index, text: value })),
              draft.texts.length > 1 &&
                IconButton(h, { label: "Remove answer", size: "sm" }).class("app-text-remove")
                  .on("click", BallotMessage.RemovedTextField({ index })).children(Icon(h, "x", { size: 13 }))
            ),
            h.span.class("app-text-count").attr("data-near", text.length > limit * 0.9 ? "" : undefined).children(`${text.length}/${limit}`)
          )
        ),
        draft.texts.length < award.max_choices &&
          Button(h, { variant: "ghost", size: "sm" }).class("app-text-more").on("click", BallotMessage.AddedTextField())
            .children(Icon(h, "plus", { size: 13, weight: "bold" }), "Add another answer")
      )
    }

    const isMessages = nomineeTypeOf(award) === "message"
    const addMessage = award.nominee_source === "open" && isMessages && award.method !== "text" &&
      h.div.class("app-add-own").children(
        h.span.class("app-add-own-icon").children(Icon(h, "chat-circle-text", { size: 15 })),
        h.span.class("app-add-own-text").children("Don't see it? Find any message you can read."),
        Button(h, { size: "sm" }).on("click", BallotMessage.OpenedSearch()).children(Icon(h, "magnifying-glass", { size: 13 }), "Search messages"),
        MessageSearch(h, {
          key: "ballot-message-search",
          props: {
            open: model.searching,
            title: "Add a message",
            actionLabel: "Add",
            marked: [...nominees.flatMap((n) => n.entry?.message?.id ?? []), ...draft.messages.map((m) => m.id)],
            markLabel: "On the list",
            blockedAuthor: award.allow_self_vote ? null : viewerId,
            blockedLabel: "Yours"
          },
          onEmit: {
            Picked: ({ message }) => BallotMessage.AddedMessage({ message }),
            Closed: () => BallotMessage.ClosedSearch()
          }
        })
      )

    const addYourOwn = award.nominee_source === "open" && !isMessages && award.method !== "text" &&
      h.form.class("app-add-own").on("submit", BallotMessage.SubmittedAdd()).children(
        h.span.class("app-add-own-icon").children(Icon(h, "pencil-simple", { size: 15 })),
        h.input.class("ui-control", "ui-input", "app-add-own-input").attrs({
          placeholder: "Add your own",
          "aria-label": "Add your own",
          maxlength: String(textMaxOf(award))
        }).value(model.addText).on("input", ({ value }) => BallotMessage.EditedAdd({ text: value })),
        Button(h, { size: "sm" }).attr("type", "submit").attr("disabled", model.addText.trim() === "" ? "" : undefined).children("Add")
      )

    const body = (() => {
      switch (award.method) {
        case "plurality":
          return pickGrid(false)
        case "approval":
          return pickGrid(true)
        case "ranked":
          return ranked()
        case "star":
        case "score":
          return scores()
        case "tier":
          return tierBoard()
        case "text":
          return textBallot()
      }
    })()

    return h.section.class("app-ballot").attr("aria-label", "Your vote").children(
      h.div.class("app-ballot-head").children(
        h.div.class("app-ballot-head-text").children(
          h.h2.class("ui-section").children(saved === null ? "Cast your vote" : "Your vote"),
          h.p.class("app-ballot-help").children(methodHelp(award), award.method === "ranked" && rankedModeOf(award) === "irv" ? "" : "")
        ),
        award.method === "approval" &&
          h.span.class("app-count").children(`${draft.picks.length} of ${award.max_choices} picked`),
        award.me !== undefined && award.me !== null && award.me.weight !== 1 &&
          h.span.class("app-weight").children(`Your vote counts ${award.me.weight}×`)
      ),
      body,
      addYourOwn,
      addMessage,
      addMessage && MessageSuggestions(h, {
        key: "ballot-suggestions",
        props: {
          awardId: award.id,
          actionLabel: "Add",
          marked: [...nominees.flatMap((n) => n.entry?.message?.id ?? []), ...draft.messages.map((m) => m.id)],
          markLabel: "On the list",
          blockedAuthor: award.allow_self_vote ? null : viewerId,
          blockedLabel: "Yours"
        },
        onEmit: { Picked: ({ message }) => BallotMessage.AddedMessage({ message }) }
      }),
      h.div.class("app-ballot-bar").children(
        h.div.class("app-ballot-status").attr("aria-live", "polite").children(
          model.notice !== null
            ? h.span.class("app-ballot-notice").children(Icon(h, "warning-circle", { size: 14, weight: "fill" }), model.notice)
            : dirty
            ? h.span.class("app-ballot-dirty").children(h.span.class("app-dirty-dot"), "Unsaved changes")
            : saved !== null
            ? h.span.class("app-ballot-saved").children(Icon(h, "check-circle", { size: 14, weight: "fill" }), "Saved ", TimeAgo(h, saved.updated_at, { inline: true }))
            : h.span(problem ?? "Ready to save.")
        ),
        h.div.class("app-ballot-actions").children(
          saved !== null && !dirty &&
            Button(h, { variant: "ghost", size: "md" }).attr("disabled", model.saving ? "" : undefined)
              .on("click", BallotMessage.ClickedClear()).children("Remove vote"),
          dirty && saved !== null &&
            Button(h, { variant: "ghost" }).on("click", BallotMessage.ClickedReset()).children("Undo changes"),
          Button(h, { variant: "primary" }).attrs({
            disabled: model.saving || (!dirty && saved !== null) ? "" : undefined,
            "aria-disabled": problem !== null ? "true" : undefined,
            "data-track": "save-ballot"
          }).on("click", BallotMessage.ClickedSave()).children(
            model.saving ? "Saving…" : saved === null ? "Submit vote" : "Update vote"
          )
        )
      )
    )
  }
})
