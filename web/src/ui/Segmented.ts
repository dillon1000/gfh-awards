import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { RadioGroup } from "effect/ui/kit"
import "./segmented.css"

export interface SegmentedOption<M> {
  readonly value: string
  readonly label: View.Input<M>
  /** The accessible name, when the label is an icon. */
  readonly name?: string
  readonly disabled?: boolean
}

/** A radio group whose highlight sits behind the chosen option. Drawn on the kit's RadioGroup. */
export const Segmented = <M>(h: Html.H<M>, options: {
  readonly key: string
  readonly label: string
  readonly value: string | null
  readonly options: ReadonlyArray<SegmentedOption<M>>
  readonly onChange: (value: string) => M
  readonly full?: boolean
  readonly size?: "md" | "lg"
  readonly disabled?: boolean
}) =>
  RadioGroup(h, {
    key: options.key,
    props: {
      value: options.value,
      items: options.options.map((o) => ({ value: o.value, disabled: o.disabled === true })),
      disabled: options.disabled === true
    },
    onEmit: { Picked: ({ value }) => options.onChange(value) },
    view: (radioGroup) =>
      radioGroup.root(
        h.div.class("ui-segmented").attrs({
          "aria-label": options.label,
          "data-full": options.full === true ? "" : undefined,
          "data-size": options.size ?? "md"
        })
      ).children(
        options.options.map((o) =>
          radioGroup.radio({
            element: h.button.key(o.value).class("ui-segment").attr("aria-label", o.name),
            value: o.value
          }).children(
            radioGroup.indicator({ element: h.span.class("ui-segment-indicator"), value: o.value }),
            h.span.class("ui-segment-label").children(o.label)
          )
        )
      )
  })
