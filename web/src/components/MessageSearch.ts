import { EnrichMessages, ListMessageChannels, RerankMessages, SearchMessages } from "#api/queries"
import { DiscordMessage, EMPTY_FILTERS, Member, MessageFilters, type MessageSearchResult } from "#domain/Api"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "../ui/Button.ts"
import { Sheet } from "../ui/Dialog.ts"
import { Field, Input, SearchInput } from "../ui/Field.ts"
import { count } from "../ui/format.ts"
import { Icon, type IconName } from "../ui/Icon.ts"
import { Segmented } from "../ui/Segmented.ts"
import { Switch } from "../ui/Switch.ts"
import { ChannelPicker } from "./ChannelPicker.ts"
import { apiError, describeFailure } from "./common.ts"
import { LabelTags, MessageCard } from "./DiscordMessage.ts"
import { MessageSuggestions } from "./MessageSuggestions.ts"
import { PeoplePicker } from "./PeoplePicker.ts"
import { type ArtPhase, SearchArt } from "./SearchArt.ts"
import "./message-search.css"

const labelName = (l: string) => l.charAt(0).toUpperCase() + l.slice(1)

const TextField = Schema.Literals(["link_hostname", "after", "before"])
type TextField = typeof TextField.Type
const ChipGroup = Schema.Literals(["labels", "time_of_day"])
type ChipGroup = typeof ChipGroup.Type
const People = Schema.Literals(["from", "not_from", "mentions"])

const TIMES: ReadonlyArray<{ value: string; label: string; icon: IconName }> = [
  { value: "morning", label: "Morning", icon: "sun-horizon" },
  { value: "afternoon", label: "Afternoon", icon: "sun" },
  { value: "evening", label: "Evening", icon: "moon" },
  { value: "night", label: "Late night", icon: "moon-stars" }
]

const PRESETS: ReadonlyArray<{ days: number; label: string }> = [
  { days: 1, label: "Past day" },
  { days: 7, label: "Past week" },
  { days: 30, label: "Past month" },
  { days: 365, label: "Past year" }
]

const MessageSearchMessage = UiSchema.TaggedEnum({
  TypedContent: { text: Schema.String },
  ToggledFilters: {},
  PickedSort: { sort: Schema.String },
  ChangedPeople: { which: People, members: Schema.Array(Member) },
  ChangedChannels: { ids: Schema.Array(Schema.String) },
  CycledChip: { group: ChipGroup, value: Schema.String, tri: Schema.Boolean },
  EditedText: { field: TextField, value: Schema.String },
  PickedPreset: { days: Schema.Number },
  PickedEveryone: { value: Schema.String },
  PickedLength: { value: Schema.String },
  PickedMatch: { value: Schema.String },
  PickedLinks: { value: Schema.String },
  ToggledNsfw: { on: Schema.Boolean },
  ClearedFilters: {},
  Paged: { by: Schema.Number },
  Retried: {},
  ClickedPick: { id: Schema.String },
  PickedSuggestion: { message: DiscordMessage },
  RequestedClose: {},
  ArtSettled: { run: Schema.Number }
})

export const MessageSearchEvents = UiSchema.TaggedEnum({
  Picked: { message: DiscordMessage },
  Closed: {}
})

/** Best match searches with words get reordered by meaning, when the server has a reranker. */
const wantsRerank = (f: MessageFilters, result: MessageSearchResult) =>
  result.rerank && f.sort === "relevance" && f.content.trim() !== "" && result.messages.length > 1

const LOADING: ReadonlySet<ArtPhase> = new Set(["search", "page", "retry", "rerank"])

const CAPTIONS: Record<ArtPhase, string> = {
  search: "Searching messages",
  page: "Turning the page",
  retry: "Searching again",
  rerank: "Finding the best matches",
  done: "Searching messages",
  "search-blocked": "Discord asked us to slow down",
  "search-failed": "Search didn't work",
  "rerank-blocked": "Too many searches to sort right now",
  "rerank-failed": "Couldn't sort by best match"
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10)

