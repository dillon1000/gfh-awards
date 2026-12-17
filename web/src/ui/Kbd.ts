import type { Html } from "effect/ui/html"
import { Icon, type IconName } from "./Icon.ts"
import "./kbd.css"

const named: Record<string, { readonly icon: IconName; readonly name: string }> = {
  up: { icon: "arrow-up", name: "Up arrow" },
  down: { icon: "arrow-down", name: "Down arrow" },
  left: { icon: "arrow-left", name: "Left arrow" }
}

/** A key cap. Named keys render as icons; anything else renders as its text. */
export const Kbd = <M>(h: Html.H<M>, key: string) => {
  const icon = named[key]
  return icon === undefined
    ? h.kbd.class("ui-kbd").children(key)
    : h.kbd.class("ui-kbd").attr("aria-label", icon.name).children(Icon(h, icon.icon, { size: 11, weight: "bold" }))
}

export const Keys = <M>(h: Html.H<M>, keys: ReadonlyArray<string>) =>
  h.span.class("ui-keys").children(keys.map((key) => Kbd(h, key)))
