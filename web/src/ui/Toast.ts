import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { ToasterRelay, ToastProvider } from "effect/ui/kit"
import { Icon } from "./Icon.ts"
import { Spinner } from "./Skeleton.ts"
import "./toast.css"

export type ToastType = "loading" | "success" | "error" | "warning" | "info"

const Glyph = <M>(h: Html.H<M>, type: string | undefined) => {
  switch (type) {
    case "loading":
      return h.span.class("ui-toast-glyph").children(Spinner(h, { size: 16, label: "Working" }))
    case "success":
      return h.span.class("ui-toast-glyph").children(Icon(h, "check-circle", { size: 20, weight: "fill" }))
    case "error":
      return h.span.class("ui-toast-glyph").children(Icon(h, "warning-circle", { size: 20, weight: "fill" }))
    case "warning":
      return h.span.class("ui-toast-glyph").children(Icon(h, "warning", { size: 20, weight: "fill" }))
    case "info":
      return h.span.class("ui-toast-glyph").children(Icon(h, "info", { size: 20, weight: "fill" }))
    default:
      return null
  }
}

/**
 * Brief confirmations and failures in a pile at the top that fans out when you point at it. Wraps
 * the app: any `update` below posts with `$.send(ToastProvider, { _tag: "RequestedAdd", toast })`.
 */
export const Toaster = <M, C extends View.Children<M>>(h: Html.H<M>, children: C) =>
  ToastProvider(h, {
    props: { limit: 3, swipeDirections: ["right", "up"], timeout: 3600 },
    view: (toastProvider) =>
      h.div.style({ display: "contents" }).children(
        children,
        ToasterRelay(h, {}),
        toastProvider.viewport(h.div.class("ui-toasts").attr("aria-label", "Notifications")).children(
          toastProvider.toasts.map((toast) =>
            toastProvider.root({ element: h.div.class("ui-toast"), toast }).children(
              toastProvider.content({ element: h.div.class("ui-toast-content"), toast }).children(
                Glyph(h, toast.type),
                h.span.class("ui-toast-text").children(
                  toastProvider.title({ element: h.span.class("ui-toast-title"), toast }).children(toast.title ?? ""),
                  toast.description !== undefined &&
                    toastProvider.description({ element: h.span.class("ui-toast-description"), toast })
                      .children(toast.description)
                ),
                toastProvider.close({
                  element: h.button.class("ui-toast-close").attrs({ type: "button", "aria-label": "Dismiss" }),
                  toast
                }).children(Icon(h, "x", { size: 12, weight: "bold" }))
              )
            )
          )
        )
      )
  })

/** A toast to post with `$.send(ToastProvider, toast(...))`. Reusing an id replaces that toast. */
export const toast = (
  type: ToastType,
  title: string,
  options: { readonly id?: string; readonly description?: string } = {}
) => ({
  _tag: "RequestedAdd" as const,
  toast: {
    id: options.id ?? `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    type,
    ...(options.description === undefined ? {} : { description: options.description }),
    ...(type === "error" ? { priority: "high" as const, timeout: 5200 } : {}),
    ...(type === "success" ? { timeout: 2400 } : {})
  }
})

export { ToastProvider }
