import { Effect, Queue, Schema, Stream } from "effect"
import { Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Dialog as KitDialog } from "effect/ui/kit"
import { Icon } from "../../ui/Icon.ts"
import "./rcv.css"

const VIDEO = { av1: "/images/ranked-choice.mp4", h264: "/images/ranked-choice-1080.mp4", poster: "/images/ranked-choice-poster.webp" }
const LENGTH = 16
const RATES = [1, 1.5, 2, 0.5] as const
const shortcuts = new Set(["k", "K", "f", "F", "j", "J", "l", "L"])

type Report =
  | { readonly _tag: "Progress"; readonly time: number; readonly duration: number; readonly buffered: number }
  | { readonly _tag: "Ended" }
  | { readonly _tag: "Stopped" }
  | { readonly _tag: "Fullscreen"; readonly on: boolean }

type FullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void }

/** Drives the lightbox's video from the model and reports what it's doing. */
const Player = Mount.makeStream(
  "RcvPlayer",
  {
    args: {
      playing: Schema.Boolean,
      seekTo: Schema.Number,
      seekId: Schema.Number,
      fullscreen: Schema.Boolean,
      rate: Schema.Number
    }
  },
  (node: HTMLElement, args, changes) =>
    Stream.callback<Report>(Effect.fnUntraced(function*(queue) {
      const video = node.querySelector("video") as FullscreenVideo | null
      if (video === null) return
      video.muted = true
      let lastSeek = args.seekId
      const offer = (report: Report) => Queue.offerUnsafe(queue, report)
      const progress = () => {
        const duration = Number.isFinite(video.duration) ? video.duration : 0
        const ranges = video.buffered
        offer({
          _tag: "Progress",
          time: video.currentTime,
          duration,
          buffered: ranges.length > 0 ? ranges.end(ranges.length - 1) : 0
        })
      }
      const ended = () => offer({ _tag: "Ended" })
      const fullscreen = () => offer({ _tag: "Fullscreen", on: document.fullscreenElement === node })
      const media = ["timeupdate", "durationchange", "loadedmetadata", "progress", "seeked"] as const
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          media.forEach((type) => video.addEventListener(type, progress))
          video.addEventListener("ended", ended)
          document.addEventListener("fullscreenchange", fullscreen)
        }),
        () =>
          Effect.sync(() => {
            media.forEach((type) => video.removeEventListener(type, progress))
            video.removeEventListener("ended", ended)
            document.removeEventListener("fullscreenchange", fullscreen)
            if (document.fullscreenElement === node) void document.exitFullscreen().catch(() => undefined)
          })
      )
      yield* Stream.runForEach(changes, (next) =>
        Effect.sync(() => {
          if (next.seekId !== lastSeek) {
            lastSeek = next.seekId
            video.currentTime = next.seekTo
          }
          video.playbackRate = next.rate
          if (next.playing && video.paused) video.play().catch(() => offer({ _tag: "Stopped" }))
          if (!next.playing && !video.paused) video.pause()
          const on = document.fullscreenElement === node
          if (next.fullscreen && !on) {
            if (typeof node.requestFullscreen === "function") {
              node.requestFullscreen().catch(() => offer({ _tag: "Fullscreen", on: false }))
            } else if (typeof video.webkitEnterFullscreen === "function") {
              video.webkitEnterFullscreen()
              offer({ _tag: "Fullscreen", on: false })
            } else offer({ _tag: "Fullscreen", on: false })
          }
          if (!next.fullscreen && on) void document.exitFullscreen().catch(() => undefined)
        })
      ).pipe(Effect.forkScoped)
    }))
)

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

const RcvMessage = UiSchema.TaggedEnum({
  ClickedThumbnail: {},
  RequestedClose: {},
  ToggledPlay: {},
  Scrubbed: { value: Schema.String },
  ToggledFullscreen: {},
  CycledRate: {},
  PressedKey: { key: Schema.String },
  Progressed: { time: Schema.Number, duration: Schema.Number, buffered: Schema.Number },
  Ended: {},
  Stopped: {},
  ChangedFullscreen: { on: Schema.Boolean }
})

