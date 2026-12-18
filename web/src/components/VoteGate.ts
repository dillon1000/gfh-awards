import type { Unlock } from "#domain/Api"
import { AppRoute } from "#routes"
import type { Html } from "effect/ui/html"
import { LinkButton } from "../ui/Button.ts"
import { Icon } from "../ui/Icon.ts"
import { Page } from "../ui/Page.ts"
import "./vote-gate.css"

/** What someone sees in place of Wrapped or Who said it before they've voted enough. */
export const VoteGate = <M>(h: Html.H<M>, unlock: Unlock, feature: string) => {
  const left = Math.max(0, unlock.needed - unlock.voted)
  const open = unlock.season?.status === "voting"
  const share = unlock.total === 0 ? 0 : Math.min(1, unlock.voted / unlock.total)
  const goal = unlock.total === 0 ? 0 : unlock.needed / unlock.total
  return Page(h).children(
    h.div.class("app-lock").children(
      h.span.class("app-lock-icon").children(Icon(h, "lock", { size: 24, weight: "fill" })),
      h.h1.class("app-lock-title").children(open ? `Vote to open ${feature}` : `${feature} is for voters`),
      h.p.class("app-lock-text").children(
        open
          ? `${feature} opens once you've voted on ${unlock.needed} of the ${unlock.total} awards you can vote on in ${unlock.season?.title ?? "this season"}. ${left === 1 ? "One more" : `${left} more`} to go.`
          : `Voting has closed, and ${feature} only opened for people who voted on most of the awards.`
      ),
      h.div.class("app-lock-meter").attrs({
        role: "meter",
        "aria-label": "Awards voted on",
        "aria-valuemin": "0",
        "aria-valuemax": String(unlock.total),
        "aria-valuenow": String(unlock.voted)
      }).children(
        h.span.class("app-lock-fill").style({ width: `${share * 100}%` }),
        h.span.class("app-lock-goal").style({ left: `calc(${goal * 100}% - 1px)` })
      ),
      h.span.class("app-lock-count").children(`${unlock.voted} voted, ${unlock.needed} needed`),
      open && unlock.season !== null &&
        LinkButton(h, AppRoute.Season.href({ params: { slug: unlock.season.slug } }), { variant: "primary" }).children("Go vote")
    )
  )
}
