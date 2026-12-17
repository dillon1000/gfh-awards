import type { Html } from "effect/ui/html"
import { Tabs as KitTabs } from "effect/ui/kit"
import "./tabs.css"

export interface Tab {
  readonly value: string
  readonly label: string
  readonly count?: number
}

/**
 * Underlined page tabs. The underline slides between them on the kit's measured position.
 * The page draws what each tab shows; this draws the tab list.
 */
export const Tabs = <M>(h: Html.H<M>, options: {
  readonly key: string
  readonly label: string
  readonly value: string
  readonly tabs: ReadonlyArray<Tab>
  readonly onChange: (value: string) => M
}) =>
  KitTabs(h, {
    key: options.key,
    props: { value: options.value, tabs: options.tabs.map((tab) => ({ value: tab.value })) },
    onEmit: { Selected: ({ value }) => (typeof value === "string" ? options.onChange(value) : undefined) },
    view: (tabs) =>
      tabs.root(h.div).children(
        tabs.list(h.div.class("ui-tabs").attr("aria-label", options.label)).children(
          options.tabs.map((tab) =>
            tabs.tab({ element: h.button.key(tab.value).class("ui-tab"), value: tab.value }).children(
              tab.label,
              tab.count !== undefined && h.span.class("ui-tab-count").children(String(tab.count))
            )
          ),
          tabs.indicator(h.span.class("ui-tab-line"))
        )
      )
  })
