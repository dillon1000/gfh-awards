import { GetSuggestions } from "#api/queries"
import { DiscordMessage } from "#domain/Api"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "../ui/Button.ts"
import { Icon } from "../ui/Icon.ts"
import { LabelTags, MessageCard } from "./DiscordMessage.ts"
import "./message-search.css"

const SuggestionsMessage = UiSchema.TaggedEnum({
  ClickedPick: { id: Schema.String }
})

export const SuggestionsEvents = UiSchema.TaggedEnum({
  Picked: { message: DiscordMessage }
})

/**
 * Messages the archive suggests for a message award, from channels the viewer can read. Each
 * award in a season gets different ones.
 */
export const MessageSuggestions = Html.component({
  name: "MessageSuggestions",
  props: Schema.Struct({
    awardId: Schema.Number,
    actionLabel: Schema.String,
    marked: Schema.Array(Schema.String),
    markLabel: Schema.String,
    blockedAuthor: Schema.NullOr(Schema.String),
    blockedLabel: Schema.String
  }),
  model: Schema.Struct({}),
  message: SuggestionsMessage,
  events: SuggestionsEvents,
  queries: { suggestions: { query: GetSuggestions, args: ({ props }) => ({ awardId: props.awardId }) } }
}).make({
  init: () => ({}),
  update: ($, message) =>
    SuggestionsMessage.match(message, {
      ClickedPick: ({ id }) => {
        const list = AsyncResult.isSuccess($.queries.suggestions) ? $.queries.suggestions.value.messages : []
        const picked = list.find((m) => m.id === id)
        return picked === undefined ? $.model : $.emit(SuggestionsEvents.Picked({ message: picked }))
      }
    }),
  view: (h) => {
    const result = h.queries.suggestions
    const list = AsyncResult.isSuccess(result) ? result.value.messages : []
    if (list.length === 0) return h.div.class("app-suggest").attr("hidden", "")
    const marked = new Set(h.props.marked)
    return h.div.class("app-suggest").children(
      h.div.class("app-suggest-head").children(Icon(h, "sparkle", { size: 14 }), h.span("Suggested messages")),
      h.ul.class("app-ms-list").children(
        list.map((m) => {
          const mine = h.props.blockedAuthor !== null && m.author.id === h.props.blockedAuthor
          const taken = marked.has(m.id)
          return h.li.key(m.id).class("app-ms-item").attr("data-muted", mine || taken ? "" : undefined).children(
            MessageCard(h, m, {
              marked: taken ? h.props.markLabel : mine ? h.props.blockedLabel : undefined,
              action: taken || mine
                ? []
                : [Button(h, { size: "sm", variant: "primary" }).on("click", SuggestionsMessage.ClickedPick({ id: m.id })).children(h.props.actionLabel)]
            }),
            LabelTags(h, m)
          )
        })
      )
    )
  }
})
