import type { Html } from "effect/ui/html"
import { type IconName, paths } from "./iconPaths.ts"

export type { IconName }

export type IconWeight = "regular" | "bold" | "fill"

/** A Phosphor icon in the colour of the text around it. Decorative unless given a label. */
export const Icon = <M>(
  h: Html.H<M>,
  name: IconName,
  options: { readonly size?: number; readonly weight?: IconWeight; readonly label?: string } = {}
) => {
  const size = String(options.size ?? 16)
  const set: Partial<Record<IconWeight, ReadonlyArray<string>>> = paths[name]
  const ds = set[options.weight ?? "regular"] ?? set.regular ?? []
  return h.svg.class("ui-icon").attrs({
    viewBox: "0 0 256 256",
    width: size,
    height: size,
    fill: "currentColor",
    "aria-hidden": options.label === undefined ? "true" : undefined,
    role: options.label === undefined ? undefined : "img",
    "aria-label": options.label
  }).children(ds.map((d) => h.path.attr("d", d)))
}
