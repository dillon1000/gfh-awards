import type { Html } from "effect/ui/html"
import "./button.css"
import { withTip } from "./Tooltip.ts"

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "dangerFilled"
export type ButtonSize = "sm" | "md"

export interface ButtonOptions {
  readonly variant?: ButtonVariant
  readonly size?: ButtonSize
}

/**
 * Text buttons in five variants. Returns the `<button>` builder, so the caller chains handlers
 * and children: `Button(h, { variant: "primary" }).on("click", msg).children("Save")`.
 */
export const Button = <M>(h: Html.H<M>, options: ButtonOptions = {}) =>
  h.button.class("ui-button").attrs({
    type: "button",
    "data-variant": options.variant ?? "secondary",
    "data-size": options.size ?? "md"
  })

/** The same look for a link, such as a route or a download. */
export const LinkButton = <M>(h: Html.H<M>, href: string, options: ButtonOptions = {}) =>
  h.a.class("ui-button").attrs({
    href,
    "data-variant": options.variant ?? "secondary",
    "data-size": options.size ?? "md"
  })

export interface IconButtonOptions {
  readonly label: string
  readonly size?: ButtonSize
  readonly active?: boolean
  readonly tipSide?: "top" | "bottom" | "left" | "right"
}

/** A square icon button with a tooltip and a hit area 8px larger than it looks. */
export const IconButton = <M>(h: Html.H<M>, options: IconButtonOptions) =>
  withTip(
    h.button.class("ui-icon-button").attrs({
      type: "button",
      "aria-label": options.label,
      "data-size": options.size ?? "md",
      "data-active": options.active === true ? "" : undefined
    }),
    options.label,
    options.tipSide
  )
