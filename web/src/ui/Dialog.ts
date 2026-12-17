import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Dialog as KitDialog } from "effect/ui/kit"
import "./button.css"
import "./dialog.css"
import { Icon } from "./Icon.ts"

interface DialogOptions<M, C, F> {
  readonly key: string
  readonly open: boolean
  /** Sent when the dialog asks to close: Escape, a press outside, or Close. */
  readonly onClose: M
  readonly title: string
  readonly description?: string | undefined
  readonly width?: number
  readonly children?: C
  readonly footer?: F
}

const frame = <M, C extends View.Children<M>, F extends View.Children<M>>(
  h: Html.H<M>,
  options: DialogOptions<M, C, F>,
  variant: "dialog" | "sheet"
) =>
  KitDialog(h, {
    key: options.key,
    props: { open: options.open },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => options.onClose,
      Settled: () => undefined
    },
    view: (dialog) =>
      h.div.style({ display: "contents" }).children(
        dialog.portal(h.div)?.children(
          dialog.backdrop(h.div.class("ui-dialog-backdrop")),
          dialog.viewport(h.div.class(variant === "dialog" ? "ui-dialog-viewport" : "ui-sheet-viewport")).children(
            dialog.popup(h.div.class(variant === "dialog" ? "ui-dialog" : "ui-sheet")).style(
              variant === "dialog"
                ? { "--dialog-width": `${options.width ?? 480}px` }
                : { "--sheet-width": `${options.width ?? 512}px` }
            ).children(
              h.header.class("ui-dialog-head").children(
                h.div.class("ui-dialog-head-text").children(
                  dialog.title(h.h2.class("ui-dialog-title")).children(options.title),
                  options.description !== undefined &&
                    dialog.description(h.p.class("ui-dialog-description")).children(options.description)
                ),
                dialog.close(h.button.class("ui-icon-button").attrs({ type: "button", "aria-label": "Close" }))
                  .children(Icon(h, "x", { size: 16 }))
              ),
              options.children !== undefined && h.div.class("ui-dialog-body").children(options.children),
              options.footer !== undefined && h.footer.class("ui-dialog-footer").children(options.footer)
            )
          )
        )
      )
  })

/**
 * A centred modal with a scrolling middle. The caller owns `open` and closes it on `onClose`.
 * Drawn on the kit's headless Dialog, which traps focus and returns it on close.
 */
export const Dialog = <M, C extends View.Children<M> = [], F extends View.Children<M> = []>(
  h: Html.H<M>,
  options: DialogOptions<M, C, F>
) => frame(h, options, "dialog")

/** A panel for longer work, slid in at the right edge of the window, or up from the bottom on a phone. */
export const Sheet = <M, C extends View.Children<M> = [], F extends View.Children<M> = []>(
  h: Html.H<M>,
  options: DialogOptions<M, C, F>
) => frame(h, options, "sheet")

/** Navigation on small screens, slid in from the left edge with focus trapped inside. */
export const NavDrawer = <M, C extends View.Children<M>>(h: Html.H<M>, options: {
  readonly key: string
  readonly open: boolean
  readonly onClose: M
  readonly label?: string
  readonly children: C
}) =>
  KitDialog(h, {
    key: options.key,
    props: { open: options.open },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => options.onClose,
      Settled: () => undefined
    },
    view: (dialog) =>
      h.div.style({ display: "contents" }).children(
        dialog.portal(h.div)?.children(
          dialog.backdrop(h.div.class("ui-drawer-backdrop")),
          dialog.popup(h.div.class("ui-drawer").attr("aria-label", options.label ?? "Menu")).children(options.children)
        )
      )
  })
