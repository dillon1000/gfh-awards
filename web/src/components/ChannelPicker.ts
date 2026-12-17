import { MessageChannel } from "#domain/Api"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Combobox } from "effect/ui/kit"
import { Icon } from "../ui/Icon.ts"
import "../ui/popup.css"
import "./member-search.css"

const ChannelPickerMessage = UiSchema.TaggedEnum({
  RequestedOpenList: {},
  RequestedCloseList: {},
  TypedQuery: { q: Schema.String },
  PickedId: { id: Schema.String },
  RemovedId: { id: Schema.String }
})

export const ChannelPickerEvents = UiSchema.TaggedEnum({ Changed: { ids: Schema.Array(Schema.String) } })

const DETACHED = "channel-picker-no-form"

/** Picks channels from a list, shown as removable chips above a filterable list. The caller owns the ids. */
export const ChannelPicker = Html.component({
  name: "ChannelPicker",
  props: Schema.Struct({
    label: Schema.String,
    placeholder: Schema.String,
    channels: Schema.Array(MessageChannel),
    selected: Schema.Array(Schema.String),
    id: Schema.optional(Schema.String)
  }),
  model: Schema.Struct({ q: Schema.String, open: Schema.Boolean }),
  message: ChannelPickerMessage,
  events: ChannelPickerEvents,
  restore: false
}).make({
  init: () => ({ q: "", open: false }),
  update: ($, message) => {
    const { selected } = $.props
    return ChannelPickerMessage.match(message, {
      RequestedOpenList: () => $.evolve({ open: true }),
      RequestedCloseList: () => $.evolve({ open: false }),
      TypedQuery: ({ q }) => $.evolve({ q, open: true }),
      PickedId: ({ id }) =>
        $.evolve({ q: "" }).emit(ChannelPickerEvents.Changed({
          ids: selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]
        })),
      RemovedId: ({ id }) => $.emit(ChannelPickerEvents.Changed({ ids: selected.filter((x) => x !== id) }))
    })
  },
  view: (h, model) => {
    const { channels, selected } = h.props
    const byId = new Map(channels.map((c) => [c.id, c]))
    const q = model.q.trim().toLowerCase()
    const shown = channels.filter((c) => q === "" || c.name.toLowerCase().includes(q) || (c.category ?? "").toLowerCase().includes(q))
    const picked = new Set(selected)
    return h.div.class("app-people-picker").children(
      selected.length > 0 &&
        h.ul.class("app-people-chips").attr("aria-label", h.props.label).children(
          selected.map((id) =>
            h.li.key(id).class("app-people-chip", "app-channel-chip").children(
              Icon(h, "hash", { size: 13 }),
              h.span.class("app-people-chip-name").children(byId.get(id)?.name ?? id),
              h.button.class("app-people-chip-remove").attrs({ type: "button", "aria-label": `Remove #${byId.get(id)?.name ?? id}` })
                .on("click", ChannelPickerMessage.RemovedId({ id }))
                .children(Icon(h, "x", { size: 12, weight: "bold" }))
            )
          )
        ),
      Combobox(h, {
        props: {
          open: model.open,
          value: null,
          inputValue: model.q,
          items: shown.map((c) => ({ value: c.id, label: c.name })),
          filter: "none",
          autoHighlight: true,
          openOnInputClick: true,
          sideOffset: 6,
          collisionPadding: 16,
          form: DETACHED,
          ...(h.props.id === undefined ? {} : { id: h.props.id })
        },
        onEmit: {
          RequestedOpen: () => ChannelPickerMessage.RequestedOpenList(),
          RequestedClose: () => ChannelPickerMessage.RequestedCloseList(),
          Picked: ({ value }) => (typeof value === "string" ? ChannelPickerMessage.PickedId({ id: value }) : undefined),
          RequestedInputValue: ({ inputValue, reason }) =>
            reason === "item-press" || reason === "list-navigation" || reason === "focus-out"
              ? undefined
              : ChannelPickerMessage.TypedQuery({ q: inputValue }),
          Highlighted: () => undefined,
          Settled: () => undefined
        },
        view: (combobox) =>
          h.div.style({ display: "contents" }).children(
            combobox.inputGroup(h.div.class("ui-input-wrap")).children(
              h.span.class("ui-input-lead").children(Icon(h, "hash", { size: 15 })),
              combobox.input(h.input.class("ui-control", "ui-input").attrs({
                form: DETACHED,
                type: "text",
                autocomplete: "off",
                placeholder: h.props.placeholder,
                "aria-label": h.props.label
              }))
            ),
            combobox.positioner(h.div.class("ui-popup-positioner")).children(
              combobox.popup(h.div.class("ui-popup", "ui-popup-list", "app-member-search-popup", "app-channel-popup")).children(
                combobox.empty(h.div.class("app-combobox-note")).children("No channel by that name."),
                combobox.list(h.div).children(
                  combobox.items.map(({ value }) => {
                    const c = byId.get(value)
                    return c === undefined ? null : combobox.item({ element: h.div.class("app-combobox-option"), value }).children(
                      h.span.class("app-channel-option").children(
                        Icon(h, c.type === "voice" || c.type === "stage" ? "speaker-high" : c.type === "forum" ? "chats-circle" : "hash", { size: 14 }),
                        h.span.class("app-channel-option-name").children(c.name),
                        c.category !== null && h.span.class("app-channel-option-cat").children(c.category)
                      ),
                      picked.has(c.id) && Icon(h, "check", { size: 14, weight: "bold" })
                    )
                  })
                )
              )
            )
          )
      })
    )
  }
})
