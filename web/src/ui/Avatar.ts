import type { Html } from "effect/ui/html"
import "./avatar.css"
import { avatarColor, initials } from "./format.ts"
import { withTip } from "./Tooltip.ts"

export type AvatarSize = 16 | 20 | 24 | 28 | 40 | 64

export interface AvatarPerson {
  readonly id: string
  readonly name: string
  readonly image?: string | null | undefined
}

/**
 * The account picture, over initials on a stable colour. A picture that can't load draws nothing,
 * so the initials show through.
 */
export const Avatar = <M>(h: Html.H<M>, person: AvatarPerson, size: AvatarSize = 24) =>
  h.span.class("ui-avatar").attrs({
    "data-size": String(size),
    "data-color": avatarColor(person.id),
    "aria-hidden": "true"
  }).children(
    initials(person.name),
    person.image !== null && person.image !== undefined && person.image !== "" &&
      h.img.class("ui-avatar-image").attrs({ src: person.image, alt: "", loading: "lazy", referrerpolicy: "no-referrer" })
  )

/** How far each face tucks under the one before it, as a share of its size. */
const OVERLAP = 0.28

/**
 * Several people as overlapping faces, each named in a tooltip. Pointing at the group spreads the
 * faces apart a little. Past `max`, the rest are counted in a last chip.
 */
export const AvatarGroup = <M>(h: Html.H<M>, options: {
  readonly people: ReadonlyArray<AvatarPerson>
  readonly size?: AvatarSize
  readonly max?: number
  readonly ring?: string
  readonly label?: string
}) => {
  const size = options.size ?? 24
  const max = options.max ?? 5
  const shown = options.people.length > max ? options.people.slice(0, max - 1) : options.people
  const rest = options.people.slice(shown.length)
  const overlap = Math.round(size * OVERLAP)
  return h.div.class("ui-avatar-group").attrs({
    role: "group",
    "aria-label": options.label ?? `${options.people.length} people`
  }).style({ "--overlap": `${overlap}px`, "--ring": options.ring ?? "var(--surface)", paddingLeft: `${overlap}px` })
    .children(
      shown.map((person) =>
        withTip(
          h.span.key(person.id).class("ui-avatar-face").attrs({ tabindex: "0", "aria-label": person.name }),
          person.name
        ).children(Avatar(h, person, size))
      ),
      rest.length > 0 &&
        withTip(
          h.span.class("ui-avatar-face", "ui-avatar", "ui-avatar-more").attrs({
            tabindex: "0",
            "aria-label": `${rest.length} more`,
            "data-size": String(size)
          }),
          rest.map((person) => person.name).join(", ")
        ).children(`+${rest.length}`)
    )
}