/** How many filters differ from the defaults, for the Filters button. */
const activeCount = (f: MessageFilters) =>
  [
    f.author_id.length, f.mentions.length, f.channel_id.length, f.has.length, f.labels.length, f.not_author_id.length, f.time_of_day.length
  ].filter((n) => n > 0).length +
  [f.link_hostname, f.mention_everyone, f.after, f.before, f.length, f.match]
    .filter((v) => v.trim() !== "").length +
  (f.include_nsfw ? 1 : 0)

/**
 * A sheet that searches the server's message archive and hands back the message picked. Results
 * are filled in from Discord (attachments, stickers, replies) as they arrive. Only channels the
 * viewer can read are searched.
 */
export const MessageSearch = Html.component({
  name: "MessageSearch",
  props: Schema.Struct({
    open: Schema.Boolean,
    title: Schema.String,
    actionLabel: Schema.String,
    marked: Schema.Array(Schema.String),
    markLabel: Schema.String,
    blockedAuthor: Schema.NullOr(Schema.String),
    blockedLabel: Schema.String,
    awardId: Schema.optional(Schema.NullOr(Schema.Number))
  }),
  model: Schema.Struct({
    filters: MessageFilters,
    from: Schema.Array(Member),
    notFrom: Schema.Array(Member),
    mentions: Schema.Array(Member),
    offset: Schema.Number,
    attempt: Schema.Number,
    showFilters: Schema.Boolean,
    sortPicked: Schema.Boolean,
    cause: Schema.Literals(["search", "page", "retry"]),
    run: Schema.Number,
    released: Schema.Boolean
  }),
  message: MessageSearchMessage,
  events: MessageSearchEvents,
  queries: {
    results: {
      query: SearchMessages,
      debounce: "250 millis",
      dropPrevious: true,
      args: ({ props, model }) => (props.open ? { filters: model.filters, offset: model.offset, attempt: model.attempt } : undefined)
    },
    ranked: {
      query: RerankMessages,
      dropPrevious: true,
      args: ({ props, model, queries }) => {
        const results = queries.results
        if (!props.open || !AsyncResult.isSuccess(results) || results.waiting) return undefined
        return wantsRerank(model.filters, results.value) ? { query: model.filters.content.trim(), messages: results.value.messages } : undefined
      }
    },
    enriched: {
      query: EnrichMessages,
      dropPrevious: true,
      args: ({ props, queries }) => {
        const results = queries.results
        if (!props.open || !AsyncResult.isSuccess(results) || results.waiting) return undefined
        const ids = results.value.messages.filter((m) => m.archived === true).map((m) => m.id)
        return ids.length > 0 ? { ids } : undefined
      }
    },
    channels: { query: ListMessageChannels, args: ({ props }) => (props.open ? {} : undefined) }
  },
  restore: false
}).make({
  init: () => ({
    filters: EMPTY_FILTERS,
    from: [],
    notFrom: [],
    mentions: [],
    offset: 0,
    attempt: 0,
    showFilters: false,
    sortPicked: false,
    cause: "search",
    run: 0,
    released: false
  }),
  update: ($, message) => {
    const f = $.model.filters
    const restart = { run: $.model.run + 1, released: false }
    const set = (next: Partial<MessageFilters>) => $.evolve({ filters: { ...f, ...next }, offset: 0, cause: "search", ...restart })
    return MessageSearchMessage.match(message, {
      TypedContent: ({ text }) => {
        if ($.model.sortPicked) return set({ content: text })
        const typed = text.trim() !== ""
        return set({ content: text, sort: typed ? "relevance" : f.sort === "relevance" ? "newest" : f.sort })
      },
      ToggledFilters: () => $.evolve({ showFilters: !$.model.showFilters }),
      PickedSort: ({ sort }) => $.evolve({ filters: { ...f, sort }, offset: 0, cause: "search", sortPicked: true, ...restart }),
      ChangedPeople: ({ which, members }) => {
        const ids = members.map((m) => m.id)
        return which === "from"
          ? $.evolve({ from: members, filters: { ...f, author_id: ids }, offset: 0, cause: "search", ...restart })
          : which === "not_from"
          ? $.evolve({ notFrom: members, filters: { ...f, not_author_id: ids }, offset: 0, cause: "search", ...restart })
          : which === "mentions"
          ? $.evolve({ mentions: members, filters: { ...f, mentions: ids }, offset: 0, cause: "search", ...restart })
          : $.model
      },
      ChangedChannels: ({ ids }) => set({ channel_id: ids }),
      CycledChip: ({ group, value, tri }) => {
        const list = f[group]
        const next = list.includes(value)
          ? tri ? list.map((v) => (v === value ? `-${value}` : v)) : list.filter((v) => v !== value)
          : list.includes(`-${value}`)
          ? list.filter((v) => v !== `-${value}`)
          : [...list, value]
        return set({ [group]: next })
      },
      EditedText: ({ field, value }) => set({ [field]: value }),
      PickedPreset: ({ days }) => set({ after: isoDay(new Date(Date.now() - days * 86_400_000)), before: "" }),
      PickedEveryone: ({ value }) => set({ mention_everyone: value }),
      PickedLength: ({ value }) => set({ length: value }),
      PickedMatch: ({ value }) => set({ match: value }),
      PickedLinks: ({ value }) => set({ has: value === "" ? [] : [value] }),
      ToggledNsfw: ({ on }) => set({ include_nsfw: on }),
      ClearedFilters: () =>
        $.evolve({ filters: { ...EMPTY_FILTERS, content: f.content, sort: f.sort }, from: [], notFrom: [], mentions: [], offset: 0, cause: "search", ...restart }),
      Paged: ({ by }) => $.evolve({ offset: Math.max(0, Math.min(9975, $.model.offset + by)), cause: "page", ...restart }),
      Retried: () => $.evolve({ attempt: $.model.attempt + 1, cause: "retry", ...restart }),
      ClickedPick: ({ id }) => {
        const results = AsyncResult.isSuccess($.queries.results) ? $.queries.results.value.messages : []
        const full = AsyncResult.isSuccess($.queries.enriched) ? $.queries.enriched.value.messages : []
        const picked = full.find((m) => m.id === id) ?? results.find((m) => m.id === id)
        return picked === undefined ? $.model : $.emit(MessageSearchEvents.Picked({ message: picked }))
      },
      PickedSuggestion: ({ message }) => $.emit(MessageSearchEvents.Picked({ message })),
      RequestedClose: () => $.emit(MessageSearchEvents.Closed()),
      ArtSettled: ({ run }) => (run === $.model.run ? $.evolve({ released: true }) : $.model)
    })
  },
  view: (h, model) => {
    const f = model.filters
    const results = h.queries.results
    const channelInfo = AsyncResult.isSuccess(h.queries.channels) ? h.queries.channels.value : null
    const channels = channelInfo?.channels ?? []
    const archive = channelInfo?.archive === true
    const labelOptions = archive
      ? (channelInfo.labels ?? []).map((l) => ({ value: l, label: labelName(l), icon: "tag" as IconName }))
      : []
    const active = activeCount(f)
    const marked = new Set(h.props.marked)
    const awardId = h.props.awardId ?? null

    const chips = (group: ChipGroup, options: ReadonlyArray<{ value: string; label: string; icon: IconName }>, tri: boolean) =>
      h.div.class("app-ms-chips").attr("role", "group").children(
        options.map((o) => {
          const state = f[group].includes(o.value) ? "on" : f[group].includes(`-${o.value}`) ? "not" : "off"
          return h.button.key(o.value).class("app-ms-chip").attrs({
            type: "button",
            "data-state": state,
            "aria-pressed": state === "off" ? "false" : "true",
            title: tri ? "Click once to include, twice to exclude" : undefined
          }).on("click", MessageSearchMessage.CycledChip({ group, value: o.value, tri }))
            .children(Icon(h, state === "not" ? "x-circle" : o.icon, { size: 14 }), state === "not" ? `No ${o.label.toLowerCase()}` : o.label)
        })
      )

    const text = (field: TextField, label: string, placeholder: string, hint?: string) =>
      Field(h, {
        label,
        id: `ms-${field}`,
        hint,
        children: [Input(h, { id: `ms-${field}`, value: f[field], placeholder, onInput: (value) => MessageSearchMessage.EditedText({ field, value }) })]
      })

    const people = (which: "from" | "not_from" | "mentions", label: string, selected: ReadonlyArray<Member>) =>
      Field(h, {
        label,
        id: `ms-${which}`,
        children: [
          PeoplePicker(h, {
            key: `ms-${which}`,
            props: { id: `ms-${which}`, label, placeholder: "Add a person", selected, max: 25 },
            onEmit: { Changed: ({ members }) => MessageSearchMessage.ChangedPeople({ which, members }) }
          })
        ]
      })

    const segmented = (key: string, label: string, value: string, options: ReadonlyArray<{ value: string; label: string }>, onChange: (value: string) => typeof MessageSearchMessage.Type) =>
      Field(h, { label, children: [Segmented(h, { key, label, value, full: true, options, onChange })] })

    const links = f.has.includes("link") ? "link" : f.has.includes("-link") ? "-link" : ""

    const filters = model.showFilters &&
      h.div.class("app-ms-filters").children(
        h.div.class("app-ms-grid").children(
          people("from", "From", model.from),
          people("not_from", "Not from", model.notFrom),
          Field(h, {
            label: "In",
            id: "ms-channels",
            children: [
              ChannelPicker(h, {
                key: "ms-channels",
                props: { id: "ms-channels", label: "Channels", placeholder: "Any channel you can read", channels, selected: f.channel_id },
                onEmit: { Changed: ({ ids }) => MessageSearchMessage.ChangedChannels({ ids }) }
              })
            ]
          }),
          people("mentions", "Mentions", model.mentions)
        ),
        labelOptions.length > 0 &&
          Field(h, { label: "Labels", hint: "Click once to require a label, again to rule it out.", children: [chips("labels", labelOptions, true)] }),
        Field(h, {
          label: "When",
          children: [
            h.div.class("app-ms-dates").children(
              h.label.class("app-ms-date").children(
                h.span("After"),
                Input(h, { type: "date", value: f.after, onInput: (value) => MessageSearchMessage.EditedText({ field: "after", value }) })
              ),
              h.label.class("app-ms-date").children(
                h.span("Before"),
                Input(h, { type: "date", value: f.before, onInput: (value) => MessageSearchMessage.EditedText({ field: "before", value }) })
              )
            ),
            h.div.class("app-ms-chips").children(
              PRESETS.map((p) =>
                h.button.key(String(p.days)).class("app-ms-chip").attrs({ type: "button", "data-state": "off" })
                  .on("click", MessageSearchMessage.PickedPreset({ days: p.days })).children(p.label)
              )
            )
          ]
        }),
        Field(h, { label: "Time of day", hint: "In Central time.", children: [chips("time_of_day", TIMES, false)] }),
        h.div.class("app-ms-grid").children(
          segmented("ms-length", "Length", f.length, [{ value: "", label: "Any" }, { value: "short", label: "Short" }, { value: "long", label: "Long" }], (value) =>
            MessageSearchMessage.PickedLength({ value })),
          segmented("ms-match", "Match", f.match, [{ value: "", label: "Meaning" }, { value: "words", label: "Exact words" }], (value) =>
            MessageSearchMessage.PickedMatch({ value })),
          segmented("ms-links", "Links", links, [{ value: "", label: "Any" }, { value: "link", label: "Has a link" }, { value: "-link", label: "No links" }], (value) =>
            MessageSearchMessage.PickedLinks({ value })),
          segmented("ms-everyone", "@everyone or @here", f.mention_everyone, [{ value: "", label: "Any" }, { value: "true", label: "Pings all" }, { value: "false", label: "Doesn't" }], (value) =>
            MessageSearchMessage.PickedEveryone({ value })),
          text("link_hostname", "Links to", "youtube.com, x.com", "Separate sites with commas.")
        ),
        h.div.class("app-ms-foot").children(
          Switch(h, { label: "Include age-restricted channels", showLabel: true, checked: f.include_nsfw, onToggle: (on) => MessageSearchMessage.ToggledNsfw({ on }) }),
          active > 0 && Button(h, { variant: "ghost", size: "sm" }).on("click", MessageSearchMessage.ClearedFilters()).children("Clear filters")
        )
      )

    const ranked = h.queries.ranked
    const rerankWanted = AsyncResult.isSuccess(results) && !results.waiting && wantsRerank(f, results.value)
    const order = rerankWanted && AsyncResult.isSuccess(ranked) && !ranked.waiting &&
        ranked.value.order.every((o) => results.value.messages.some((m) => m.id === o.id))
      ? ranked.value.order
      : null
    const rerankError = rerankWanted && AsyncResult.isFailure(ranked) && !ranked.waiting ? apiError(ranked) : null

    const phase: ArtPhase = AsyncResult.isInitial(results) || results.waiting
      ? model.cause
      : AsyncResult.isFailure(results)
      ? apiError(results)?.status === 429 ? "search-blocked" : "search-failed"
      : !rerankWanted || order !== null
      ? "done"
      : rerankError !== null
      ? rerankError.status === 429 ? "rerank-blocked" : "rerank-failed"
      : "rerank"

    const art = h.div.key("art").class("app-ms-searching").attrs({ role: "status", "aria-live": "polite" }).children(
      SearchArt(h).class("app-ms-searching-art").phase(phase).run(model.run)
        .on("settled", ({ run }) => MessageSearchMessage.ArtSettled({ run })),
      h.span(phase === "done" ? CAPTIONS[order !== null ? "rerank" : model.cause] : CAPTIONS[phase])
    )

    const enriched = AsyncResult.isSuccess(h.queries.enriched) ? h.queries.enriched.value.messages : []
    const full = new Map(enriched.map((m) => [m.id, m]))
    const ordered = (list: ReadonlyArray<DiscordMessage>) => {
      const messages = list.map((m) => full.get(m.id) ?? m)
      if (order === null) return messages
      const rank = new Map(order.map((o, i) => [o.id, i]))
      return [...messages].sort((a, b) => (rank.get(a.id) ?? order.length) - (rank.get(b.id) ?? order.length))
    }

    const loading = LOADING.has(phase) || !model.released
    const body = loading ? false : AsyncResult.match(results, {
      onInitial: () => false as const,
      onFailure: () =>
        h.div.class("app-ms-note", "app-ms-error").children(
          Icon(h, "warning-circle", { size: 16 }),
          h.span(describeFailure(results)),
          Button(h, { size: "sm" }).on("click", MessageSearchMessage.Retried()).children("Try again")
        ),
      onSuccess: ({ value }) => {
        const from = value.total === 0 ? 0 : value.offset + 1
        const to = value.offset + value.messages.length
        return h.div.class("app-ms-results").children(
          h.div.class("app-ms-summary").children(
            h.span.class("app-count").children(
              value.total === 0 ? "No messages" : `${count(value.total)} message${value.total === 1 ? "" : "s"}`
            ),
            value.source === "archive" && f.sort === "relevance" && f.content.trim() !== "" && f.match !== "words" && h.span.class("app-ms-ranked").children(Icon(h, "brain", { size: 13 }), "Searched by meaning"),
            order !== null && h.span.class("app-ms-ranked").children(Icon(h, "sparkle", { size: 13 }), "Sorted by best match")
          ),
          rerankError !== null &&
            h.div.class("app-ms-note").children(
              Icon(h, "warning-circle", { size: 16 }),
              h.span(rerankError.status === 429
                ? "Too many searches to sort by meaning right now, so these are in Discord's order."
                : "Couldn't sort these by meaning, so they're in Discord's order.")
            ),
          value.indexing &&
            h.div.class("app-ms-note").children(
              Icon(h, "hourglass", { size: 16 }),
              h.span(value.messages.length === 0 && value.total === 0
                ? "Discord is still indexing this server's messages. Try again in a few seconds."
                : "Discord is still indexing older messages, so some may be missing."),
              Button(h, { size: "sm" }).on("click", MessageSearchMessage.Retried()).children("Try again")
            ),
          value.messages.length === 0 && !value.indexing &&
            h.div.class("app-ms-note").children(Icon(h, "magnifying-glass", { size: 16 }), h.span("Nothing matches. Try fewer filters or other words.")),
          h.ul.class("app-ms-list").children(
            ordered(value.messages).map((m: DiscordMessage) => {
              const mine = h.props.blockedAuthor !== null && m.author.id === h.props.blockedAuthor
              const taken = marked.has(m.id)
              return h.li.key(m.id).class("app-ms-item").attr("data-muted", mine || taken ? "" : undefined).children(
                MessageCard(h, m, {
                  marked: taken ? h.props.markLabel : mine ? h.props.blockedLabel : undefined,
                  action: taken || mine
                    ? []
                    : [Button(h, { size: "sm", variant: "primary" }).on("click", MessageSearchMessage.ClickedPick({ id: m.id })).children(h.props.actionLabel)]
                }),
                LabelTags(h, m)
              )
            })
          ),
          value.total > value.page_size &&
            h.div.class("app-ms-pager").children(
              Button(h, { size: "sm" }).attr("disabled", value.offset === 0 ? "" : undefined)
                .on("click", MessageSearchMessage.Paged({ by: -value.page_size })).children(Icon(h, "caret-left", { size: 14 }), "Newer"),
              h.span.class("app-count").children(`${count(from)}–${count(to)} of ${count(value.total)}`),
              Button(h, { size: "sm" }).attr("disabled", to >= value.total || value.offset + value.page_size > 9975 ? "" : undefined)
                .on("click", MessageSearchMessage.Paged({ by: value.page_size })).children(f.sort === "oldest" ? "Later" : "Older", Icon(h, "caret-right", { size: 14 }))
            )
        )
      }
    })

    return Sheet(h, {
      key: "message-search",
      open: h.props.open,
      onClose: MessageSearchMessage.RequestedClose(),
      title: h.props.title,
      description: "Searches the server's messages, in the channels you can read.",
      width: 760,
      children: [
        h.div.class("app-ms").children(
          h.div.class("app-ms-bar").children(
            h.div.class("app-ms-query").children(
              SearchInput(h, { value: f.content, label: "Search messages", placeholder: "Search messages", onInput: (text) => MessageSearchMessage.TypedContent({ text }) })
            ),
            Button(h, { size: "md" }).attrs({ "aria-expanded": model.showFilters ? "true" : "false", "data-active": active > 0 ? "" : undefined })
              .on("click", MessageSearchMessage.ToggledFilters())
              .children(Icon(h, "funnel", { size: 15 }), "Filters", active > 0 && h.span.class("app-ms-badge").children(String(active)))
          ),
          Segmented(h, {
            key: "ms-sort",
            label: "Sort",
            value: f.sort,
            options: [{ value: "newest", label: "Newest" }, { value: "oldest", label: "Oldest" }, { value: "relevance", label: "Best match" }],
            onChange: (sort) => MessageSearchMessage.PickedSort({ sort })
          }),
          filters,
          awardId !== null && f.content.trim() === "" && model.offset === 0 && MessageSuggestions(h, {
            key: `ms-suggestions-${awardId}`,
            props: {
              awardId,
              actionLabel: h.props.actionLabel,
              marked: h.props.marked,
              markLabel: h.props.markLabel,
              blockedAuthor: h.props.blockedAuthor,
              blockedLabel: h.props.blockedLabel
            },
            onEmit: { Picked: ({ message }) => MessageSearchMessage.PickedSuggestion({ message }) }
          }),
          (loading || phase === "search-blocked" || phase === "search-failed") && art,
          body
        )
      ]
    })
  }
})