/** The ranked choice explainer: how a count works, and the video in a lightbox with its own controls. */
export const RankedChoiceExplainer = Html.component({
  name: "RankedChoiceExplainer",
  props: Schema.Struct({}),
  model: Schema.Struct({
    open: Schema.Boolean,
    playing: Schema.Boolean,
    ended: Schema.Boolean,
    time: Schema.Number,
    duration: Schema.Number,
    buffered: Schema.Number,
    seekTo: Schema.Number,
    seekId: Schema.Number,
    fullscreen: Schema.Boolean,
    rate: Schema.Number
  }),
  message: RcvMessage,
  restore: false
}).make({
  init: () => ({
    open: false,
    playing: false,
    ended: false,
    time: 0,
    duration: LENGTH,
    buffered: 0,
    seekTo: 0,
    seekId: 0,
    fullscreen: false,
    rate: 1
  }),
  update: ($, message) => {
    const m = $.model
    const toggle = () =>
      m.ended
        ? $.evolve({ playing: true, ended: false, time: 0, seekTo: 0, seekId: m.seekId + 1 })
        : $.evolve({ playing: !m.playing })
    return RcvMessage.match(message, {
      ClickedThumbnail: () =>
        $.evolve({ open: true, playing: true, ended: false, time: 0, buffered: 0, seekTo: 0, seekId: m.seekId + 1, fullscreen: false }),
      RequestedClose: () => $.evolve({ open: false, playing: false, fullscreen: false }),
      ToggledPlay: toggle,
      Scrubbed: ({ value }) => {
        const to = Math.min(Math.max(Number(value) || 0, 0), m.duration)
        return $.evolve({ time: to, seekTo: to, seekId: m.seekId + 1, ended: false })
      },
      ToggledFullscreen: () => $.evolve({ fullscreen: !m.fullscreen }),
      CycledRate: () => $.evolve({ rate: RATES[(RATES.indexOf(m.rate as (typeof RATES)[number]) + 1) % RATES.length] ?? 1 }),
      PressedKey: ({ key }) => {
        switch (key) {
          case "k":
          case "K":
            return toggle()
          case "f":
          case "F":
            return $.evolve({ fullscreen: !m.fullscreen })
          case "j":
          case "J":
          case "l":
          case "L": {
            const to = Math.min(Math.max(m.time + (key.toLowerCase() === "j" ? -2 : 2), 0), m.duration)
            return $.evolve({ time: to, seekTo: to, seekId: m.seekId + 1, ended: false })
          }
          default:
            return $
        }
      },
      Progressed: ({ time, duration, buffered }) => $.evolve({ time, duration: duration > 0 ? duration : m.duration, buffered }),
      Ended: () => $.evolve({ playing: false, ended: true, time: m.duration }),
      Stopped: () => $.evolve({ playing: false }),
      ChangedFullscreen: ({ on }) => $.evolve({ fullscreen: on })
    })
  },
  view: (h, model) => {
    const pct = (n: number) => `${model.duration > 0 ? Math.min(100, (n / model.duration) * 100) : 0}%`
    const playLabel = model.ended ? "Replay" : model.playing ? "Pause" : "Play"
    const playIcon = model.ended ? "arrow-counter-clockwise" : model.playing ? "pause" : "play"
    return h.div.class("app-rcv").children(
      h.button.class("app-rcv-thumb").attrs({ type: "button", "aria-label": "Play the ranked choice voting video" })
        .on("click", RcvMessage.ClickedThumbnail())
        .children(
          h.img.attrs({ src: VIDEO.poster, alt: "", width: "1280", height: "720", loading: "lazy", decoding: "async" }),
          h.span.class("app-rcv-thumb-play").children(Icon(h, "play", { size: 20, weight: "fill" })),
          h.span.class("app-rcv-thumb-time").children(clock(LENGTH))
        ),
      h.ol.class("app-rcv-steps").children(
        h.li("Rank the nominees in the order you like them. You don't have to rank everyone."),
        h.li("Everyone's first choice is counted. A nominee with more than half the votes wins."),
        h.li("If nobody has a majority, last place is knocked out. Their voters' ballots move to the next choice still in the race."),
        h.li("That repeats until someone has more than half.")
      ),
      h.p.class("app-rcv-note").children("Ranking more people never hurts your first choice. Your vote only moves on once your favourite is out."),
      KitDialog(h, {
        key: "rcv-lightbox",
        props: { open: model.open },
        onEmit: {
          RequestedOpen: () => undefined,
          RequestedClose: () => RcvMessage.RequestedClose(),
          Settled: () => undefined
        },
        view: (dialog) =>
          h.div.style({ display: "contents" }).children(
            dialog.portal(h.div)?.children(
              dialog.backdrop(h.div.class("app-lightbox-backdrop")),
              dialog.viewport(h.div.class("app-lightbox-viewport")).children(
                dialog.popup(h.div.class("app-lightbox"))
                  .on("keydown", ({ key }) => (shortcuts.has(key) ? RcvMessage.PressedKey({ key }) : undefined))
                  .children(
                  h.header.class("app-lightbox-head").children(
                    dialog.title(h.h2.class("app-lightbox-title")).children("How ranked choice voting works"),
                    dialog.close(h.button.class("app-lightbox-close").attrs({ type: "button", "aria-label": "Close video" }))
                      .children(Icon(h, "x", { size: 18, weight: "bold" }))
                  ),
                  model.open &&
                    h.div.key("player").class("app-player").attrs({
                      "data-playing": model.playing ? "" : undefined,
                      "data-ended": model.ended ? "" : undefined,
                      "data-fullscreen": model.fullscreen ? "" : undefined
                    })
                      .onMount(
                        Player({
                          playing: model.playing,
                          seekTo: model.seekTo,
                          seekId: model.seekId,
                          fullscreen: model.fullscreen,
                          rate: model.rate
                        }).pipe(Mount.map((r) =>
                          r._tag === "Progress" ? RcvMessage.Progressed({ time: r.time, duration: r.duration, buffered: r.buffered })
                          : r._tag === "Ended" ? RcvMessage.Ended()
                          : r._tag === "Stopped" ? RcvMessage.Stopped()
                          : RcvMessage.ChangedFullscreen({ on: r.on })
                        ))
                      )
                      .children(
                        h.video.class("app-player-video").attrs({ poster: VIDEO.poster, playsinline: "", muted: "", preload: "auto" })
                          .on("click", RcvMessage.ToggledPlay())
                          .children(
                            h.source.attrs({ src: VIDEO.av1, type: 'video/mp4; codecs="av01.0.12M.10"' }),
                            h.source.attrs({ src: VIDEO.h264, type: 'video/mp4; codecs="avc1.640032"' })
                          ),
                        h.button.class("app-player-big").attrs({ type: "button", "aria-label": playLabel, tabindex: "-1", "data-icon": playIcon })
                          .on("click", RcvMessage.ToggledPlay())
                          .children(Icon(h, playIcon, { size: 30, weight: "fill" })),
                        h.div.class("app-player-bar").children(
                          h.button.class("app-player-button").attrs({ type: "button", "aria-label": playLabel, "data-icon": playIcon })
                            .on("click", RcvMessage.ToggledPlay())
                            .children(Icon(h, playIcon, { size: 18, weight: "fill" })),
                          h.span.class("app-player-time").children(`${clock(model.time)} / ${clock(model.duration)}`),
                          h.div.class("app-player-track").style({ "--played": pct(model.time), "--loaded": pct(model.buffered) }).children(
                            h.input.class("app-player-seek").attrs({
                              type: "range",
                              min: "0",
                              max: String(model.duration),
                              step: "0.05",
                              "aria-label": "Seek",
                              "aria-valuetext": `${clock(model.time)} of ${clock(model.duration)}`
                            }).value(String(model.time)).on("input", ({ value }) => RcvMessage.Scrubbed({ value }))
                          ),
                          h.button.class("app-player-button", "app-player-rate").attrs({ type: "button", "aria-label": `Speed ${model.rate}x` })
                            .on("click", RcvMessage.CycledRate())
                            .children(`${model.rate}×`),
                          h.button.class("app-player-button").attrs({ type: "button", "aria-label": model.fullscreen ? "Exit full screen" : "Full screen" })
                            .on("click", RcvMessage.ToggledFullscreen())
                            .children(Icon(h, model.fullscreen ? "corners-in" : "corners-out", { size: 18, weight: "bold" }))
                        )
                      )
                )
              )
            )
          )
      })
    )
  }
})
