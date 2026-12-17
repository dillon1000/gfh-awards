import { Schema } from "effect"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { LinkButton } from "../ui/Button.ts"
import { Empty, Page } from "../ui/Page.ts"

export const NotFoundPage = Html.component({
  name: "NotFoundPage",
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title("Not found")],
  view: (h) =>
    Page(h).children(
      h.div.class("app-notfound").children(
        h.p.class("app-notfound-code").children("404"),
        Empty(h, {
          emoji: "🕳️",
          title: "Nothing here",
          description: "That page doesn't exist. It may have moved, or the link is wrong.",
          action: [LinkButton(h, "/", { variant: "secondary" }).children("Back to seasons")]
        })
      )
    )
})
