import { GuessWhoSaidIt } from "#api/commands"
import { GetWhoSaidIt } from "#api/queries"
import type { WhoSaidItOption, WhoSaidItRound } from "#domain/Api"
import { Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PageFailure } from "../../components/common.ts"
import { Avatar } from "../../ui/Avatar.ts"
import { Button } from "../../ui/Button.ts"
import { Icon } from "../../ui/Icon.ts"
import { Kbd } from "../../ui/Kbd.ts"
import { Empty, Page, PageHeader } from "../../ui/Page.ts"
import "./who-said-it.css"

const MAX_SEEN = 200

const GameMessage = UiSchema.TaggedEnum({
  Picked: { id: Schema.String, token: Schema.String, pick: Schema.String },
  Guessed: { answer: Schema.String, correct: Schema.Boolean },
  Failed: { message: Schema.String },
  Next: {},
  Pressed: { key: Schema.String }
})

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

const Model = Schema.Struct({
  n: Schema.Number,
  seen: Schema.Array(Schema.String),
  roundId: Schema.NullOr(Schema.String),
  pick: Schema.NullOr(Schema.String),
  answer: Schema.NullOr(Schema.String),
  error: Schema.NullOr(Schema.String),
  right: Schema.Number,
  played: Schema.Number,
  streak: Schema.Number,
  best: Schema.Number
})

const RIGHT = ["Yep.", "Called it.", "Obviously.", "You know them too well.", "Correct, sadly."]
const WRONG = ["Nope.", "Not them.", "Wrong person.", "Close, but no."]
const pickLine = (list: ReadonlyArray<string>, n: number) => list[n % list.length]!

