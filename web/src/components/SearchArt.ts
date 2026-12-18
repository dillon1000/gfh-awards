import { Schema } from "effect"
import { Html } from "effect/ui/html"
import loupe from "./search-art/loupe.svg?raw"
import rerankBlocked from "./search-art/rerank-blocked.svg?raw"
import rerankFailed from "./search-art/rerank-failed.svg?raw"
import rerank from "./search-art/rerank.svg?raw"
import searchBlocked from "./search-art/search-blocked.svg?raw"
import searchFailed from "./search-art/search-failed.svg?raw"
import bridge from "./search-art/search-rerank.svg?raw"
import sweep from "./search-art/sweep.svg?raw"
import thread from "./search-art/thread.svg?raw"

/**
 * What the search is doing: `search`, `page` and `retry` wait on Discord, `rerank` on the reranker,
 * `done` has results, and the rest are the ways it can stop.
 */
export const ArtPhase = Schema.Literals([
  "search", "page", "retry", "rerank", "done", "search-blocked", "search-failed", "rerank-blocked", "rerank-failed"
])
export type ArtPhase = typeof ArtPhase.Type

type Loop = "thread" | "loupe" | "sweep" | "rerank"
type Ending = "search-blocked" | "search-failed" | "rerank-blocked" | "rerank-failed"
type Clip = Loop | Ending | "bridge"

const SOURCES: Record<Clip, string> = {
  thread, loupe, sweep, rerank, bridge,
  "search-blocked": searchBlocked, "search-failed": searchFailed, "rerank-blocked": rerankBlocked, "rerank-failed": rerankFailed
}

const LOOPS: Partial<Record<ArtPhase, Loop>> = { search: "thread", page: "loupe", retry: "sweep", rerank: "rerank" }
const ENDINGS = new Set<string>(["search-blocked", "search-failed", "rerank-blocked", "rerank-failed"])

/* Where search-rerank.svg's 6.4 s timeline lines up with the loops: thread's start pose at 2.4 s, rerank's at
   3.23 s, rerank's half-way pose at 5.5 s, and thread's half-way pose at its end. */
const INTO_RERANK = [2400, 3230] as const
const OUT_OF_RERANK = [5500, 6400] as const

/** Loops that have played through once since the page loaded. Later searches may cut them short. */
const played = new Set<Loop>()

const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches
const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo)
const STYLE = "<style>:host{display:block}svg{display:block;width:100%;height:100%;transition:opacity .16s ease}:host([data-fading]) svg{opacity:0}</style>"
const nap = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * The message search illustration. It moves between the designer's clips only where their poses meet: a
 * loop finishes before it hands over, and the reranking bridge or an ending picks up from there. Each loop
 * plays through once per page load before it may stop early, and every lap runs at a slightly different
 * speed so it doesn't look scripted. Fires `settled` with the `run` once the clip for a finished phase is
 * done, so the sheet knows it can show what came back.
 */
class SearchArtElement extends HTMLElement {
  #phase: ArtPhase = "search"
  #run = 0
  #clip: Clip | null = null
  #tracks: Array<Animation> = []
  #length = 0
  #last = 0
  #busy = false
  #frame = 0
  #settled = -1
  #hurry = false
  #reranked = false
  #root = this.attachShadow({ mode: "open" })

