import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Icon, type IconName } from "./Icon.ts"
import "./page.css"

/** A page's column: centred, with the same gutters on every route. */
export const Page = <M>(h: Html.H<M>, options: { readonly wide?: boolean } = {}) =>
  h.div.class("ui-page").attr("data-wide", options.wide === true ? "" : undefined)

export const PageHeader = <M, A extends View.Children<M> = []>(h: Html.H<M>, options: {
  readonly title: string
  readonly description?: string | undefined
  readonly actions?: A
}) =>
  h.header.class("ui-page-header").children(
    h.div.class("ui-page-header-text").children(
      h.h1.class("ui-page-title").children(options.title),
      options.description !== undefined && h.p.class("ui-page-description").children(options.description)
    ),
    options.actions !== undefined && h.div.class("ui-page-actions").children(options.actions)
  )

export const SectionTitle = <M, A extends View.Children<M> = []>(h: Html.H<M>, title: string, aside?: A) =>
  h.div.class("ui-section-row").children(
    h.h2.class("ui-section").children(title),
    aside ?? null
  )

/** A grouped section: 12px around 8px-cornered rows and controls, so 20px corners. */
export const Box = <M, A extends View.Children<M> = []>(h: Html.H<M>, options: {
  readonly title?: string
  readonly description?: string | undefined
  readonly aside?: A
} = {}) =>
  h.section.class("ui-box").children(
    options.title !== undefined &&
      h.div.class("ui-box-head").children(
        SectionTitle(h, options.title, options.aside),
        options.description !== undefined && h.p.class("ui-box-sub").children(options.description)
      )
  )

/** One label-and-control line inside a box. */
export const Row = <M>(h: Html.H<M>, options: { readonly title: string; readonly detail?: string | undefined }) =>
  h.div.class("ui-row").children(
    h.div.class("ui-row-text").children(
      h.span.class("ui-row-title").children(options.title),
      options.detail !== undefined && h.span.class("ui-row-detail").children(options.detail)
    )
  )

export const Empty = <M, A extends View.Children<M> = []>(h: Html.H<M>, options: {
  readonly icon?: IconName
  readonly emoji?: string
  readonly title: string
  readonly description?: string | undefined
  readonly action?: A
}) =>
  h.div.class("ui-empty").children(
    options.emoji !== undefined
      ? h.span.class("ui-empty-icon").attr("aria-hidden", "true").children(options.emoji)
      : options.icon !== undefined && h.span.class("ui-empty-icon").children(Icon(h, options.icon, { size: 20 })),
    h.p.class("ui-empty-title").children(options.title),
    options.description !== undefined && h.p.class("ui-empty-text").children(options.description),
    options.action ?? null
  )

export const ErrorState = <M>(h: Html.H<M>, options: { readonly message: string; readonly onRetry?: M }) =>
  h.div.class("ui-error").attr("role", "alert").children(
    h.p(options.message),
    options.onRetry !== undefined &&
      h.button.class("ui-error-retry").attr("type", "button").on("click", options.onRetry).children("Try again")
  )

export interface Crumb {
  readonly label: string
  readonly href: string
}

/** Breadcrumbs: links up the trail, then the current page. */
export const Crumbs = <M>(h: Html.H<M>, trail: ReadonlyArray<Crumb>, current: string) =>
  h.nav.class("ui-crumbs").attr("aria-label", "Breadcrumb").children(
    trail.map((crumb) =>
      h.span.key(crumb.href).class("ui-crumb").children(
        h.a.class("ui-crumb-link").attr("href", crumb.href).children(crumb.label),
        h.span.class("ui-crumb-caret").children(Icon(h, "caret-right", { size: 11, weight: "bold" }))
      )
    ),
    h.span.class("ui-crumb-current").attr("aria-current", "page").children(current)
  )
