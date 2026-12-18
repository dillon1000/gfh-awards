import { GetMe, GetWrapped } from "#api/queries"
import type { DiscordMessage, Member, Wrapped, WrappedMe, WrappedServer } from "#domain/Api"
import { memberName } from "#domain/awards"
import { AppRoute } from "#routes"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PageFailure, PageSkeleton } from "../../components/common.ts"
import { MessageCard } from "../../components/DiscordMessage.ts"
import { Avatar } from "../../ui/Avatar.ts"
import { Button, IconButton } from "../../ui/Button.ts"
import { Heatmap } from "../../ui/Heatmap.ts"
import { Icon } from "../../ui/Icon.ts"
import { Page, PageHeader } from "../../ui/Page.ts"
import { Segmented } from "../../ui/Segmented.ts"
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
const hourName = (h: number) => (h === 0 ? "midnight" : h === 12 ? "noon" : h < 12 ? `${h}am` : `${h - 12}pm`)
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const HOURS = Array.from({ length: 24 }, (_, i) => (i === 0 ? "12a" : i < 12 ? `${i}a` : i === 12 ? "12p" : `${i - 12}p`))
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const labelName = (l: string) => l
const ARCHETYPES: Record<string, string> = {
  trendsetter: "a trendsetter: you vote early and the room tends to follow",
  loyalist: "a loyalist: you show up for nearly every poll",
  swing: "a swing voter: nobody can predict which way you'll go",
  newcomer: "a newcomer to the polls",
  rtd: "a rare voter"
}

type Slide<M> = { readonly key: string; readonly body: ReadonlyArray<unknown>; readonly note?: string | undefined; readonly _m?: M }