export const WhoSaidItPage = Html.component({
  name: "WhoSaidItPage",
  model: Model,
  message: GameMessage,
  queries: {
    round: { query: GetWhoSaidIt, args: ({ model }) => ({ n: model.n, seen: model.seen }) },
    upcoming: {
      query: GetWhoSaidIt,
      args: ({ model }) =>
        model.answer !== null && model.roundId !== null
          ? { n: model.n + 1, seen: [...model.seen, model.roundId].slice(-MAX_SEEN) }
          : undefined
    }
  }
}).make({
  init: () => ({ n: 0, seen: [], roundId: null, pick: null, answer: null, error: null, right: 0, played: 0, streak: 0, best: 0 }),
  update: ($, message) => {
    const picked = (id: string, token: string, pick: string) =>
      $.model.pick !== null
        ? $.model
        : $.evolve({ pick, roundId: id, error: null }).run(
          GuessWhoSaidIt.make({ token, pick }).pipe(Command.match({
            onSuccess: ({ answer, correct }) => GameMessage.Guessed({ answer, correct }),
            onFailure: (error) => GameMessage.Failed({ message: error.message })
          }))
        )
    const next = () =>
      $.model.answer === null || $.model.roundId === null
        ? $.model
        : $.evolve({
          n: $.model.n + 1,
          seen: [...$.model.seen, $.model.roundId].slice(-MAX_SEEN),
          roundId: null,
          pick: null,
          answer: null,
          error: null
        })
    return GameMessage.match(message, {
      Pressed: ({ key }) => {
        const result = $.queries.round
        const round = AsyncResult.isSuccess(result) ? result.value.round : null
        if (round === null) return $.model
        const slot = Number(key) - 1
        const o = $.model.pick === null && Number.isInteger(slot) && slot >= 0 ? round.options[slot] : undefined
        if (o !== undefined) return picked(round.id, round.token, o.id)
        return key === "Enter" || key === "ArrowRight" ? next() : $.model
      },
      Picked: ({ id, token, pick }) => picked(id, token, pick),
      Guessed: ({ answer, correct }) => {
        const streak = correct ? $.model.streak + 1 : 0
        return $.evolve({
          answer,
          played: $.model.played + 1,
          right: $.model.right + (correct ? 1 : 0),
          streak,
          best: Math.max($.model.best, streak)
        })
      },
      Failed: ({ message }) => $.evolve({ error: message, pick: null, roundId: null }),
      Next: () => next()
    })
  },
  subscriptions: () => [
    Subscription.make(
      "keys",
      Stream.fromEventListener<KeyboardEvent>(window, "keydown").pipe(
        Stream.filter((e) => !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && !typing(e.target) && (/^[1-4]$/.test(e.key) || e.key === "Enter" || e.key === "ArrowRight")),
        Stream.map((e) => GameMessage.Pressed({ key: e.key }))
      )
    )
  ],
  head: () => [Head.title("Who said it")],
  view: (h, model) => {
    const score = h.div.class("app-wsi-score").attr("aria-live", "polite").children(
      h.span.class("app-wsi-stat").children(h.strong(String(model.right)), ` of ${model.played}`),
      h.span.class("app-wsi-stat").attr("data-hot", model.streak >= 3 ? "" : undefined).children(
        Icon(h, "sparkle", { size: 14, weight: "fill" }),
        h.strong(String(model.streak)),
        " in a row"
      ),
      model.best > 0 && h.span.class("app-wsi-stat app-wsi-best").children(`Best ${model.best}`)
    )

    const header = PageHeader(h, {
      title: "Who said it",
      description: "A real message from a channel you can read. Pick who sent it.",
      actions: model.played > 0 ? [score] : []
    })

    const option = (round: WhoSaidItRound, o: WhoSaidItOption, i: number) => {
      const state = model.answer === null
        ? model.pick === o.id ? "pending" : undefined
        : o.id === model.answer ? "right" : o.id === model.pick ? "wrong" : "out"
      return h.button.key(o.id).class("app-wsi-option").style({ "--i": String(i) }).attrs({
        type: "button",
        "data-state": state,
        "data-slot": String(i),
        "aria-disabled": model.pick !== null ? "true" : undefined,
        "aria-label": o.display_name
      }).on("click", GameMessage.Picked({ id: round.id, token: round.token, pick: o.id })).children(
        Avatar(h, { id: o.id, name: o.display_name, image: o.avatar_url }, 40),
        h.span.class("app-wsi-name").children(o.display_name),
        model.answer === null
          ? Kbd(h, String(i + 1))
          : o.id === model.answer
          ? Icon(h, "check-circle", { size: 20, weight: "fill" })
          : o.id === model.pick
          ? Icon(h, "x-circle", { size: 20, weight: "fill" })
          : null
      )
    }

    const verdict = (round: WhoSaidItRound) => {
      if (model.answer === null) return null
      const author = round.options.find((o) => o.id === model.answer)
      const correct = model.pick === model.answer
      return h.div.key(`v-${round.id}`).class("app-wsi-verdict").attr("data-correct", correct ? "" : undefined).children(
        h.p.class("app-wsi-verdict-line").children(
          h.strong(correct ? pickLine(RIGHT, model.played) : pickLine(WRONG, model.played)),
          " ",
          correct ? `${author?.display_name ?? "They"} said it.` : `It was ${author?.display_name ?? "someone else"}.`
        ),
        Button(h, { variant: "primary" }).on("click", GameMessage.Next()).children(
          "Next",
          Icon(h, "arrow-right", { size: 16 })
        )
      )
    }

    const board = (round: WhoSaidItRound, waiting: boolean) =>
      h.section.class("app-wsi").attrs({ "aria-busy": waiting ? "true" : "false", "aria-label": "Round" })
        .children(
          h.figure.key(`q-${round.id}`).class("app-wsi-quote").attr("data-state", model.answer === null ? undefined : model.pick === model.answer ? "right" : "wrong").children(
            h.span.class("app-wsi-mark").attr("aria-hidden", "true").children("\u201C"),
            h.blockquote.class("app-wsi-text").children(round.text)
          ),
          h.div.key(`o-${round.id}`).class("app-wsi-options").attrs({ role: "group", "aria-label": "Who said it?" })
            .children(round.options.map((o, i) => option(round, o, i))),
          model.error !== null && h.p.class("app-wsi-error").attr("role", "alert").children(model.error),
          verdict(round)
        )

    return Page(h).children(
      header,
      AsyncResult.match(h.queries.round, {
        onInitial: () =>
          h.div.class("app-wsi").attr("aria-busy", "true").children(
            h.div.class("app-wsi-quote app-wsi-ghost"),
            h.div.class("app-wsi-options").children([0, 1, 2, 3].map((i) => h.div.key(String(i)).class("app-wsi-option app-wsi-ghost")))
          ),
        onFailure: (failure) => PageFailure(h, failure),
        onSuccess: ({ value, waiting }) =>
          value.round === null
            ? Empty(h, {
              emoji: "🫗",
              title: "Out of messages",
              description: model.played > 0
                ? `You went through every message we had for you. Final score: ${model.right} of ${model.played}.`
                : "There aren't any messages to guess from in the channels you can read."
            })
            : board(value.round, waiting)
      })
    )
  }
})
