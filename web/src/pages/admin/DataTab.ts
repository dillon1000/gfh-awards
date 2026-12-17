import { AdminWrite } from "#api/commands"
import { ListDatasets, ListSyncRuns, ListUsers } from "#api/queries"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { MemberLine } from "../../components/common.ts"
import { Badge, Status } from "../../ui/Badge.ts"
import { Button, LinkButton } from "../../ui/Button.ts"
import { count } from "../../ui/format.ts"
import { Icon } from "../../ui/Icon.ts"
import { Box, ErrorState } from "../../ui/Page.ts"
import { Skeleton, Spinner } from "../../ui/Skeleton.ts"
import { Table, Td, Tr } from "../../ui/Table.ts"
import { TimeAgo } from "../../ui/TimeAgo.ts"
import { toast } from "../../ui/Toast.ts"

const DataMessage = UiSchema.TaggedEnum({ ClickedSync: {}, Synced: {}, Failed: { message: Schema.String } })

/** Exports for analysis, and the Discord member sync. */
export const DataTab = Html.component({
  name: "DataTab",
  model: Schema.Struct({ syncing: Schema.Boolean }),
  message: DataMessage,
  queries: {
    datasets: { query: ListDatasets, args: () => ({}) },
    runs: { query: ListSyncRuns, args: () => ({}) }
  }
}).make({
  init: () => ({ syncing: false }),
  update: ($, message) =>
    DataMessage.match(message, {
      ClickedSync: () =>
        $.evolve({ syncing: true }).run(AdminWrite.make({ method: "POST", path: "/api/admin/sync", touches: ["sync", "members"] }).pipe(Command.match({
          onSuccess: () => DataMessage.Synced(),
          onFailure: (e) => DataMessage.Failed({ message: e.message })
        }))),
      Synced: () => $.evolve({ syncing: false }).send(ToastProvider, toast("info", "Sync started", { description: "Refresh in a moment to see it finish." })),
      Failed: ({ message }) => $.evolve({ syncing: false }).send(ToastProvider, toast("error", "Sync didn't start", { description: message }))
    }),
  view: (h, model) =>
    h.div.class("app-stack").children(
      Box(h, { title: "Exports", description: "Every table as CSV or NDJSON, for a spreadsheet or a notebook." }).children(
        AsyncResult.match(h.queries.datasets, {
          onInitial: () => Skeleton(h, { width: "100%", height: 120, radius: 12 }),
          onFailure: () => ErrorState(h, { message: "Exports couldn't load." }),
          onSuccess: ({ value: { datasets } }) =>
            Table(h, {
              minWidth: 620,
              head: [{ label: "Table", width: 140 }, { label: "Columns" }, { label: "Rows", width: 90, end: true }, { label: "", width: 170, end: true }],
              rows: datasets.map((d) =>
                Tr(h, d.name).children(
                  Td(h).children(h.code.class("app-dataset-name").children(d.name)),
                  Td(h, { dim: true }).children(h.span.class("app-dataset-cols").attr("title", d.description).children(d.columns.map((c) => c.name).join(", "))),
                  Td(h, { end: true }).children(count(d.rows)),
                  Td(h, { end: true, control: true }).children(
                    h.span.class("app-rank-actions").children(
                      LinkButton(h, `/api/admin/export/${d.name}.csv`, { size: "sm", variant: "ghost" }).attr("download", "").children(Icon(h, "download-simple", { size: 13 }), "CSV"),
                      LinkButton(h, `/api/admin/export/${d.name}.ndjson`, { size: "sm", variant: "ghost" }).attr("download", "").children("NDJSON")
                    )
                  )
                )
              )
            })
        })
      ),
      Box(h, {
        title: "Discord sync",
        description: "Members, roles and join dates come from Discord every hour.",
        aside: [
          Button(h, { size: "sm" }).attr("disabled", model.syncing ? "" : undefined).on("click", DataMessage.ClickedSync())
            .children(model.syncing ? Spinner(h, { size: 12 }) : Icon(h, "arrows-clockwise", { size: 13, weight: "bold" }), "Sync now")
        ]
      }).children(
        AsyncResult.match(h.queries.runs, {
          onInitial: () => Skeleton(h, { width: "100%", height: 120, radius: 12 }),
          onFailure: () => ErrorState(h, { message: "Sync history couldn't load." }),
          onSuccess: ({ value: { runs } }) =>
            Table(h, {
              minWidth: 620,
              head: [{ label: "Started", width: 150 }, { label: "Status", width: 120 }, { label: "Seen", end: true }, { label: "Joined", end: true }, { label: "Left", end: true }, { label: "Changes", end: true }],
              rows: runs.map((r) =>
                Tr(h, String(r.id)).children(
                  Td(h).children(TimeAgo(h, r.started_at)),
                  Td(h).children(
                    r.status === "running"
                      ? h.span.class("app-inline").children(Spinner(h, { size: 12 }), "Running")
                      : r.status === "failed"
                      ? h.span.attr("title", r.error ?? "").children(Status(h, "red", "Failed"))
                      : Status(h, "green", "Done")
                  ),
                  Td(h, { end: true }).children(count(r.members_seen)),
                  Td(h, { end: true, dim: true }).children(`+${r.joins}`),
                  Td(h, { end: true, dim: true }).children(`−${r.leaves}`),
                  Td(h, { end: true, dim: true }).children(String(r.changes))
                )
              )
            })
        })
      )
    )
})

export const UsersTab = Html.component({
  name: "UsersTab",
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { users: { query: ListUsers, args: () => ({}) } }
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Box(h, { title: "People who've logged in", description: "Admins come from the ADMIN_DISCORD_IDS setting." }).children(
      AsyncResult.match(h.queries.users, {
        onInitial: () => Skeleton(h, { width: "100%", height: 160, radius: 12 }),
        onFailure: () => ErrorState(h, { message: "Users couldn't load." }),
        onSuccess: ({ value: { users } }) =>
          Table(h, {
            minWidth: 560,
            head: [{ label: "Person" }, { label: "Last seen", width: 140 }, { label: "Logins", width: 80, end: true }, { label: "", width: 80, end: true }],
            rows: [...users].sort((a, b) => b.login_count - a.login_count).map((u) =>
              Tr(h, u.id).children(
                Td(h).children(MemberLine(h, u, { size: 24, sub: `@${u.username}` })),
                Td(h, { dim: true }).children(u.last_login_at === null ? "Never" : TimeAgo(h, u.last_login_at)),
                Td(h, { end: true }).children(count(u.login_count)),
                Td(h, { end: true }).children(u.is_admin ? Badge(h, { tone: "accent" }).children("Admin") : null)
              )
            )
          })
      })
    )
})