  get phase() { return this.#phase }
  set phase(value: ArtPhase) {
    this.#phase = value
    if (value === "rerank") this.#reranked = true
    this.#start()
  }

  get run() { return this.#run }
  set run(value: number) {
    if (value !== this.#run) this.#reranked = this.#phase === "rerank"
    this.#run = value
    this.#start()
  }

  connectedCallback() {
    this.#start()
  }

  disconnectedCallback() {
    cancelAnimationFrame(this.#frame)
    this.#frame = 0
  }

  #start() {
    if (!this.isConnected) return
    if (this.#clip === null) {
      const loop = LOOPS[this.#phase]
      this.#show(loop ?? (ENDINGS.has(this.#phase) ? (this.#phase as Ending) : "thread"))
      if (ENDINGS.has(this.#phase)) void this.#end(this.#phase as Ending, false)
    }
    if (this.#frame === 0) this.#frame = requestAnimationFrame(this.#tick)
  }

  #show(clip: Clip, at = 0) {
    this.#root.innerHTML = STYLE + SOURCES[clip]
    this.#root.querySelector("svg")?.setAttribute("aria-hidden", "true")
    this.#clip = clip
    this.dataset["clip"] = clip
    this.#hurry = false
    this.#track(at)
  }

  /** Picks up the clip's animations, which only exist once the sheet around it is rendered. */
  #track(at: number) {
    this.#tracks = this.#root.getAnimations()
    this.#length = Math.max(0, ...this.#tracks.map((a) => Number(a.effect?.getTiming().duration) || 0))
    for (const a of this.#tracks) a.currentTime = at
    this.#last = at
    this.#pace(between(0.86, 1.16))
  }

  #pace(rate: number) {
    for (const a of this.#tracks) a.playbackRate = rate
  }

  get #time() {
    return Number(this.#tracks[0]?.currentTime ?? 0)
  }

  /** Plays the clip from `from` to `to` once, then leaves it on that frame. */
  async #through(clip: Clip, [from, to]: readonly [number, number]) {
    this.#show(clip, from)
    this.#pace(between(0.9, 1.12))
    if (this.#tracks.length === 0 && !reducedMotion()) {
      await new Promise((r) => requestAnimationFrame(r))
      this.#track(from)
    }
    if (this.#tracks.length === 0) return
    while (this.isConnected && this.#time < to) await new Promise((r) => requestAnimationFrame(r))
    for (const a of this.#tracks) a.pause()
  }

  /** Fades between clips whose poses don't meet. */
  async #crossTo(clip: Clip) {
    this.#busy = true
    this.setAttribute("data-fading", "")
    await nap(160)
    this.#show(clip)
    this.removeAttribute("data-fading")
    this.#busy = false
  }

  async #end(ending: Ending, fade: boolean) {
    this.#busy = true
    if (fade) await this.#crossTo(ending)
    else if (this.#clip !== ending) this.#show(ending)
    this.#busy = true
    this.#pace(between(0.92, 1.08))
    await Promise.all(this.#tracks.map((a) => a.finished.catch(() => undefined)))
    await nap(between(280, 620))
    this.#busy = false
    this.#settle()
  }

  /** Zooms from the search loop into the reranking pose, then reranks or, if that already failed, ends there. */
  async #intoRerank(still: boolean) {
    this.#busy = true
    await nap(still ? 0 : between(0, 140))
    await this.#through("bridge", INTO_RERANK)
    const phase = this.#phase
    if (phase === "rerank-blocked" || phase === "rerank-failed") return this.#end(phase, false)
    this.#show("rerank")
    this.#busy = false
  }

  #settle() {
    if (this.#settled === this.#run) return
    this.#settled = this.#run
    this.dispatchEvent(new CustomEvent("settled", { detail: { run: this.#run } }))
  }

  #tick = () => {
    this.#frame = this.isConnected ? requestAnimationFrame(this.#tick) : 0
    if (this.#busy || this.#clip === null) return
    const clip = this.#clip
    const owed = this.#phase === "done" && this.#reranked && !played.has("rerank")
    const phase = owed ? "rerank" : this.#phase

    if (ENDINGS.has(clip)) {
      if (phase === "done") return this.#settle()
      if (ENDINGS.has(phase) || phase === clip) return this.#settle()
      const loop = LOOPS[phase]
      if (loop !== undefined) void this.#crossTo(loop)
      return
    }
    if (clip === "bridge") return

    const loop = clip as Loop
    if (this.#tracks.length === 0 && !reducedMotion()) {
      this.#track(0)
      if (this.#tracks.length === 0) return
    }
    const still = this.#tracks.length === 0 || this.#length === 0
    const now = this.#time
    const half = this.#length / 2
    const lap = still || Math.floor(now / this.#length) > Math.floor(this.#last / this.#length)
    const halfway = still || Math.floor(now / half) > Math.floor(this.#last / half)
    const atHalf = !still && halfway && !lap && Math.floor(now / half) % 2 === 1
    this.#last = now

    if (lap && !still) played.add(loop)
    if (lap && owed && loop === "rerank") return this.#settle()
    if (LOOPS[phase] === loop || (!still && !played.has(loop))) {
      if (lap && !still) this.#pace(between(0.86, 1.16))
      return
    }
    if (!still && !this.#hurry) {
      this.#hurry = true
      this.#pace(between(1.45, 1.95))
    }

    if (phase === "done") {
      if ((loop === "thread" || loop === "rerank") ? halfway : lap) this.#settle()
      return
    }
    if (phase === "rerank") {
      if (!lap) return
      if (loop === "thread") {
        this.#busy = true
        void this.#intoRerank(still)
      } else void this.#crossTo("rerank")
      return
    }
    if (phase === "search" && loop === "rerank") {
      if (!atHalf && !still) return
      this.#busy = true
      void this.#through("bridge", OUT_OF_RERANK).then(() => {
        this.#show("thread", 2400)
        this.#busy = false
      })
      return
    }
    if (ENDINGS.has(phase)) {
      if (!lap) return
      const ending = phase as Ending
      if (ending.startsWith("rerank-") && loop === "thread") {
        void this.#intoRerank(still)
        return
      }
      const meets = (ending.startsWith("search-") && loop === "thread") || (ending.startsWith("rerank-") && loop === "rerank")
      void this.#end(ending, !meets)
      return
    }
    const next = LOOPS[phase]
    if (next !== undefined && lap) void this.#crossTo(next)
  }
}

if (typeof customElements !== "undefined" && customElements.get("search-art") === undefined) {
  customElements.define("search-art", SearchArtElement)
}

export const SearchArt = Html.customElement({
  tag: "search-art",
  properties: { phase: ArtPhase, run: Schema.Number },
  events: { settled: Schema.Struct({ run: Schema.Number }) }
})
