import { GetMe, GetWrapped, GetWrappedTitle } from "#api/queries"
import type { DiscordMessage, Member, Wrapped, WrappedEras, WrappedMe, WrappedServer } from "#domain/Api"
import { memberName } from "#domain/awards"
import { AppRoute } from "#routes"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PageFailure, PageSkeleton } from "../../components/common.ts"
import { MessageCard } from "../../components/DiscordMessage.ts"
import { Avatar, type AvatarSize } from "../../ui/Avatar.ts"
import { Button, IconButton } from "../../ui/Button.ts"
import { Icon } from "../../ui/Icon.ts"
import { Page, PageHeader } from "../../ui/Page.ts"
import { Segmented } from "../../ui/Segmented.ts"
import {
  Bars, Butterfly, Calendar, Clock, Constellation, Equalizer, type Face, Orbit, SERIES, Split, Stream, type Tone, TONES, Typing, VoiceMap, Web, Week
} from "./charts.ts"
import { type ShareData, WrappedShare } from "./ShareCard.ts"
import "./wrapped.css"

const WrappedRoute = AppRoute.subset(["Wrapped"])

const WrappedMessage = UiSchema.TaggedEnum({
  Moved: { by: Schema.Number },
  Jumped: { to: Schema.Number },
  PickedView: { view: Schema.String },
  Revealed: {}
})