const persona = (grid: ReadonlyArray<ReadonlyArray<number>>) => {
  const hours = Array.from({ length: 24 }, (_, h) => grid.reduce((a, row) => a + (row[h] ?? 0), 0))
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
        const people = value.members
        const nameOf = (id: string) => (people[id] ? memberName(people[id]!) : "Someone who left")
        const person = (id: string, size: 24 | 40 = 40) => {
          const m: Member | undefined = people[id]
          return Avatar(h, { id, name: nameOf(id), image: m?.avatar_url ?? null }, size)
        }
        const covered = (kind: string) => {
          const s = value.sources[kind]
          return s?.from ? `gfh-bot only logged this from ${shortDay(s.from)} to ${shortDay(s.to)}, so it covers part of the year.` : undefined
        }
        const message = (m: DiscordMessage | null | undefined) => m ? h.div.class("app-wr-message").children(MessageCard(h, m, { compact: true })) : null

        const emo = (e: { readonly emoji: string; readonly url?: string | null | undefined } | undefined) =>
          e === undefined ? null
          : e.url ? h.img.class("app-wr-emo").attrs({ src: e.url, alt: e.emoji, title: e.emoji, loading: "lazy" })
          : h.span.class("app-wr-emo-text").children(e.emoji)

        const big = (text: string) =>
          h.p.class("app-wr-big").attr("aria-label", text).children(
            [...text].map((ch, i) =>
              /\d/.test(ch)
                ? h.span.key(String(i)).class("app-wr-digit").attr("aria-hidden", "true").children(
                  h.span.class("app-wr-strip").style({ "--d": ch, "--i": String(i) }).children(
                    "0123456789".split("").map((d) => h.span.key(d).children(d))
                  )
                )
                : h.span.key(String(i)).attr("aria-hidden", "true").children(ch)
            )
          )
        const line = (...children: ReadonlyArray<unknown>) => h.p.class("app-wr-line").children(...(children as Array<never>))
        const head = (text: string) => h.h2.class("app-wr-head").children(text)

        const meSlides = (d: WrappedMe): Array<Slide<never>> => {
          const slides: Array<Slide<never>> = []
          const year = d.year
          slides.push({
            key: "hello",
            body: [
              me && Avatar(h, { id: me.id, name: meName, image: me.avatar_url }, 64),
              head(`${meName}, here's your ${year} on GFH`),
              line(d.messages > 0 ? "Everything you said in channels you can read, and what gfh-bot saw." : `We couldn't find any messages from you in ${year}.`)
            ]
          })
          if (d.messages > 0) {
            slides.push({
              key: "messages",
              body: [
                head("You sent"),
                big(n(d.messages)),
                line(`messages, about ${n(d.words ?? 0)} words.`),
                d.rank && d.authors &&
                  line(d.rank === 1 ? "Nobody on the server said more." : `That's #${d.rank} of ${d.authors} people, and ${Math.round((d.share ?? 0) * 100)}% of everything said.`)
              ]
            })
            slides.push({
              key: "days",
              body: [
                head("You showed up"),
                big(`${n(d.active_days ?? 0)} days`),
                d.streak && line(`Your longest run was ${n(d.streak.days)} days in a row, ${shortDay(d.streak.from)} to ${shortDay(d.streak.to)}.`),
                d.busiest_day && line(`Your biggest day was ${shortDay(d.busiest_day.date)}, with ${n(d.busiest_day.count)} messages.`),
                d.first && h.div.class("app-wr-caption").children(`Your first message of ${year}`),
                message(d.first)
              ]
            })
            if (d.heatmap) {
              const p = persona(d.heatmap)
              slides.push({
                key: "when",
                body: [
                  head(`You're a ${p.name.toLowerCase()}`),
                  line(`${Math.round(p.share * 100)}% ${p.line}. Your peak hour was ${hourName(p.peak)}.`),
                  h.div.class("app-wr-chart").children(Heatmap(h, { label: "Your messages by day and hour", rows: DAYS, columns: HOURS, values: d.heatmap, unit: "message", every: 6 })),
                  h.div.class("app-wr-caption").children("Central time.")
                ]
              })
            }
            if (d.channels && d.channels.length > 0) {
              const top = d.channels[0]!
              const max = top.count
              slides.push({
                key: "where",
                body: [
                  head(`#${top.name} was home`),
                  line(`${n(top.count)} of your messages went there.`),
                  h.ol.class("app-wr-bars").children(d.channels.map((c) =>
                    h.li.key(c.id).children(
                      h.span.class("app-wr-bar-label").children(`#${c.name}`),
                      h.span.class("app-wr-bar").children(h.span.class("app-wr-bar-fill").style({ width: `${(c.count / max) * 100}%` })),
                      h.span.class("app-wr-bar-value").children(n(c.count))
                    )
                  ))
                ]
              })
            }
            if (d.people && d.people.length > 0) {
              const top = d.people[0]!
              slides.push({
                key: "people",
                body: [
                  head(`You and ${nameOf(top.id)}`),
                  line(`were in ${n(top.conversations)} conversations together. Your people this year:`),
                  h.ol.class("app-wr-people").children(d.people.map((p, i) =>
                    h.li.key(p.id).children(
                      h.span.class("app-wr-place").children(String(i + 1)),
                      person(p.id),
                      h.span.class("app-wr-person").children(h.strong(nameOf(p.id)), h.span(`${n(p.conversations)} conversations`))
                    )
                  ))
                ]
              })
            }
            const vocab = d.vocabulary
            if (vocab && (vocab.signature.length > 0 || vocab.emoji.length > 0)) {
              slides.push({
                key: "words",
                body: [
                  head("Words that were yours"),
                  line("Words you used far more than anyone else."),
                  h.div.class("app-wr-chips").children(vocab.signature.map((w) =>
                    h.span.key(w.word).class("app-wr-chip").children(w.word, h.span(`×${n(w.count)}`))
                  )),
                  vocab.emoji.length > 0 && line("Your emoji:"),
                  vocab.emoji.length > 0 && h.div.class("app-wr-emoji").children(vocab.emoji.map((e) =>
                    h.span.key(e.emoji).children(h.strong(emo(e)), h.span(n(e.count)))
                  )),
                  vocab.swears > 0 && line(`You swore ${n(vocab.swears)} times.`)
                ]
              })
            }
            const labels = d.labels
            if (labels && labels.top) {
              const top = labels.top
              slides.push({
                key: "labels",
                body: [
                  head("The archive has notes"),
                  big(n(labels.counts[top] ?? 0)),
                  line(`of your messages were flagged ${labelName(top)}.`, labels.rank ? (labels.rank.rank === 1 ? " More than anyone else on the server." : ` That's #${labels.rank.rank} of ${labels.rank.of} people.`) : ""),
                  h.div.class("app-wr-chips").children(
                    Object.entries(labels.counts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([l, c]) =>
                      h.span.key(l).class("app-wr-chip").children(labelName(l), h.span(n(c)))
                    )
                  ),
                  labels.worst && (model.revealed
                    ? h.div.children(h.div.class("app-wr-caption").children("Your most flagged message"), message(labels.worst))
                    : Button(h, { variant: "secondary" }).on("click", WrappedMessage.Revealed()).children(Icon(h, "eye", { size: 15 }), "Show my most flagged message"))
                ]
              })
            }
            const r = d.reactions
            if (r && (r.received > 0 || r.given > 0)) {
              const fan = r.fans[0]
              slides.push({
                key: "reactions",
                note: covered("reactions"),
                body: [
                  head("People reacted"),
                  big(n(r.received)),
                  line("times to your messages", r.received_emoji[0] ? ", mostly with " : "", emo(r.received_emoji[0]), `. You gave out ${n(r.given)}`, r.given_emoji[0] ? ", mostly " : "", emo(r.given_emoji[0]), "."),
                  fan && h.div.class("app-wr-duo").children(person(fan.id), h.span(h.strong(nameOf(fan.id)), ` was your biggest fan, with ${n(fan.count)} reactions.`)),
                  r.top && h.div.class("app-wr-caption").children(`Your most reacted message, ${n(r.top.count)} reactions`),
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
              note: covered("voice"),
              body: [
                voice > 0 && head("You spent"),
                voice > 0 && big(`${n(voice / 60)} hours`),
                voice > 0 && line("in voice chat.", bot?.voice_buddy ? ` Most of it with ${nameOf(bot.voice_buddy.id)}: ${n(bot.voice_buddy.minutes / 60)} hours together.` : ""),
                star && line(`${n(star.entries)} of your messages made the starboard.`),
                star?.best && h.div.class("app-wr-caption").children(`Your best, with ${n(star.best_count ?? 0)} stars`),
                star?.best && message(star.best)
              ]
            })
          }
          const polls = bot?.polls
          const markets = bot?.markets
          const casino = bot?.casino
          if ((polls?.voted ?? 0) > 0 || markets || casino) {
            slides.push({
              key: "votes",
              note: covered("polls"),
              body: [
                (polls?.voted ?? 0) > 0 && head(`You voted in ${n(polls?.voted ?? 0)} polls`),
                polls?.archetype && line(`gfh-bot calls you ${ARCHETYPES[polls.archetype] ?? polls.archetype}.`),
                polls?.twin && h.div.class("app-wr-duo").children(person(polls.twin.id), h.span("Your voting twin: ", h.strong(nameOf(polls.twin.id)), `, together ${Math.round(((polls.twin.affinity + 1) / 2) * 100)}% of the time.`)),
                polls?.rival && h.div.class("app-wr-duo").children(person(polls.rival.id), h.span("Your opposite: ", h.strong(nameOf(polls.rival.id)), ".")),
                markets && (markets.trades ?? 0) > 0 &&
                  line(`On the markets you made ${n(markets.trades ?? 0)} trades and ${(markets.profit ?? 0) >= 0 ? "made" : "lost"} ${n(Math.abs(markets.profit ?? 0))} points.`),
                casino && casino.games > 0 &&
                  line(`At the casino: ${n(casino.games)} games${casino.favorite ? `, mostly ${casino.favorite}` : ""}, ${n(casino.wins)} wins, ${casino.net >= 0 ? "up" : "down"} ${n(Math.abs(casino.net))} chips.`)
              ]
            })
          }
          if (d.messages > 0) {
            const p = d.heatmap ? persona(d.heatmap) : null
            slides.push({
              key: "summary",
              body: [
                h.div.class("app-wr-summary").children(
                  h.div.class("app-wr-summary-top").children(
                    me && Avatar(h, { id: me.id, name: meName, image: me.avatar_url }, 40),
                    h.div.children(h.strong(meName), h.span(`GFH Wrapped ${year}`))
                  ),
                  h.dl.class("app-wr-tiles").children(
                    tile(h, "Messages", n(d.messages)),
                    tile(h, "Rank", d.rank ? `#${d.rank}` : "–"),
                    tile(h, "Days active", n(d.active_days ?? 0)),
                    tile(h, "Home", d.channels?.[0] ? `#${d.channels[0].name}` : "–"),
                    tile(h, "Your person", d.people?.[0] ? nameOf(d.people[0].id) : "–"),
                    tile(h, "Type", p?.name ?? "–"),
                    tile(h, "Top word", d.vocabulary?.signature[0]?.word ?? "–"),
                    h.div.class("app-wr-tile").children(h.dt("Top emoji"), h.dd(d.vocabulary?.emoji[0] ? emo(d.vocabulary.emoji[0]) : "–"))
                  )
                ),
                Button(h, { variant: "primary" }).on("click", WrappedMessage.PickedView({ view: "server" })).children("See the server's year", Icon(h, "arrow-right", { size: 15 }))
              ]
            })
          }
          return slides
        }

        const serverSlides = (s: WrappedServer): Array<Slide<never>> => {
          const max = Math.max(1, ...s.months)
          const peakMonth = s.months.indexOf(Math.max(...s.months))
          const slides: Array<Slide<never>> = [
            {
              key: "s-hello",
              body: [head(`GFH in ${s.year}`), big(n(s.messages)), line(`messages from ${n(s.authors)} people, in the channels you can read.`)]
            },
            {
              key: "s-months",
              body: [
                head(`${MONTHS[peakMonth]} was the loudest month`),
                s.busiest_day && line(`The busiest single day was ${shortDay(s.busiest_day.date)}: ${n(s.busiest_day.count)} messages.`),
                h.div.class("app-wr-months").children(s.months.map((v, i) =>
                  h.span.key(String(i)).class("app-wr-month").attr("title", `${MONTHS[i]}: ${n(v)}`).children(
                    h.span.class("app-wr-month-bar").style({ height: `${(v / max) * 100}%` }),
                    h.span.class("app-wr-month-label").children(MONTHS[i]!.slice(0, 1))
                  )
                ))
              ]
            },
            {
              key: "s-when",
              body: [
                head("When the server talks"),
                line(`The server peaks at ${hourName(persona(s.heatmap).peak)}.`),
                h.div.class("app-wr-chart").children(Heatmap(h, { label: "Messages by day and hour", rows: DAYS, columns: HOURS, values: s.heatmap, unit: "message", every: 6 })),
                h.div.class("app-wr-caption").children("Central time.")
              ]
            },
            {
              key: "s-posters",
              body: [
                head("The loudest people"),
                h.ol.class("app-wr-people").children(s.posters.slice(0, 8).map((p, i) =>
                  h.li.key(p.id).children(
                    h.span.class("app-wr-place").children(String(i + 1)),
                    person(p.id, 24),
                    h.span.class("app-wr-person").children(h.strong(nameOf(p.id))),
                    h.span.class("app-wr-bar-value").children(n(p.count))
                  )
                ))
              ]
            },
            {
              key: "s-channels",
              body: [
                head(`#${s.channels[0]?.name ?? "general"} ran the server`),
                h.ol.class("app-wr-bars").children(s.channels.map((c) =>
                  h.li.key(c.id).children(
                    h.span.class("app-wr-bar-label").children(`#${c.name}`),
                    h.span.class("app-wr-bar").children(h.span.class("app-wr-bar-fill").style({ width: `${(c.count / (s.channels[0]?.count ?? 1)) * 100}%` })),
                    h.span.class("app-wr-bar-value").children(n(c.count))
                  )
                ))
              ]
            }
          ]
          if (s.reacted.length > 0) {
            slides.push({
              key: "s-reacted",
              note: covered("reactions"),
              body: [
                head("The most reacted messages"),
                h.div.class("app-wr-stack").children(s.reacted.slice(0, 3).map((r) =>
                  h.div.key(r.message.id).children(h.div.class("app-wr-caption").children(`${n(r.count)} reactions`), message(r.message))
                ))
              ]
            })
          }
          if (s.emoji.length > 0) {
            slides.push({
              key: "s-emoji",
              note: covered("reactions"),
              body: [
                h.h2.class("app-wr-head").children(emo(s.emoji[0]), " said it best"),
                line("The server's favourite reactions."),
                h.div.class("app-wr-emoji").children(s.emoji.map((e) => h.span.key(e.emoji).children(h.strong(emo(e)), h.span(n(e.count)))))
              ]
            })
          }
          const labels = Object.entries(s.labels).sort((a, b) => b[1] - a[1])
          if (labels.length > 0) {
            slides.push({
              key: "s-labels",
              body: [
                head("The archive's notes"),
                line(`${n(s.labels["cancellable"] ?? 0)} messages were flagged cancellable this year.`),
                h.div.class("app-wr-chips").children(labels.map(([l, c]) => h.span.key(l).class("app-wr-chip").children(labelName(l), h.span(n(c))))),
                s.most_cancellable.length > 0 && line("Most cancellable people:"),
                h.ol.class("app-wr-people").children(s.most_cancellable.map((p, i) =>
                  h.li.key(p.id).children(
                    h.span.class("app-wr-place").children(String(i + 1)),
                    person(p.id, 24),
                    h.span.class("app-wr-person").children(h.strong(nameOf(p.id))),
                    h.span.class("app-wr-bar-value").children(n(p.count))
                  )
                ))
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
                  }).on("click", WrappedMessage.Jumped({ to: i }))
                )),
                h.article.key(`${view}-${slide.key}`).class("app-wr-slide").children(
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

const tile = <M>(h: Html.H<M>, label: string, value: string) =>
  h.div.class("app-wr-tile").children(h.dt(label), h.dd(value))

export type { Wrapped }
