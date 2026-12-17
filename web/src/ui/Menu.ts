import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Menu as KitMenu } from "effect/ui/kit"
import { Icon, type IconName } from "./Icon.ts"
import "./popup.css"

export const MenuEntry = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  icon: Schema.optional(Schema.String),
  hint: Schema.optional(Schema.String),
  danger: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  /** A link item: following it navigates. */
  href: Schema.optional(Schema.String),
  /** A heading drawn above this item. */
  heading: Schema.optional(Schema.String),
  /** A hairline drawn above this item. */
  separator: Schema.optional(Schema.Boolean)
})
export type MenuEntry = typeof MenuEntry.Type

const MenuMessage = UiSchema.TaggedEnum({
  RequestedOpenMenu: {},
  RequestedCloseMenu: {},
  PickedItem: { value: Schema.String }
})

export const MenuEvents = UiSchema.TaggedEnum({ Picked: { value: Schema.String } })

/**
 * A menu of actions that scales out of its trigger. The caller fills the `trigger` slot and hears
 * `Picked`. Drawn on the kit's headless Menu, which owns focus, typeahead and dismissal.
 */
export const Menu = Html.component({
  name: "Menu",
  props: Schema.Struct({
    label: Schema.String,
    items: Schema.Array(MenuEntry),
    align: Schema.optional(Schema.Literals(["start", "center", "end"])),
    triggerClass: Schema.optional(Schema.String)
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: MenuMessage,
  events: MenuEvents,
  slots: ["trigger"],
  restore: false
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpenMenu: ($) => $.evolve({ open: true }),
    RequestedCloseMenu: ($) => $.evolve({ open: false }),
    PickedItem: ($, { value }) => $.evolve({ open: false }).emit(MenuEvents.Picked({ value }))
  },
  view: (h, model) =>
    KitMenu(h, {
      props: {
        open: model.open,
        items: h.props.items.map((item) => ({ value: item.value, label: item.label, disabled: item.disabled === true })),
        align: h.props.align ?? "start",
        sideOffset: 6,
        collisionPadding: 16
      },
      onEmit: {
        RequestedOpen: () => MenuMessage.RequestedOpenMenu(),
        RequestedClose: () => MenuMessage.RequestedCloseMenu(),
        Picked: ({ value }) => MenuMessage.PickedItem({ value }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined
      },
      view: (menu) =>
        h.div.style({ display: "contents" }).children(
          menu.trigger({
            element: h.button.class(h.props.triggerClass ?? "ui-icon-button").attrs({
              type: "button",
              "aria-label": h.props.label
            })
          }).children(h.slots.trigger),
          menu.positioner(h.div.class("ui-popup-positioner")).children(
            menu.popup(h.div.class("ui-popup", "ui-popup-list")).children(
              h.props.items.flatMap((item) => {
                const inner = [
                  h.span.class("ui-popup-lead").children(
                    item.icon !== undefined && Icon(h, item.icon as IconName, { size: 16 })
                  ),
                  h.span.class("ui-popup-label").children(item.label),
                  item.hint !== undefined && h.span.class("ui-popup-hint").children(item.hint)
                ]
                const flags = { "data-danger": item.danger === true ? "" : undefined }
                return [
                  item.separator === true ? menu.separator(h.div.key(`${item.value}-sep`).class("ui-popup-separator")) : null,
                  item.heading !== undefined
                    ? h.div.key(`${item.value}-heading`).class("ui-popup-group-label").children(item.heading)
                    : null,
                  item.href !== undefined
                    ? menu.linkItem({ element: h.a.class("ui-popup-item").attrs({ ...flags, href: item.href }), value: item.value })
                      .children(inner)
                    : menu.item({ element: h.div.class("ui-popup-item").attrs(flags), value: item.value }).children(inner)
                ]
              })
            )
          )
        )
    })
})
