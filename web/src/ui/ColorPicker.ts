import { Effect, Queue, Schema, Stream } from "effect"
import { Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Popover } from "effect/ui/kit"
import { hexToHsv, hsvToHex, parseHex, readableOn } from "./color.ts"
import "./colorpicker.css"

const clamp = (n: number) => Math.min(1, Math.max(0, n))

/** Follows a pointer held on the element, wherever it goes, as fractions of the element's box. */
const TrackPointer = Mount.makeStream(
  "TrackPointer",
  {},
  (node: HTMLElement) =>
    Stream.callback<{ readonly x: number; readonly y: number }>(Effect.fnUntraced(function*(queue) {
      const report = (event: PointerEvent) => {
        const rect = node.getBoundingClientRect()
        Queue.offerUnsafe(queue, {
          x: clamp((event.clientX - rect.left) / rect.width),
          y: clamp((event.clientY - rect.top) / rect.height)
        })
      }
      const down = (event: PointerEvent) => {
        node.setPointerCapture(event.pointerId)
        node.focus()
        report(event)
      }
      const move = (event: PointerEvent) => {
        if (node.hasPointerCapture(event.pointerId)) report(event)
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          node.addEventListener("pointerdown", down)
          node.addEventListener("pointermove", move)
        }),
        () =>
          Effect.sync(() => {
            node.removeEventListener("pointerdown", down)
            node.removeEventListener("pointermove", move)
          })
      )
    }))
)

const ColorPickerMessage = UiSchema.TaggedEnum({
  RequestedOpenPanel: {},
  RequestedClosePanel: {},
  DraggedField: { x: Schema.Number, y: Schema.Number },
  DraggedHue: { x: Schema.Number },
  PressedFieldKey: { key: Schema.String, shift: Schema.Boolean },
  PressedHueKey: { key: Schema.String, shift: Schema.Boolean },
  UpdatedHex: { text: Schema.String },
  PickedSwatch: { value: Schema.String }
})

export const ColorPickerEvents = UiSchema.TaggedEnum({ Changed: { value: Schema.String } })

const Hsv = Schema.Struct({ h: Schema.Number, s: Schema.Number, v: Schema.Number })

const steps: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1]
}

/**
 * Any colour as a six-digit hex: a field of shades for the chosen hue, a hue strip, a box to type
 * a hex into, and optional preset swatches. Opens in a kit Popover from a rainbow dot.
 */
