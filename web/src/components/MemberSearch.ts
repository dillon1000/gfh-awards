import { Member } from "#domain/Api"
import { memberName } from "#domain/awards"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Combobox } from "effect/ui/kit"
import { Icon } from "../ui/Icon.ts"
import { Spinner } from "../ui/Skeleton.ts"
import "../ui/popup.css"
import "./member-search.css"
import { MemberLine } from "./common.ts"

const MemberSearchMessage = UiSchema.TaggedEnum({
  RequestedOpenSearch: {},
  RequestedCloseSearch: {},
  TypedQuery: { q: Schema.String },
  PickedId: { id: Schema.String }
})

/** Names no form, so Enter in the search never submits the form around it. */
const DETACHED = "member-search-no-form"

export const MemberSearchEvents = UiSchema.TaggedEnum({
  Typed: { q: Schema.String },
  Picked: { member: Member }
})

/**
 * A search box for server members whose results float in the top layer, so the list is never
 * clipped by the box it sits in. The caller owns the text and the results and hears `Typed` and `Picked`.
 */
export const MemberSearch = Html.component({
  name: "MemberSearch",
  props: Schema.Struct({
    label: Schema.String,
    placeholder: Schema.String,
    query: Schema.String,
    results: Schema.Array(Member),
    loading: Schema.Boolean,
    marked: Schema.optional(Schema.Array(Schema.String)),
    markLabel: Schema.optional(Schema.String),
    id: Schema.optional(Schema.String)
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: MemberSearchMessage,
  events: MemberSearchEvents,
  restore: false
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpenSearch: ($) => $.evolve({ open: true }),
    RequestedCloseSearch: ($) => $.evolve({ open: false }),
    TypedQuery: ($, { q }) => $.evolve({ open: q.trim() !== "" }).emit(MemberSearchEvents.Typed({ q })),
    PickedId: ($, { id }) => {
      const member = $.props.results.find((m) => m.id === id)
      return member === undefined
        ? $.evolve({ open: false })
        : $.evolve({ open: false }).emit(MemberSearchEvents.Picked({ member }))
    }
  },
  view: (h, model) => {
    const { results, query, loading } = h.props
    const byId = new Map(results.map((m) => [m.id, m]))
    const marked = new Set(h.props.marked ?? [])
    return Combobox(h, {
      props: {
        open: model.open && query.trim() !== "",
        value: null,
        inputValue: query,
        items: results.map((m) => ({ value: m.id, label: memberName(m) })),
        filter: "none",
        autoHighlight: true,
        openOnInputClick: false,
        sideOffset: 6,
        collisionPadding: 16,
        form: DETACHED,
        ...(h.props.id === undefined ? {} : { id: h.props.id })
      },
      onEmit: {
        RequestedOpen: () => MemberSearchMessage.RequestedOpenSearch(),
        RequestedClose: () => MemberSearchMessage.RequestedCloseSearch(),
        Picked: ({ value }) => (typeof value === "string" ? MemberSearchMessage.PickedId({ id: value }) : undefined),
        RequestedInputValue: ({ inputValue, reason }) =>
          reason === "item-press" || reason === "list-navigation" || reason === "focus-out"
            ? undefined
            : MemberSearchMessage.TypedQuery({ q: inputValue }),
        Highlighted: () => undefined,
        Settled: () => undefined
      },
      view: (combobox) =>
        h.div.style({ display: "contents" }).children(
          combobox.inputGroup(h.div.class("ui-input-wrap")).children(
            h.span.class("ui-input-lead").children(Icon(h, "magnifying-glass", { size: 15 })),
            combobox.input(h.input.class("ui-control", "ui-input").attrs({
              form: DETACHED,
              type: "text",
              autocomplete: "off",
              placeholder: h.props.placeholder,
              "aria-label": h.props.label
            }))
          ),
          combobox.positioner(h.div.class("ui-popup-positioner")).children(
            combobox.popup(h.div.class("ui-popup", "ui-popup-list", "app-member-search-popup")).children(
              combobox.empty(h.div.class("app-combobox-note")).children(
                loading ? [Spinner(h, { size: 14 }), "Searching…"] : "No one by that name."
              ),
              combobox.list(h.div).children(
                combobox.items.map(({ value }) => {
                  const member = byId.get(value)
                  return member === undefined ? null : combobox.item({ element: h.div.class("app-combobox-option"), value }).children(
                    MemberLine(h, member, { size: 24, sub: `@${member.username}` }),
                    marked.has(member.id) && h.span.class("app-count").children(h.props.markLabel ?? "Added")
                  )
                })
              )
            )
          )
        )
    })
  }
})
