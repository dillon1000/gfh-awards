import type { Html } from "effect/ui/html"
import "./skeleton.css"

/** A placeholder block with a light sweeping across it. Pulses instead when motion is reduced. */
export const Skeleton = <M>(
  h: Html.H<M>,
  options: { readonly width: number | string; readonly height?: number; readonly radius?: number }
) =>
  h.span.class("ui-skeleton").attr("aria-hidden", "true").style({
    width: typeof options.width === "number" ? `${options.width}px` : options.width,
    height: `${options.height ?? 10}px`,
    borderRadius: `${options.radius ?? 999}px`
  })

/** A side panel row's shape: an icon, then a label of the given width. */
export const SkeletonRow = <M>(h: Html.H<M>, width: number | string) =>
  h.span.class("ui-skeleton-row").attr("aria-hidden", "true").children(
    Skeleton(h, { width: 18, height: 18, radius: 5 }),
    Skeleton(h, { width })
  )

/** Label widths that vary like real names do, so a stack of rows doesn't read as a grid. */
export const ROW_WIDTHS = ["62%", "48%", "74%", "40%", "56%"] as const

/** Twelve fading spokes share a 1.2s cycle. */
export const Spinner = <M>(h: Html.H<M>, options: { readonly size?: number; readonly label?: string } = {}) => {
  const size = `${options.size ?? 14}px`
  return h.span.class("ui-spinner").attrs({ role: "status", "aria-label": options.label ?? "Loading" })
    .style({ width: size, height: size })
    .children(
      h.span.class("ui-spinner-center").attr("aria-hidden", "true").children(
        Array.from({ length: 12 }, (_, index) =>
          h.span.class("ui-spinner-spoke").style({
            transform: `rotate(${index * 30}deg) translate(146%)`,
            animationDelay: `${(index - 12) / 10}s`
          }))
      )
    )
}
