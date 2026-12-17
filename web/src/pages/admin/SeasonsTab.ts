import { AdminWrite } from "#api/commands"
import { ListSeasons } from "#api/queries"
import { ResultsVisibility, type Season, SeasonStatus } from "#domain/Api"
import { statusLabel, statusTone } from "#domain/awards"
import { AppRoute } from "#routes"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { Status } from "../../ui/Badge.ts"
import { Button, LinkButton } from "../../ui/Button.ts"
import { Field, Input, Textarea } from "../../ui/Field.ts"
import { plural } from "../../ui/format.ts"
import { Icon } from "../../ui/Icon.ts"
import { Box, ErrorState } from "../../ui/Page.ts"
import { Select } from "../../ui/Select.ts"
import { Skeleton } from "../../ui/Skeleton.ts"
import { toast } from "../../ui/Toast.ts"

const PHASE_HINTS: Record<SeasonStatus, string> = {
  draft: "Admins only",
  nominating: "Nominations only",
  voting: "Voting and nominations",
  closed: "Nothing changes",
  published: "Results for all"
}

const SeasonDraft = Schema.Struct({
  title: Schema.String,
  slug: Schema.String,
  description: Schema.String,
  banner_emoji: Schema.String,
  status: SeasonStatus,
  results_visibility: ResultsVisibility,
  nominations_open_at: Schema.String,
  nominations_close_at: Schema.String,
  voting_open_at: Schema.String,
  voting_close_at: Schema.String
})
type SeasonDraft = typeof SeasonDraft.Type

