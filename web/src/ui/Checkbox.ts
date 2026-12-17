import type { Html } from "effect/ui/html"
import { Checkbox as KitCheckbox } from "effect/ui/kit"
import "./checkbox.css"

const Tick = <M>(h: Html.H<M>) =>
  h.svg.attrs({ viewBox: "0 0 12 12", width: "10", height: "10", "aria-hidden": "true" }).children(
    h.path.attrs({
      d: "M2.5 6.2 5 8.6l4.5-5",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.8",
      "stroke-linecap": "round",
      "stroke-linejoin": "round"
    })
  )

/** A checkbox whose tick scales in. Drawn on the kit's headless Checkbox, so it needs a key. */
export const Checkbox = <M>(h: Html.H<M>, options: {
  readonly key: string
  readonly label: string
  readonly checked: boolean
  readonly onToggle: (checked: boolean) => M
  readonly disabled?: boolean
  readonly showLabel?: boolean
}) =>
  KitCheckbox(h, {
    key: options.key,
    props: { checked: options.checked, disabled: options.disabled === true },
    onEmit: { Toggled: ({ checked }) => options.onToggle(checked) },
    view: (checkbox) => {
      const root = checkbox.root(h.button.class("ui-checkbox").attr("aria-label", options.label)).children(
        h.span.class("ui-checkbox-tick").children(Tick(h))
      )
      return options.showLabel === true
        ? h.label.class("ui-checkbox-label").children(root, options.label)
        : root
    }
  })