const number = new Intl.NumberFormat("en-US")
const n = (v: number) => number.format(Math.round(v))
const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
const shortDay = (iso: string | null | undefined) => (iso ? day.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`)) : "")
const night = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" })
const hourName = (h: number) => (h === 0 ? "midnight" : h === 12 ? "noon" : h < 12 ? `${h}am` : `${h - 12}pm`)
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const WEEKDAYS = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"]
const ARCHETYPES: Record<string, string> = {
  trendsetter: "a trendsetter: you vote early and the room tends to follow",
  loyalist: "a loyalist: you show up for nearly every poll",
  swing: "a swing voter: nobody can predict which way you'll go",
  newcomer: "a newcomer to the polls",
  rtd: "a rare voter"
}

interface Slide {
  readonly key: string
  readonly tone: Tone
  readonly solid?: boolean
  readonly body: ReadonlyArray<unknown>
  readonly note?: string | undefined
}

const hoursOf = (grid: ReadonlyArray<ReadonlyArray<number>>) => Array.from({ length: 24 }, (_, h) => grid.reduce((a, row) => a + (row[h] ?? 0), 0))
const daysOf = (grid: ReadonlyArray<ReadonlyArray<number>>) => grid.map((row) => row.reduce((a, b) => a + b, 0))

const persona = (grid: ReadonlyArray<ReadonlyArray<number>>) => {
  const hours = hoursOf(grid)
  const total = hours.reduce((a, b) => a + b, 0) || 1
  const share = (list: ReadonlyArray<number>) => list.reduce((a, h) => a + (hours[h] ?? 0), 0) / total
  const buckets = [
    { name: "Night owl", line: "of your messages came between 10pm and 5am", share: share([22, 23, 0, 1, 2, 3, 4]) },
    { name: "Early bird", line: "of your messages came before noon", share: share([5, 6, 7, 8, 9, 10, 11]) },
    { name: "Afternoon regular", line: "of your messages came between noon and 5pm", share: share([12, 13, 14, 15, 16]) },
    { name: "Evening regular", line: "of your messages came between 5pm and 10pm", share: share([17, 18, 19, 20, 21]) }
  ]
  const weights = [1.6, 1.3, 1, 1]
  const pick = buckets.map((b, i) => ({ ...b, score: b.share * weights[i]! })).sort((a, b) => b.score - a.score)[0]!
  const peak = hours.indexOf(Math.max(...hours))
  return { ...pick, peak }
}

/** Stretches of months in a row spent mostly in one channel. */
const eraRuns = (eras: WrappedEras) => {
  const runs: Array<{ name: string; id: string; from: number; to: number }> = []
  for (const m of eras.months) {
    if (m.count === 0 || !m.home) continue
    const last = runs[runs.length - 1]
    if (last !== undefined && last.id === m.home.id) last.to = m.month
    else runs.push({ id: m.home.id, name: m.home.name, from: m.month, to: m.month })
  }
  return runs
}

const span = (from: string, to: string) => {
  const minutes = Math.max(1, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000))
  return minutes < 90 ? `${minutes} minutes` : `${Math.round(minutes / 60)} hours`
}

const dayIndex = (year: number, iso: string | null | undefined) =>
  iso ? Math.round((Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) - Date.UTC(year, 0, 1)) / 86_400_000) : undefined

export const WrappedPage = Html.component({
  name: "WrappedPage",
  props: Schema.Struct({ route: WrappedRoute }),
  model: Schema.Struct({ slide: Schema.Number, revealed: Schema.Boolean }),
  message: WrappedMessage,
  queries: {
    me: { query: GetMe, args: () => ({}) },
    wrapped: {
      query: GetWrapped,
      args: () => ({ year: null })
    },
    title: {
      query: GetWrappedTitle,
      args: ({ queries }) => (AsyncResult.isSuccess(queries.wrapped) && (queries.wrapped.value.me?.messages ?? 0) > 0 ? {} : undefined)
    }
  }
}).make({
  init: () => ({ slide: 0, revealed: false }),
  update: ($, message) =>
    WrappedMessage.match(message, {
      Moved: ({ by }) => $.evolve({ slide: Math.max(0, $.model.slide + by) }),
      Jumped: ({ to }) => $.evolve({ slide: Math.max(0, to) }),
      Revealed: () => $.evolve({ revealed: true }),
      PickedView: ({ view }) =>
        $.evolve({ slide: 0, revealed: false }).run(
          Router.patchSearch(AppRoute, $.props.route, { view: view === "server" ? "server" : undefined }).pipe(Command.asNoop)
        )
    }),
  head: ({ queries }) => [
    Head.title(AsyncResult.isSuccess(queries.wrapped) && queries.wrapped.value.year !== null ? `Wrapped ${queries.wrapped.value.year}` : "Wrapped")
  ],
  view: (h, model) => {
    const view = h.props.route.search.view === "server" ? "server" : "me"
    return AsyncResult.match(h.queries.wrapped, {
      onInitial: () => PageSkeleton(h, 3),
      onFailure: (failure) => PageFailure(h, failure),
      onSuccess: ({ value, waiting }) => {
        const me = AsyncResult.isSuccess(h.queries.me) ? h.queries.me.value.user : null
        const meName = me === null ? "You" : memberName(me)
        const written = AsyncResult.isSuccess(h.queries.title) ? h.queries.title.value.title : null
        const people = value.members
        const nameOf = (id: string) => (people[id] ? memberName(people[id]!) : "Someone who left")
        const person = (id: string, size: AvatarSize = 40) => {
          const m: Member | undefined = people[id]
          return Avatar(h, { id, name: nameOf(id), image: m?.avatar_url ?? null }, size)
        }
        const face = (id: string, size: AvatarSize = 28): Face => ({ id, name: nameOf(id), node: person(id, size) })
        const myFace = (size: AvatarSize) => (me ? Avatar(h, { id: me.id, name: meName, image: me.avatar_url }, size) : null)
        const covered = (kind: string, more = "") => {
          const s = value.sources[kind]
          return s?.from ? `gfh-bot only logged this from ${shortDay(s.from)} to ${shortDay(s.to)}, so it covers part of the year.${more}` : undefined
        }
        const message = (m: DiscordMessage | null | undefined, whole = false) =>
          m ? h.div.class("app-wr-message").attr("data-whole", whole ? "" : undefined).children(MessageCard(h, m, { compact: !whole })) : null

        const emo = (e: { readonly emoji: string; readonly url?: string | null | undefined } | undefined) =>
          e === undefined ? null
          : e.url ? h.img.class("app-wr-emo").attrs({ src: e.url, alt: e.emoji, title: e.emoji, loading: "lazy" })
          : h.span.class("app-wr-emo-text").children(e.emoji)

        /** A number that rolls into place like an odometer, with what it counts set smaller beside it. */
        const big = (value: string, unit?: string) => {
          const ems = [...value].reduce((a, ch) => a + (/\d/.test(ch) ? 0.66 : 0.34), 0) + (unit ? 0.2 + unit.length * 0.27 : 0)
          return h.p.class("app-wr-big").attr("aria-label", unit ? `${value} ${unit}` : value).style({ "--ems": String(Math.round(ems * 100) / 100) }).children(
            [...value].map((ch, i) =>
              /\d/.test(ch)
                ? h.span.key(String(i)).class("app-wr-digit").attr("aria-hidden", "true").children(
                  h.span.class("app-wr-strip").style({ "--d": ch, "--i": String(i) }).children(
                    "0123456789".split("").map((d) => h.span.key(d).children(d))
                  )
                )
                : h.span.key(String(i)).class("app-wr-digit").attr("aria-hidden", "true").children(ch)
            ),
            unit && h.span.class("app-wr-unit").attr("aria-hidden", "true").children(unit)
          )
        }
        const line = (...children: ReadonlyArray<unknown>) => h.p.class("app-wr-line").children(...(children as Array<never>))
        const head = (...children: ReadonlyArray<unknown>) => h.h2.class("app-wr-head").children(...(children as Array<never>))
        const hi = (text: string) => h.strong.class("app-wr-hi").children(text)
        const caption = (text: string) => h.div.class("app-wr-caption").children(text)
        const ranked = (list: ReadonlyArray<{ readonly id: string; readonly count: number }>, unit?: string) =>
          h.ol.class("app-wr-people").children(list.map((p, i) =>
            h.li.key(p.id).style({ "--tone": SERIES[i % SERIES.length]! }).children(
              h.span.class("app-wr-place").children(String(i + 1)),
              person(p.id, 28),
              h.span.class("app-wr-person").children(h.strong(nameOf(p.id))),
              h.span.class("app-wr-bar-value").children(unit ? `${n(p.count)} ${unit}` : n(p.count))
            )
          ))
        const emojiRow = (list: ReadonlyArray<{ readonly emoji: string; readonly count: number; readonly url?: string | null | undefined }>) => {
          const most = Math.max(1, ...list.map((e) => e.count))
          return h.div.class("app-wr-emoji").children(list.map((e) =>
            h.span.key(e.emoji).style({ "--s": String(Math.round(Math.sqrt(e.count / most) * 100) / 100) }).children(h.strong(emo(e)), h.span(n(e.count)))
          ))
        }

        const erasBody = (eras: WrappedEras, label: string) => {
          const order = new Map(eras.channels.map((c, i) => [c.id, i]))
          return [
            Stream(h, { names: eras.channels.map((c) => `#${c.name}`), months: eras.months.map((m) => m.mix), label }),
            h.div.class("app-wr-eras").children(eras.months.filter((m) => m.count > 0).map((m) =>
              h.div.key(String(m.month)).class("app-wr-era").style({ "--tone": m.home && order.has(m.home.id) ? SERIES[order.get(m.home.id)! % SERIES.length]! : "var(--text-dim)" }).children(
                h.strong(MONTHS[m.month - 1]!),
                h.span(m.words.length > 0 ? m.words.join(", ") : m.home ? `#${m.home.name}` : "")
              )
            ))
          ]
        }
        const channelBars = (channels: ReadonlyArray<{ readonly id: string; readonly name: string; readonly count: number }>) => [
          Split(h, channels.map((c, i) => ({ key: c.id, value: c.count, color: SERIES[i % SERIES.length]! }))),
          Bars(h, channels.map((c, i) => ({ key: c.id, label: `#${c.name}`, value: c.count, text: n(c.count), color: SERIES[i % SERIES.length] })))
        ]

        const meSlides = (d: WrappedMe): Array<Slide> => {
          const slides: Array<Slide> = []
          const year = d.year
          slides.push({
            key: "hello",
            tone: "lime",
            solid: true,
            body: [
              myFace(64),
              head(`${meName}, here's your ${year} on GFH`),
              line(d.messages > 0 ? "Everything you said in channels you can read, and what gfh-bot saw." : `We couldn't find any messages from you in ${year}.`)
            ]
          })
          if (d.messages > 0) {
            slides.push({
              key: "messages",
              tone: "sky",
              body: [
                head("You sent"),
                big(n(d.messages)),
                line(`messages, about ${n(d.words ?? 0)} words.`),
                d.rank && d.authors &&
                  line(d.rank === 1 ? "Nobody on the server said more." : `That's #${d.rank} of ${d.authors} people.`),
                d.share !== null && d.share !== undefined && h.div.class("app-wr-share").children(
                  h.div.class("app-wr-waffle").attr("aria-hidden", "true").children(
                    Array.from({ length: 100 }, (_, i) => h.i.key(String(i)).attr("data-on", i < Math.max(1, Math.round(d.share! * 100)) ? "" : undefined).style({ "--i": String(i) }))
                  ),
                  h.span(hi(`${Math.max(1, Math.round(d.share * 100))}%`), " of everything said on the server this year was you.")
                )
              ]
            })
            slides.push({
              key: "days",
              tone: "mint",
              body: [
                head("You showed up"),
                big(n(d.active_days ?? 0), "days"),
                d.daily && Calendar(h, { year, daily: d.daily, ring: dayIndex(year, d.busiest_day?.date), tone: TONES.mint, label: "Your messages on each day of the year" }),
                d.streak && line("Your longest run was ", hi(`${n(d.streak.days)} days in a row`), `, ${shortDay(d.streak.from)} to ${shortDay(d.streak.to)}.`),
                d.busiest_day && line(`Your biggest day, ringed above, was ${shortDay(d.busiest_day.date)}: ${n(d.busiest_day.count)} messages.`),
                d.first && caption(`Your first message of ${year}`),
                message(d.first)
              ]
            })
            if (d.heatmap) {
              const p = persona(d.heatmap)
              const days = daysOf(d.heatmap)
              slides.push({
                key: "when",
                tone: "violet",
                body: [
                  head(`You're ${/^[aeiou]/i.test(p.name) ? "an" : "a"} ${p.name.toLowerCase()}`),
                  line(hi(`${Math.round(p.share * 100)}%`), ` ${p.line}.`),
                  Clock(h, { hours: hoursOf(d.heatmap), centre: hourName(p.peak), label: "Your messages by hour of the day" }),
                  Week(h, days),
                  caption(`Your loudest hour was ${hourName(p.peak)}, and your loudest days were ${WEEKDAYS[days.indexOf(Math.max(...days))]}. Central time.`)
                ]
              })
            }
            if (d.channels && d.channels.length > 0) {
              const top = d.channels[0]!
              slides.push({
                key: "where",
                tone: "amber",
                body: [
                  head(`#${top.name} was home`),
                  line(hi(n(top.count)), ` of your messages went there, ${Math.round((top.count / d.messages) * 100)}% of everything you said.`),
                  ...channelBars(d.channels)
                ]
              })
            }
            if (d.eras && d.eras.channels.length > 0) {
              const runs = eraRuns(d.eras)
              slides.push({
                key: "eras",
                tone: "orange",
                body: [
                  head(runs.length <= 1 ? `#${runs[0]?.name ?? d.eras.channels[0]!.name} all year` : runs.length <= 4 ? `Your year had ${runs.length} eras` : "Your year kept moving"),
                  line(
                    runs.length > 1 && runs.length <= 4
                      ? `${runs.map((r) => `${MONTHS[r.from - 1]}${r.to === r.from ? "" : ` to ${MONTHS[r.to - 1]}`} in #${r.name}`).join(", then ")}.`
                      : "Where your messages went each month, and the words that set each one apart."
                  ),
                  ...erasBody(d.eras, "Your messages each month, by channel")
                ]
              })
            }
            if (d.people && d.people.length > 0) {
              const top = d.people[0]!
              slides.push({
                key: "people",
                tone: "pink",
                body: [
                  head(`You and ${nameOf(top.id)}`),
                  line("were in ", hi(`${n(top.conversations)} conversations`), " together. The closer the orbit, the more you talked."),
                  Orbit(h, { me: myFace(64), people: d.people.map((p) => face(p.id, 40)), label: "The people you talked with most" }),
                  h.ol.class("app-wr-people", "app-wr-people-tight").children(d.people.map((p, i) =>
                    h.li.key(p.id).style({ "--tone": SERIES[i % SERIES.length]! }).children(
                      h.span.class("app-wr-dot"),
                      h.span.class("app-wr-person").children(h.strong(nameOf(p.id))),
                      h.span.class("app-wr-bar-value").children(`${n(p.conversations)} conversations`)
                    )
                  ))
                ]
              })
            }
            const replies = d.replies
            if (replies && replies.people.length > 0) {
              const lean = replies.received > replies.sent * 1.25 ? "People answer you" : replies.sent > replies.received * 1.25 ? "You answer everyone" : "You give as good as you get"
              slides.push({
                key: "replies",
                tone: "sky",
                note: covered("replies"),
                body: [
                  head(lean),
                  line("You replied to people ", hi(`${n(replies.sent)} times`), " and got ", hi(`${n(replies.received)} replies`), " back.",
                    replies.seconds ? ` You usually answer within ${replies.seconds < 90 ? `${n(replies.seconds)} seconds` : `${n(replies.seconds / 60)} minutes`}.` : ""),
                  Butterfly(h, {
                    out: "You replied to them",
                    back: "They replied to you",
                    rows: replies.people.map((p) => ({ face: face(p.id, 28), out: p.to, back: p.from }))
                  }),
                  replies.top?.message && caption(`Your most answered message, with ${n(replies.top.count)} replies`),
                  message(replies.top?.message)
                ]
              })
            }
            const sparks = d.sparks
            if (sparks && sparks.opened > 0) {
              slides.push({
                key: "sparks",
                tone: "amber",
                body: [
                  head("You broke the silence"),
                  big(n(sparks.opened), "times"),
                  line(`A channel had been quiet for ${sparks.quiet_minutes} minutes, you said something, and a conversation followed.`,
                    sparks.rank === 1 ? " Nobody started more." : sparks.rank ? ` That's #${sparks.rank} of ${sparks.of} people.` : ""),
                  sparks.closed > 0 && line("And ", hi(`${n(sparks.closed)} times`), " yours was the last word before everyone went quiet."),
                  sparks.best?.message && caption(`Your biggest: ${n(sparks.best.messages)} messages from ${n(sparks.best.people)} people over ${span(sparks.best.from, sparks.best.to)}, starting with`),
                  message(sparks.best?.message)
                ]
              })
            }
            const twin = d.twin
            if (twin) {
              slides.push({
                key: "twin",
                tone: "violet",
                body: [
                  head(`Your voice twin is ${nameOf(twin.id)}`),
                  line(`Of ${n(twin.of)} people, they write most like you: what you talk about and how you say it are a `, hi(`${Math.round(twin.match * 100)}% match`), "."),
                  Constellation(h, {
                    me: myFace(40), around: twin.around, twin: twin.id, far: twin.far?.id,
                    face: (id, size) => face(id, size), label: "How alike everyone's writing is to yours"
                  }),
                  caption(`Closer to you means more alike.${twin.far ? ` Furthest away: ${nameOf(twin.far.id)}.` : ""}`)
                ]
              })
              if (twin.own) {
                slides.push({
                  key: "own",
                  tone: "lime",
                  body: [
                    head("The most you thing you said"),
                    line(`Out of ${n(d.messages)} messages, this is the one furthest from how everyone else talks and closest to how you do.`),
                    message(twin.own, true)
                  ]
                })
              }
            }
            const vocab = d.vocabulary
            if (vocab && (vocab.signature.length > 0 || vocab.emoji.length > 0)) {
              const most = Math.max(1, ...vocab.signature.map((w) => w.count))
              slides.push({
                key: "words",
                tone: "coral",
                body: [
                  head("Words that were yours"),
                  vocab.signature.length > 0 && line("You used these far more than anyone else did."),
                  h.div.class("app-wr-poster").children(vocab.signature.map((w, i) =>
                    h.span.key(w.word).style({ "--tone": SERIES[i % SERIES.length]!, "--s": String(Math.round((w.count / most) * 100) / 100) }).children(w.word, h.sup(`×${n(w.count)}`))
                  )),
                  vocab.emoji.length > 0 && line("Your emoji:"),
                  vocab.emoji.length > 0 && emojiRow(vocab.emoji),
                  vocab.swears > 0 && line("You swore ", hi(`${n(vocab.swears)} times`), ".")
                ]
              })
            }
            const labels = d.labels
            if (labels && labels.top) {
              const top = labels.top
              const sorted = Object.entries(labels.counts).sort((a, b) => b[1] - a[1]).slice(0, 6)
              slides.push({
                key: "labels",
                tone: "coral",
                body: [
                  head("The archive has notes"),
                  big(n(labels.counts[top] ?? 0)),
                  line(`of your messages were flagged ${top}.`, labels.rank ? (labels.rank.rank === 1 ? " More than anyone else on the server." : ` That's #${labels.rank.rank} of ${labels.rank.of} people.`) : ""),
                  Bars(h, sorted.map(([l, c]) => ({ key: l, label: l, value: c, text: n(c) }))),
                  labels.worst && (model.revealed
                    ? h.div.class("app-wr-stack").children(caption("Your most flagged message"), message(labels.worst))
                    : Button(h, { variant: "secondary" }).on("click", WrappedMessage.Revealed()).children(Icon(h, "eye", { size: 15 }), "Show my most flagged message"))
                ]
              })
            }
            const r = d.reactions
            if (r && (r.received > 0 || r.given > 0)) {
              const fan = r.fans[0]
              slides.push({
                key: "reactions",
                tone: "pink",
                note: covered("reactions"),
                body: [
                  head("People reacted"),
                  big(n(r.received)),
                  line("times to your messages", r.received_emoji[0] ? ", mostly with " : "", emo(r.received_emoji[0]), `. You gave out ${n(r.given)}`, r.given_emoji[0] ? ", mostly " : "", emo(r.given_emoji[0]), "."),
                  r.received_emoji.length > 1 && emojiRow(r.received_emoji),
                  fan && h.div.class("app-wr-duo").children(person(fan.id), h.span(h.strong(nameOf(fan.id)), ` was your biggest fan, with ${n(fan.count)} reactions.`)),
                  r.top && caption(`Your most reacted message, ${n(r.top.count)} reactions`),
                  r.top && message(r.top.message)
                ]
              })
            }
          }
          const bot = d.bot
          const star = bot?.starboard
          const voice = bot?.voice_minutes ?? 0
          if (star || voice > 0) {
            slides.push({
              key: "voice",
              tone: "mint",
              note: covered("voice"),
              body: [
                voice > 0 && head("You spent"),
                voice > 0 && big(n(voice / 60), "hours"),
                voice > 0 && line("in voice chat.", bot?.voice_buddy ? ` Most of it with ${nameOf(bot.voice_buddy.id)}: ${n(bot.voice_buddy.minutes / 60)} hours together.` : ""),
                voice > 0 && bot?.voice_buddy && h.div.class("app-wr-pair").children(myFace(64), h.span.class("app-wr-pair-link"), person(bot.voice_buddy.id, 64)),
                star && (voice > 0 ? line(hi(n(star.entries)), " of your messages made the starboard.") : head(`${n(star.entries)} of your messages made the starboard`)),
                star?.best && caption(`Your best, with ${n(star.best_count ?? 0)} stars`),
                star?.best && message(star.best)
              ]
            })
          }
          const listening = bot?.listening
          if (listening && listening.plays >= 10) {
            const song = listening.songs[0]
            slides.push({
              key: "sound",
              tone: "lime",
              note: covered("status", " It only counts music Discord showed in your status."),
              body: [
                h.h2.class("app-wr-head").children("Your soundtrack ", Equalizer(h)),
                big(n(listening.minutes / 60), "hours"),
                line(`${n(listening.plays)} plays across ${n(listening.artist_count)} artists, and ${listening.artists[0]?.name ?? "one"} more than anyone.`),
                Bars(h, listening.artists.map((a, i) => ({ key: a.name, label: a.name, value: a.plays, text: `${n(a.plays)} plays`, color: SERIES[i % SERIES.length] }))),
                song && line("On repeat: ", hi(song.name), ` by ${song.artist}, ${n(song.plays)} times.`)
              ]
            })
          }
          const activities = bot?.activities
          if (activities && activities.length > 0) {
            const top = activities[0]!
            slides.push({
              key: "screen",
              tone: "sky",
              note: covered("status", " Hours count while the app was open, busy or not."),
              body: [
                head("On your screen"),
                big(n(top.minutes / 60), "hours"),
                line("with ", hi(top.name), " open, going by your Discord status."),
                Bars(h, activities.map((a, i) => ({ key: a.name, label: a.name, value: a.minutes, text: `${n(a.minutes / 60)}h`, color: SERIES[i % SERIES.length] })))
              ]
            })
          }
          const typing = bot?.typing
          if (typing && typing.dropped > 0) {
            slides.push({
              key: "unsent",
              tone: "violet",
              note: covered("replies"),
              body: [
                h.h2.class("app-wr-head").children("The messages that never were ", Typing(h)),
                big(n(typing.dropped), "times"),
                line(`you started typing and then sent nothing. That's ${Math.round((typing.dropped / Math.max(1, typing.started)) * 100)}% of the ${n(typing.started)} times you started.`),
                ((bot?.edits ?? 0) > 0 || (bot?.deletes ?? 0) > 0) &&
                  line("You also went back and edited ", hi(`${n(bot?.edits ?? 0)} messages`), " and deleted ", hi(n(bot?.deletes ?? 0)), ".")
              ]
            })
          }
          const polls = bot?.polls
          const markets = bot?.markets
          const casino = bot?.casino
          if ((polls?.voted ?? 0) > 0 || markets || casino) {
            slides.push({
              key: "votes",
              tone: "amber",
              note: covered("polls"),
              body: [
                (polls?.voted ?? 0) > 0 && head(`You voted in ${n(polls?.voted ?? 0)} polls`),
                polls?.archetype && line(`gfh-bot calls you ${ARCHETYPES[polls.archetype] ?? polls.archetype}.`),
                polls?.twin && h.div.class("app-wr-duo").children(person(polls.twin.id), h.span("Your voting twin: ", h.strong(nameOf(polls.twin.id)), `, together ${Math.round(((polls.twin.affinity + 1) / 2) * 100)}% of the time.`)),
                polls?.rival && h.div.class("app-wr-duo").children(person(polls.rival.id), h.span("Your opposite: ", h.strong(nameOf(polls.rival.id)), ".")),
                markets && (markets.trades ?? 0) > 0 &&
                  line(`On the markets you made ${n(markets.trades ?? 0)} trades and ${(markets.profit ?? 0) >= 0 ? "made" : "lost"} `, hi(`${n(Math.abs(markets.profit ?? 0))} points`), "."),
                casino && casino.games > 0 &&
                  line(`At the casino: ${n(casino.games)} games${casino.favorite ? `, mostly ${casino.favorite}` : ""}, ${n(casino.wins)} wins, ${casino.net >= 0 ? "up" : "down"} `, hi(`${n(Math.abs(casino.net))} chips`), ".")
              ]
            })
          }
          if (d.messages > 0 && written) {
            slides.push({
              key: "title",
              tone: "pink",
              solid: true,
              note: "Written by a language model from your numbers and a few of your own messages.",
              body: [
                myFace(64),
                h.h2.class("app-wr-title").children(written.title),
                line(written.line),
                line(`That was your ${year}, ${meName}.`)
              ]
            })
          }
          if (d.messages > 0) {
            const p = d.heatmap ? persona(d.heatmap) : null
            const emoji = d.vocabulary?.emoji[0]
            const tiles: Array<{ label: string; value: string; node?: unknown; image?: string | null }> = [
              { label: "Messages", value: n(d.messages) },
              { label: "Days active", value: n(d.active_days ?? 0) },
              { label: "Home", value: d.channels?.[0] ? `#${d.channels[0].name}` : "–" },
              { label: "Your person", value: d.people?.[0] ? nameOf(d.people[0].id) : "–" },
              d.twin ? { label: "Voice twin", value: nameOf(d.twin.id) } : { label: "Rank", value: d.rank ? `#${d.rank}` : "–" },
              d.sparks ? { label: "Silences broken", value: n(d.sparks.opened) } : { label: "Type", value: p?.name ?? "–" },
              { label: "Top word", value: d.vocabulary?.signature[0]?.word ?? "–" },
              { label: "Top emoji", value: emoji?.emoji ?? "–", node: emoji ? emo(emoji) : "–", image: emoji?.url ?? null }
            ]
            const card: ShareData = {
              name: meName, avatar: me?.avatar_url ?? null, year, title: written?.title ?? null, line: written?.line ?? null, tone: TONES.lime,
              tiles: tiles.map((t, i) => ({ label: t.label, value: t.value, color: SERIES[i % SERIES.length]!, image: t.image ?? null }))
            }
            slides.push({
              key: "summary",
              tone: "lime",
              body: [
                h.div.class("app-wr-card").children(
                  h.div.class("app-wr-card-top").children(
                    h.div.class("app-wr-card-who").children(myFace(40), h.div.children(h.strong(meName), h.span(`GFH Wrapped ${year}`))),
                    written && h.p.class("app-wr-card-title").children(written.title)
                  ),
                  h.dl.class("app-wr-tiles").children(tiles.map((t, i) =>
                    h.div.key(t.label).class("app-wr-tile").style({ "--tone": SERIES[i % SERIES.length]! }).children(h.dt(t.label), h.dd((t.node ?? t.value) as never))
                  ))
                ),
                h.div.class("app-wr-actions").children(
                  WrappedShare(h).card(card).children(Button(h, { variant: "secondary" }).children(Icon(h, "download-simple", { size: 15 }), "Save as a picture")),
                  Button(h, { variant: "primary" }).on("click", WrappedMessage.PickedView({ view: "server" })).children("See the server's year", Icon(h, "arrow-right", { size: 15 }))
                )
              ]
            })
          }
          return slides
        }

        const serverSlides = (s: WrappedServer): Array<Slide> => {
          const peakMonth = s.months.indexOf(Math.max(...s.months))
          const p = persona(s.heatmap)
          const days = daysOf(s.heatmap)
          const slides: Array<Slide> = [
            {
              key: "s-hello",
              tone: "iris",
              solid: true,
              body: [head(`GFH in ${s.year}`), big(n(s.messages)), line(`messages from ${n(s.authors)} people, in the channels you can read.`)]
            }
          ]
          if (s.daily && s.busiest_day) {
            slides.push({
              key: "s-days",
              tone: "mint",
              body: [
                head(`${shortDay(s.busiest_day.date)} was the busiest day`),
                big(n(s.busiest_day.count)),
                line("messages in one day. Here's the whole year, a square a day."),
                Calendar(h, { year: s.year, daily: s.daily, ring: dayIndex(s.year, s.busiest_day.date), tone: TONES.mint, label: "Messages on each day of the year" }),
                caption(`${n(s.daily.filter((v) => v === 0).length)} days with nothing said at all.`)
              ]
            })
          }
          slides.push({
            key: "s-months",
            tone: "orange",
            body: [
              head(`${MONTHS[peakMonth]} was the loudest month`),
              line(`${n(s.months[peakMonth] ?? 0)} messages. Each band is a channel, and under it the words that set each month apart.`),
              ...(s.eras ? erasBody(s.eras, "Messages each month, by channel") : [])
            ]
          })
          slides.push({
            key: "s-when",
            tone: "violet",
            body: [
              head("When the server talks"),
              line("The loudest hour is ", hi(hourName(p.peak)), `, and the loudest days are ${WEEKDAYS[days.indexOf(Math.max(...days))]}.`),
              Clock(h, { hours: hoursOf(s.heatmap), centre: hourName(p.peak), label: "Messages by hour of the day" }),
              Week(h, days),
              caption("Central time.")
            ]
          })
          slides.push({
            key: "s-posters",
            tone: "sky",
            body: [
              head("The loudest people"),
              line(`${nameOf(s.posters[0]?.id ?? "")} said the most: ${Math.round(((s.posters[0]?.count ?? 0) / Math.max(1, s.messages)) * 100)}% of everything.`),
              Bars(h, s.posters.slice(0, 8).map((x, i) => ({
                key: x.id, label: h.span.class("app-wr-who").children(person(x.id, 24), h.span(nameOf(x.id))), value: x.count, text: n(x.count), color: SERIES[i % SERIES.length]
              })))
            ]
          })
          slides.push({
            key: "s-channels",
            tone: "amber",
            body: [head(`#${s.channels[0]?.name ?? "general"} ran the server`), ...channelBars(s.channels)]
          })
          if (s.nights && s.nights.length > 0) {
            slides.push({
              key: "s-nights",
              tone: "pink",
              body: [
                head("The biggest conversations"),
                line(`${n(s.conversations ?? 0)} conversations this year. These three never stopped for more than ${s.quiet_minutes ?? 20} minutes.`),
                h.div.class("app-wr-stack").children(s.nights.map((x, i) =>
                  h.div.key(String(i)).children(
                    caption(`${night.format(new Date(x.from))}: ${n(x.messages)} messages from ${n(x.people)} people over ${span(x.from, x.to)}, starting with`),
                    message(x.message)
                  )
                ))
              ]
            })
          }
          if (s.openers && s.openers.length > 0) {
            slides.push({
              key: "s-sparks",
              tone: "amber",
              body: [
                head(`${nameOf(s.openers[0]!.id)} breaks the silence`),
                line("Who spoke first after a quiet spell and got a conversation going:"),
                ranked(s.openers),
                s.closers && s.closers.length > 0 && line("And who had the last word before it went quiet again:"),
                s.closers && s.closers.length > 0 && ranked(s.closers)
              ]
            })
          }
          const voices = s.voices
          if (voices && voices.people.length > 2) {
            slides.push({
              key: "s-voices",
              tone: "violet",
              body: [
                head("A map of how everyone writes"),
                line("People sit close together when they talk about the same things in the same way. The closest two: ",
                  hi(`${nameOf(voices.pair.a)} and ${nameOf(voices.pair.b)}`), `, a ${Math.round(voices.pair.match * 100)}% match.`),
                VoiceMap(h, { people: voices.people, pair: voices.pair, face: (id, size) => face(id, size), label: "Everyone placed by how alike they write" })
              ]
            })
          }
          const web = s.replies
          if (web && web.links.length > 0) {
            const top = web.links[0]!
            const [from, to, there, back] = top.ab >= top.ba ? [top.a, top.b, top.ab, top.ba] : [top.b, top.a, top.ba, top.ab]
            slides.push({
              key: "s-web",
              tone: "sky",
              note: covered("replies"),
              body: [
                head("Who answers whom"),
                line(`${n(web.total)} replies. The thickest thread: ${nameOf(from)} replied to ${nameOf(to)} `, hi(`${n(there)} times`), ` and got ${n(back)} back.`),
                Web(h, { people: web.people.map((x) => face(x.id, 28)), links: web.links, label: "Replies between the people who reply the most" })
              ]
            })
          }
          if (s.reacted.length > 0) {
            slides.push({
              key: "s-reacted",
              tone: "pink",
              note: covered("reactions"),
              body: [
                head("The most reacted messages"),
                h.div.class("app-wr-stack").children(s.reacted.slice(0, 3).map((r) =>
                  h.div.key(r.message.id).children(caption(`${n(r.count)} reactions`), message(r.message))
                ))
              ]
            })
          }
          if (s.emoji.length > 0) {
            slides.push({
              key: "s-emoji",
              tone: "amber",
              note: covered("reactions"),
              body: [
                h.h2.class("app-wr-head").children(emo(s.emoji[0]), " said it best"),
                line("The server's favourite reactions."),
                emojiRow(s.emoji)
              ]
            })
          }
          const sound = s.soundtrack
          if (sound && sound.artists.length > 0) {
            const song = sound.songs[0]
            slides.push({
              key: "s-sound",
              tone: "lime",
              note: covered("status", " It only counts music Discord showed in someone's status."),
              body: [
                h.h2.class("app-wr-head").children("The server's soundtrack ", Equalizer(h)),
                line(hi(sound.artists[0]!.name), ` was on for ${n(sound.artists[0]!.listeners)} of the ${n(sound.listeners)} people who showed their music.`),
                Bars(h, sound.artists.map((a, i) => ({ key: a.name, label: a.name, value: a.listeners, text: `${n(a.listeners)} people`, color: SERIES[i % SERIES.length] }))),
                song && line("The song most people played: ", hi(song.name), ` by ${song.artist}.`)
              ]
            })
          }
          if (s.activities && s.activities.length > 0) {
            slides.push({
              key: "s-games",
              tone: "sky",
              note: covered("status"),
              body: [
                head(`${s.activities[0]!.name} brought people together`),
                line("What the most people had open, going by Discord statuses."),
                Bars(h, s.activities.map((a, i) => ({ key: a.name, label: a.name, value: a.players, text: `${n(a.players)} people, ${n(a.minutes / 60)}h`, color: SERIES[i % SERIES.length] })))
              ]
            })
          }
          const labels = Object.entries(s.labels).sort((a, b) => b[1] - a[1])
          if (labels.length > 0) {
            slides.push({
              key: "s-labels",
              tone: "coral",
              body: [
                head("The archive's notes"),
                line(hi(n(s.labels["cancellable"] ?? 0)), " messages were flagged cancellable this year."),
                Bars(h, labels.slice(0, 7).map(([l, c]) => ({ key: l, label: l, value: c, text: n(c) }))),
                s.most_cancellable.length > 0 && line("Most cancellable people:"),
                ranked(s.most_cancellable)
              ]
            })
          }
          return slides
        }

        const slides = view === "server"
          ? value.server ? serverSlides(value.server) : []
          : value.me ? meSlides(value.me) : []
        const at = Math.min(model.slide, Math.max(0, slides.length - 1))
        const slide = slides[at]

        return Page(h).children(
          PageHeader(h, {
            title: value.year === null ? "Wrapped" : `Wrapped ${value.year}`,
            description: "Your year on the server, from the message archive and gfh-bot.",
            actions: [
              Segmented(h, {
                key: "wrapped-view",
                label: "Whose year",
                value: view,
                options: [{ value: "me", label: "You" }, { value: "server", label: "The server" }],
                onChange: (v) => WrappedMessage.PickedView({ view: v })
              })
            ]
          }),
          slide === undefined
            ? h.p.class("app-wr-line").children("Nothing to show yet: the archive hasn't been loaded.")
            : h.section.class("app-wr").attrs({ "aria-busy": waiting ? "true" : "false", "aria-roledescription": "story", tabindex: "0" })
              .style({ "--wr": TONES[slide.tone] })
              .on("keydown", ({ key }) =>
                key === "ArrowRight" || key === " " ? WrappedMessage.Moved({ by: at < slides.length - 1 ? 1 : 0 })
                : key === "ArrowLeft" ? WrappedMessage.Moved({ by: -1 })
                : undefined, { preventDefault: true })
              .children(
                h.div.class("app-wr-progress").children(slides.map((s, i) =>
                  h.button.key(s.key).class("app-wr-tick").attrs({
                    type: "button",
                    "aria-label": `Slide ${i + 1} of ${slides.length}`,
                    "aria-current": i === at ? "step" : undefined,
                    "data-done": i < at ? "" : undefined
                  }).style({ "--tone": TONES[s.tone] }).on("click", WrappedMessage.Jumped({ to: i }))
                )),
                h.article.key(`${view}-${slide.key}`).class("app-wr-slide").attrs({ "data-solid": slide.solid ? "" : undefined, "data-slide": slide.key }).children(
                  h.div.class("app-wr-body").children(...(slide.body as Array<never>)),
                  slide.note && h.p.class("app-wr-note").children(Icon(h, "info", { size: 13 }), slide.note)
                ),
                h.div.class("app-wr-nav").children(
                  IconButton(h, { label: "Back" }).attr("disabled", at === 0 ? "" : undefined).on("click", WrappedMessage.Moved({ by: -1 }))
                    .children(Icon(h, "caret-left", { size: 18 })),
                  h.span.class("app-count").children(`${at + 1} of ${slides.length}`),
                  IconButton(h, { label: "Next" }).attr("disabled", at >= slides.length - 1 ? "" : undefined).on("click", WrappedMessage.Moved({ by: 1 }))
                    .children(Icon(h, "caret-right", { size: 18 }))
                )
              )
        )
      }
    })
  }
})

export type { Wrapped }
