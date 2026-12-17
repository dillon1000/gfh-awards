import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Select as KitSelect } from "effect/ui/kit"
import { Icon } from "./Icon.ts"
import "./popup.css"
import "./select.css"

export const SelectOption = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  hint: Schema.optional(Schema.String)
})
export type SelectOption = typeof SelectOption.Type

const SelectMessage = UiSchema.TaggedEnum({
  RequestedOpenSelect: {},
  RequestedCloseSelect: {},
  PickedOption: { value: Schema.String }
})

export const SelectEvents = UiSchema.TaggedEnum({ Picked: { value: Schema.String } })

/**
 * A select that fills its row like an input (`field`), or hugs its content in a toolbar
 * (`inline`). The caller owns the value and hears `Picked`; drawn on the kit's headless Select.
 */
export const Select = Html.component({
  name: "Select",
  props: Schema.Struct({
    label: Schema.String,
    value: Schema.NullOr(Schema.String),
    options: Schema.Array(SelectOption),
    placeholder: Schema.optional(Schema.String),
    variant: Schema.optional(Schema.Literals(["field", "inline"])),
    id: Schema.optional(Schema.String),
    disabled: Schema.optional(Schema.Boolean)
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: SelectMessage,
  events: SelectEvents,
  restore: false
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpenSelect: ($) => $.evolve({ open: true }),
    RequestedCloseSelect: ($) => $.evolve({ open: false }),
    PickedOption: ($, { value }) => $.evolve({ open: false }).emit(SelectEvents.Picked({ value }))
  },
  view: (h, model) => {
    const current = h.props.options.find((o) => o.value === h.props.value)
    return KitSelect(h, {
      props: {
        open: model.open,
        value: h.props.value,
        items: h.props.options.map((o) => ({ value: o.value, label: o.label })),
        sideOffset: 6,
        collisionPadding: 16,
        align: h.props.variant === "inline" ? "end" : "start",
        alignItemWithTrigger: false,
        disabled: h.props.disabled === true,
        ...(h.props.id === undefined ? {} : { id: h.props.id })
      },
      onEmit: {
        RequestedOpen: () => SelectMessage.RequestedOpenSelect(),
        RequestedClose: () => SelectMessage.RequestedCloseSelect(),
        Picked: ({ value }) => (typeof value === "string" ? SelectMessage.PickedOption({ value }) : undefined),
        Settled: () => undefined
      },
      view: (select) =>
        h.div.style({ display: "contents" }).children(
          select.trigger(
            h.button.class("ui-select-trigger").attrs({
              "aria-label": h.props.label,
              "data-variant": h.props.variant ?? "field"
            })
          ).children(
            h.span.class("ui-select-value").attr("data-placeholder", current === undefined ? "" : undefined).children(
              current?.label ?? h.props.placeholder ?? "Select…"
            ),
            h.span.class("ui-select-caret").children(Icon(h, "caret-up-down", { size: 13, weight: "bold" }))
          ),
          select.positioner(h.div.class("ui-popup-positioner")).children(
            select.popup(h.div.class("ui-popup", "ui-popup-list", "ui-select-popup")).children(
              h.props.options.map((o) =>
                select.item({ element: h.div.class("ui-popup-item"), value: o.value }).children(
                  h.span.class("ui-popup-lead").children(
                    select.itemIndicator({ element: h.span, value: o.value })?.children(
                      Icon(h, "check", { size: 12, weight: "bold" })
                    )
                  ),
                  select.itemText(h.div.class("ui-popup-label")).children(o.label),
                  o.hint !== undefined && h.span.class("ui-popup-hint").children(o.hint)
                )
              )
            )
          )
        )
    })
  }
})
