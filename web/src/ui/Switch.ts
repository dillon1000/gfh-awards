import type { Html } from "effect/ui/html"
import { Switch as KitSwitch } from "effect/ui/kit"
import "./switch.css"

/** An on/off switch with a hit area larger than it looks. Drawn on the kit's headless Switch. */
export const Switch = <M>(h: Html.H<M>, options: {
  readonly label: string
  readonly checked: boolean
  readonly onToggle: (checked: boolean) => M
  readonly disabled?: boolean
  /** Shows the label beside the switch rather than only naming it. */
  readonly showLabel?: boolean
}) =>
  KitSwitch(h, {
    props: { checked: options.checked, disabled: options.disabled === true },
    onToggle: ({ checked }) => options.onToggle(checked),
    view: (parts) => {
      const root = parts.root(h.button.class("ui-switch").attr("aria-label", options.label)).children(
        parts.thumb(h.span.class("ui-switch-thumb"))
      )
      return options.showLabel === true
        ? h.label.class("ui-switch-label").children(root, options.label)
        : root
    }
  })
