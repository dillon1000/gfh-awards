import { Effect, Schema } from "effect"
import { Command } from "effect/ui"

interface Event {
  readonly type: string
  readonly path: string
  readonly props: Record<string, unknown>
  readonly at: string
}

const queue: Array<Event> = []
let timer: ReturnType<typeof setTimeout> | undefined
const FLUSH_MS = 5000
const MAX_BATCH = 20

const csrf = { token: "" }

export const setAnalyticsCsrf = (token: string) => {
  csrf.token = token
}

const send = (beacon: boolean) => {
  if (timer !== undefined) clearTimeout(timer)
  timer = undefined
  if (queue.length === 0) return
  const events = queue.splice(0, queue.length)
  const body = JSON.stringify({ events })
  if (beacon && typeof navigator.sendBeacon === "function") {
    const ok = navigator.sendBeacon("/api/events", new Blob([body], { type: "application/json" }))
    if (ok) return
  }
  void fetch("/api/events", {
    method: "POST",
    credentials: "same-origin",
    keepalive: true,
    headers: { "content-type": "application/json", "x-csrf-token": csrf.token },
    body
  }).catch(() => undefined)
}

/** Queues an event. Batches go out every few seconds, and on pagehide with sendBeacon. */
export const track = (type: string, props: Record<string, unknown> = {}) => {
  queue.push({ type, path: location.pathname + location.search, props, at: new Date().toISOString() })
  if (queue.length >= MAX_BATCH) send(false)
  else if (timer === undefined) timer = setTimeout(() => send(false), FLUSH_MS)
}

/** Records clicks on anything with `data-track`, and flushes when the page goes away. */
export const installAnalytics = () => {
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-track]") : null
    if (target === null) return
    const props: Record<string, unknown> = { name: target.dataset["track"] }
    for (const [key, value] of Object.entries(target.dataset)) {
      if (key.startsWith("track") && key !== "track") props[key.slice(5).toLowerCase()] = value
    }
    track("click", props)
  }, { capture: true })
  addEventListener("pagehide", () => send(true))
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") send(true)
  })
}

/** Records a page view. Issued by the root on every route change. */
export const TrackPageView = Command.make(
  "TrackPageView",
  { args: { path: Schema.String } },
  ({ path }) => Effect.sync(() => track("page_view", { path }))
)