export const ColorPicker = Html.component({
  name: "ColorPicker",
  props: Schema.Struct({
    value: Schema.String,
    label: Schema.String,
    swatches: Schema.optional(Schema.Array(Schema.String))
  }),
  model: Schema.Struct({ open: Schema.Boolean, hsv: Hsv, typed: Schema.NullOr(Schema.String) }),
  message: ColorPickerMessage,
  events: ColorPickerEvents,
  restore: false
}).make({
  init: ($) => ({ open: false, hsv: hexToHsv(parseHex($.props.value) ?? "#7a6bff"), typed: null }),
  update: ($, message) => {
    const pick = (hsv: typeof Hsv.Type) =>
      $.evolve({ hsv, typed: null }).emit(ColorPickerEvents.Changed({ value: hsvToHex(hsv) }))
    const { hsv } = $.model
    return ColorPickerMessage.match(message, {
      RequestedOpenPanel: () => $.evolve({ open: true, hsv: hexToHsv(parseHex($.props.value) ?? hsvToHex(hsv)) }),
      RequestedClosePanel: () => $.evolve({ open: false, typed: null }),
      DraggedField: ({ x, y }) => pick({ ...hsv, s: x, v: 1 - y }),
      DraggedHue: ({ x }) => pick({ ...hsv, h: Math.min(359.9, x * 360) }),
      PressedFieldKey: ({ key, shift }) => {
        const step = steps[key]
        if (step === undefined) return $.model
        const n = shift ? 10 : 1
        return pick({ ...hsv, s: clamp(hsv.s + (step[0] * n) / 100), v: clamp(hsv.v + (step[1] * n) / 100) })
      },
      PressedHueKey: ({ key, shift }) => {
        const step = steps[key]
        if (step === undefined) return $.model
        const n = shift ? 10 : 1
        return pick({ ...hsv, h: Math.min(359.9, Math.max(0, hsv.h + (step[0] + step[1]) * n)) })
      },
      UpdatedHex: ({ text }) => {
        const hex = parseHex(text)
        return hex === null
          ? $.evolve({ typed: text })
          : $.evolve({ typed: text, hsv: hexToHsv(hex) }).emit(ColorPickerEvents.Changed({ value: hex }))
      },
      PickedSwatch: ({ value }) => pick(hexToHsv(value))
    })
  },
  view: (h, model) => {
    const { hsv } = model
    const shade = hsvToHex(hsv)
    return Popover(h, {
      props: { open: model.open, side: "bottom", align: "end", sideOffset: 8, collisionPadding: 16 },
      onEmit: {
        RequestedOpen: () => ColorPickerMessage.RequestedOpenPanel(),
        RequestedClose: () => ColorPickerMessage.RequestedClosePanel(),
        Settled: () => undefined
      },
      view: (popover) =>
        h.div.style({ display: "contents" }).children(
          popover.trigger({
            element: h.button.class("ui-color-trigger").attrs({
              type: "button",
              "aria-label": `${h.props.label}: ${h.props.value}`
            })
          }).children(
            h.span.class("ui-color-wheel").children(
              h.span.class("ui-color-core").style({ backgroundColor: h.props.value })
            )
          ),
          popover.portal(h.div)?.children(
            popover.positioner(h.div.class("ui-popup-positioner")).children(
              popover.popup(h.div.class("ui-color-panel").attr("aria-label", h.props.label)).children(
                h.div.class("ui-color-body").children(
                  h.div.class("ui-color-field").attrs({
                    role: "slider",
                    tabindex: "0",
                    "aria-label": "Saturation and brightness",
                    "aria-valuenow": String(Math.round(hsv.s * 100)),
                    "aria-valuetext": `Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`
                  }).style({ backgroundColor: `hsl(${hsv.h} 100% 50%)` })
                    .on("keydown", ({ key, shift }) => ColorPickerMessage.PressedFieldKey({ key, shift }))
                    .onMount(TrackPointer({}).pipe(Mount.map(({ x, y }) => ColorPickerMessage.DraggedField({ x, y }))))
                    .children(
                      h.span.class("ui-color-thumb").style({
                        left: `calc(10px + ${hsv.s} * (100% - 20px))`,
                        top: `calc(10px + ${1 - hsv.v} * (100% - 20px))`,
                        backgroundColor: shade
                      })
                    ),
                  h.div.class("ui-color-hue").attrs({
                    role: "slider",
                    tabindex: "0",
                    "aria-label": "Hue",
                    "aria-valuemin": "0",
                    "aria-valuemax": "360",
                    "aria-valuenow": String(Math.round(hsv.h))
                  }).on("keydown", ({ key, shift }) => ColorPickerMessage.PressedHueKey({ key, shift }))
                    .onMount(TrackPointer({}).pipe(Mount.map(({ x }) => ColorPickerMessage.DraggedHue({ x }))))
                    .children(
                      h.span.class("ui-color-thumb").style({
                        left: `${(hsv.h / 360) * 100}%`,
                        backgroundColor: `hsl(${hsv.h} 100% 50%)`
                      })
                    ),
                  h.div.class("ui-color-row").children(
                    h.span.class("ui-color-sample").attr("aria-hidden", "true")
                      .style({ backgroundColor: shade, color: readableOn(shade) }).children("Aa"),
                    h.input.class("ui-color-hex").attrs({
                      "aria-label": "Hex color",
                      spellcheck: "false",
                      autocomplete: "off",
                      maxlength: "7"
                    }).value(model.typed ?? h.props.value)
                      .on("input", ({ value }) => ColorPickerMessage.UpdatedHex({ text: value }))
                  ),
                  h.props.swatches !== undefined && h.props.swatches.length > 0 &&
                    h.div.class("ui-color-swatches").children(
                      h.props.swatches.map((swatch) =>
                        h.button.key(swatch).class("ui-color-swatch").attrs({
                          type: "button",
                          "aria-label": swatch,
                          "aria-pressed": swatch.toLowerCase() === h.props.value.toLowerCase() ? "true" : "false"
                        }).style({ backgroundColor: swatch })
                          .on("click", ColorPickerMessage.PickedSwatch({ value: swatch }))
                      )
                    )
                )
              )
            )
          )
        )
    })
  }
})
