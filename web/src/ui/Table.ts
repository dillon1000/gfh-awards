import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import "./table.css"

export interface Column {
  readonly label: string
  readonly width?: number | string
  readonly end?: boolean
}

/**
 * A quiet table: faint header, hairline rows, and a rounded hover that sits inside the box.
 * Every row is one line; a table too wide for its place scrolls sideways.
 */
export const Table = <M, C extends View.Children<M>>(h: Html.H<M>, options: {
  readonly head: ReadonlyArray<Column>
  readonly minWidth?: number
  readonly rows: C
}) =>
  h.div.class("ui-table-scroll").children(
    h.table.class("ui-table").style({ minWidth: `${options.minWidth ?? 680}px` }).children(
      h.thead(
        h.tr(
          options.head.map((column, i) =>
            h.th.key(String(i)).class("ui-th").attr("data-end", column.end === true ? "" : undefined).style({
              width: column.width === undefined ? undefined : typeof column.width === "number" ? `${column.width}px` : column.width
            }).children(column.label)
          )
        )
      ),
      h.tbody(options.rows)
    )
  )

export const Tr = <M>(h: Html.H<M>, key: string, onClick?: M) => {
  const row = h.tr.key(key).class("ui-tr")
  return onClick === undefined ? row : row.attr("data-clickable", "").on("click", onClick)
}

export const Td = <M>(h: Html.H<M>, options: {
  readonly end?: boolean
  readonly dim?: boolean
  readonly control?: boolean
  readonly wrap?: boolean
} = {}) =>
  h.td.class("ui-td").attrs({
    "data-end": options.end === true ? "" : undefined,
    "data-dim": options.dim === true ? "" : undefined,
    "data-control": options.control === true ? "" : undefined,
    "data-wrap": options.wrap === true ? "" : undefined
  })
