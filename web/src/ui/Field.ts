import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import "./field.css"
import { Icon, type IconName } from "./Icon.ts"

/**
 * A labelled control. Pass the control's `id` so the label points at it, or leave it out to wrap
 * the label round the whole field.
 */
export const Field = <M, C extends View.Children<M>>(h: Html.H<M>, options: {
  readonly label: string
  readonly id?: string
  readonly hint?: string | undefined
  readonly error?: string | null | undefined
  readonly aside?: string | undefined
  readonly children: C
}) => {
  const label = options.id === undefined
    ? h.span.class("ui-field-label").children(options.label)
    : h.label.class("ui-field-label").attr("for", options.id).children(options.label)
  return h.div.class("ui-field").children(
    h.span.class("ui-field-label-row").children(
      label,
      options.aside !== undefined && h.span.class("ui-field-aside").children(options.aside)
    ),
    options.children,
    options.error !== undefined && options.error !== null && options.error !== ""
      ? h.p.class("ui-field-error").attr("role", "alert").children(options.error)
      : options.hint !== undefined && h.p.class("ui-field-hint").children(options.hint)
  )
}

/** A text input. Returns the `<input>` builder for its value, handlers and attributes. */
export const Input = <M>(h: Html.H<M>, options: {
  readonly value: string
  readonly onInput: (value: string) => M
  readonly id?: string
  readonly placeholder?: string
  readonly type?: string
  readonly mono?: boolean
  readonly invalid?: boolean
}) =>
  h.input.class("ui-control", "ui-input").attrs({
    id: options.id,
    type: options.type ?? "text",
    placeholder: options.placeholder,
    "data-mono": options.mono === true ? "" : undefined,
    "aria-invalid": options.invalid === true ? "true" : undefined
  }).value(options.value).on("input", ({ value }) => options.onInput(value))

/** An input with an icon fixed at the start of the box, such as a search field's magnifier. */
export const SearchInput = <M>(h: Html.H<M>, options: {
  readonly value: string
  readonly onInput: (value: string) => M
  readonly placeholder?: string
  readonly label: string
  readonly icon?: IconName
}) =>
  h.span.class("ui-input-wrap").children(
    h.span.class("ui-input-lead").children(Icon(h, options.icon ?? "magnifying-glass", { size: 15 })),
    h.input.class("ui-control", "ui-input").attrs({
      type: "search",
      placeholder: options.placeholder,
      "aria-label": options.label
    }).value(options.value).on("input", ({ value }) => options.onInput(value))
  )

/** Text over several lines that grows with what's typed. */
export const Textarea = <M>(h: Html.H<M>, options: {
  readonly value: string
  readonly onInput: (value: string) => M
  readonly id?: string
  readonly placeholder?: string
  readonly rows?: number
  readonly mono?: boolean
}) =>
  h.textarea.class("ui-control", "ui-textarea").attrs({
    id: options.id,
    rows: String(options.rows ?? 3),
    placeholder: options.placeholder,
    "data-mono": options.mono === true ? "" : undefined
  }).value(options.value).on("input", ({ value }) => options.onInput(value))