const pad = (n: number) => String(n).padStart(2, "0")
const toLocal = (iso: string | null) => {
  if (iso === null) return ""
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const fromLocal = (value: string) => (value === "" ? null : new Date(value).toISOString())

const draftOf = (s: Season): SeasonDraft => ({
  title: s.title,
  slug: s.slug,
  description: s.description ?? "",
  banner_emoji: s.banner_emoji ?? "",
  status: s.status,
  results_visibility: s.results_visibility,
  nominations_open_at: toLocal(s.nominations_open_at),
  nominations_close_at: toLocal(s.nominations_close_at),
  voting_open_at: toLocal(s.voting_open_at),
  voting_close_at: toLocal(s.voting_close_at)
})

const DATES = [
  ["nominations_open_at", "Nominations open"],
  ["nominations_close_at", "Nominations close"],
  ["voting_open_at", "Voting opens"],
  ["voting_close_at", "Voting closes"]
] as const

const SeasonsMessage = UiSchema.TaggedEnum({
  Selected: { id: Schema.Number },
  Edited: { draft: SeasonDraft },
  ClickedNew: {},
  ClickedSave: {},
  ClickedDelete: {},
  Wrote: { title: Schema.String },
  Failed: { message: Schema.String }
})

export const SeasonsTab = Html.component({
  name: "SeasonsTab",
  model: Schema.Struct({ selected: Schema.NullOr(Schema.Number), draft: Schema.NullOr(SeasonDraft), saving: Schema.Boolean, confirming: Schema.Boolean }),
  message: SeasonsMessage,
  queries: { seasons: { query: ListSeasons, args: () => ({}) } }
}).make({
  init: () => ({ selected: null, draft: null, saving: false, confirming: false }),
  update: ($, message) => {
    const seasons = AsyncResult.isSuccess($.queries.seasons) ? $.queries.seasons.value.seasons : []
    const current = seasons.find((s) => s.id === $.model.selected) ?? seasons[0]
    const touches = ["seasons", "awards", "results"] as const
    const after = (title: string) => Command.match({
      onSuccess: () => SeasonsMessage.Wrote({ title }),
      onFailure: (e: { readonly message: string }) => SeasonsMessage.Failed({ message: e.message })
    })
    return SeasonsMessage.match(message, {
      Selected: ({ id }) => $.evolve({ selected: id, draft: null, confirming: false }),
      Edited: ({ draft }) => $.evolve({ draft }),
      ClickedNew: () =>
        $.evolve({ saving: true }).run(AdminWrite.make({
          method: "POST",
          path: "/api/admin/seasons",
          body: { title: "New season", slug: `season-${seasons.length + 1}`, status: "draft", description: null, banner_emoji: "🏆", results_visibility: "after_close" },
          touches: [...touches]
        }).pipe(after("Draft season added"))),
      ClickedSave: () => {
        const d = $.model.draft
        if (d === null || current === undefined) return $.model
        if (d.title.trim() === "") return $.send(ToastProvider, toast("warning", "Give the season a title"))
        return $.evolve({ saving: true }).run(AdminWrite.make({
          method: "PATCH",
          path: `/api/admin/seasons/${current.id}`,
          body: {
            ...d,
            description: d.description === "" ? null : d.description,
            banner_emoji: d.banner_emoji === "" ? null : d.banner_emoji,
            nominations_open_at: fromLocal(d.nominations_open_at),
            nominations_close_at: fromLocal(d.nominations_close_at),
            voting_open_at: fromLocal(d.voting_open_at),
            voting_close_at: fromLocal(d.voting_close_at)
          },
          touches: [...touches]
        }).pipe(after("Season saved")))
      },
      ClickedDelete: () =>
        !$.model.confirming || current === undefined
          ? $.evolve({ confirming: true })
          : $.evolve({ saving: true, confirming: false, selected: null, draft: null })
            .run(AdminWrite.make({ method: "DELETE", path: `/api/admin/seasons/${current.id}`, touches: [...touches] }).pipe(after("Season deleted"))),
      Wrote: ({ title }) => $.evolve({ saving: false, draft: null }).send(ToastProvider, toast("success", title)),
      Failed: ({ message }) => $.evolve({ saving: false }).send(ToastProvider, toast("error", "That didn't work", { description: message }))
    })
  },
  view: (h, model) =>
    AsyncResult.match(h.queries.seasons, {
      onInitial: () => Skeleton(h, { width: "100%", height: 240, radius: 16 }),
      onFailure: () => ErrorState(h, { message: "Seasons couldn't load." }),
      onSuccess: ({ value: { seasons } }) => {
        const current = seasons.find((s) => s.id === model.selected) ?? seasons[0]
        const d = model.draft ?? (current === undefined ? null : draftOf(current))
        const set = (patch: Partial<SeasonDraft>) => (d === null ? SeasonsMessage.ClickedNew() : SeasonsMessage.Edited({ draft: { ...d, ...patch } }))
        return h.div.class("app-admin-split").children(
          h.div.class("app-admin-list").children(
            h.div.class("app-admin-list-head").children(
              h.span.class("app-col-title").children(plural(seasons.length, "season")),
              Button(h, { size: "sm" }).on("click", SeasonsMessage.ClickedNew()).children(Icon(h, "plus", { size: 13, weight: "bold" }), "New")
            ),
            h.ol.class("app-admin-items").children(
              seasons.map((s) =>
                h.li.key(String(s.id)).class("app-admin-item").attr("data-active", s.id === current?.id ? "" : undefined).children(
                  h.button.class("app-admin-item-main").attr("type", "button").on("click", SeasonsMessage.Selected({ id: s.id })).children(
                    h.span.class("app-admin-item-emoji").children(s.banner_emoji ?? "🏆"),
                    h.span.class("app-admin-item-text").children(
                      h.span.class("app-admin-item-title").children(s.title),
                      Status(h, statusTone(s.status), statusLabel[s.status])
                    )
                  )
                )
              )
            )
          ),
          current === undefined || d === null
            ? h.p.class("app-count").children("No seasons yet.")
            : h.div.class("app-editor").children(
              h.div.class("app-editor-head").children(
                h.span.class("app-award-card-emoji").children(d.banner_emoji || "🏆"),
                h.h2.class("ui-section").children(d.title || "Untitled season"),
                LinkButton(h, AppRoute.Season.href({ params: { slug: current.slug } }), { variant: "ghost", size: "sm" }).children("View", Icon(h, "arrow-up-right", { size: 12, weight: "bold" }))
              ),
              Box(h, { title: "Season" }).children(
                h.div.class("app-box-pad", "app-form-grid").children(
                  h.div.class("app-form-row").children(
                    h.div.class("app-emoji-field").children(Field(h, { label: "Emoji", id: "s-emoji", children: [Input(h, { id: "s-emoji", value: d.banner_emoji, onInput: (banner_emoji) => set({ banner_emoji }) })] })),
                    Field(h, { label: "Title", id: "s-title", children: [Input(h, { id: "s-title", value: d.title, onInput: (title) => set({ title }) })] })
                  ),
                  Field(h, { label: "Slug", id: "s-slug", hint: `/s/${d.slug}`, children: [Input(h, { id: "s-slug", mono: true, value: d.slug, onInput: (slug) => set({ slug }) })] }),
                  Field(h, { label: "Description", id: "s-desc", hint: "Markdown works.", children: [Textarea(h, { id: "s-desc", rows: 3, value: d.description, onInput: (description) => set({ description }) })] }),
                  h.div.class("app-form-row").children(
                    Field(h, {
                      label: "Phase",
                      children: [Select(h, {
                        key: "status",
                        props: { label: "Phase", value: d.status, options: SeasonStatus.literals.map((s) => ({ value: s, label: statusLabel[s], hint: PHASE_HINTS[s] })) },
                        onEmit: { Picked: ({ value }) => set({ status: SeasonStatus.literals.find((s) => s === value) ?? d.status }) }
                      })]
                    }),
                    Field(h, {
                      label: "Results",
                      children: [Select(h, {
                        key: "visibility",
                        props: {
                          label: "Results",
                          value: d.results_visibility,
                          options: [
                            { value: "live", label: "Live while voting" },
                            { value: "after_close", label: "When voting closes" },
                            { value: "published", label: "When published" }
                          ]
                        },
                        onEmit: { Picked: ({ value }) => set({ results_visibility: ResultsVisibility.literals.find((s) => s === value) ?? d.results_visibility }) }
                      })]
                    })
                  )
                )
              ),
              Box(h, { title: "Schedule", description: "In your time zone. The phase changes by itself at these times." }).children(
                h.div.class("app-box-pad", "app-date-grid").children(
                  DATES.map(([field, label]) =>
                    Field(h, {
                      label,
                      id: `s-${field}`,
                      children: [Input(h, { id: `s-${field}`, type: "datetime-local", value: d[field], onInput: (value) => set({ [field]: value }) })]
                    })
                  )
                )
              ),
              h.div.class("app-ballot-bar", "app-editor-bar").children(
                h.div.class("app-ballot-status").children(
                  model.draft !== null ? h.span.class("app-ballot-dirty").children(h.span.class("app-dirty-dot"), "Unsaved changes") : h.span(plural(current.stats.awards, "award"), " · ", plural(current.stats.ballots, "ballot"))
                ),
                h.div.class("app-ballot-actions").children(
                  Button(h, { variant: model.confirming ? "dangerFilled" : "danger" }).on("click", SeasonsMessage.ClickedDelete())
                    .children(model.confirming ? "Delete season and its awards" : "Delete"),
                  model.draft !== null && Button(h, { variant: "ghost" }).on("click", SeasonsMessage.Selected({ id: current.id })).children("Undo"),
                  Button(h, { variant: "primary" }).attr("disabled", model.saving || model.draft === null ? "" : undefined)
                    .on("click", SeasonsMessage.ClickedSave()).children(model.saving ? "Saving…" : "Save")
                )
              )
            )
        )
      }
    })
})
