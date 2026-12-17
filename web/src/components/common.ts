import { type ApiError, type Member } from "#domain/Api"
import { memberName, type Subject } from "#domain/awards"
import { Cause, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { Html } from "effect/ui/html"
import { Avatar, type AvatarSize } from "../ui/Avatar.ts"
import { Empty, ErrorState, Page } from "../ui/Page.ts"
import { Skeleton } from "../ui/Skeleton.ts"
import { MessageCard } from "./DiscordMessage.ts"

/** The API error a failed query holds, if it was one. */
export const apiError = <A>(result: AsyncResult.AsyncResult<A, ApiError>): ApiError | null => {
  const error = AsyncResult.error(result)
  return Option.isSome(error) ? error.value : null
}

export const describeFailure = <A>(result: AsyncResult.AsyncResult<A, ApiError>): string => {
  const error = apiError(result)
  if (error !== null) return error.message
  if (AsyncResult.isFailure(result)) return Cause.pretty(result.cause).split("\n")[0] ?? "Something went wrong."
  return "Something went wrong."
}

/** A whole page that couldn't load: a missing thing reads as a 404, anything else as an error. */
export const PageFailure = <M>(h: Html.H<M>, result: AsyncResult.AsyncResult<unknown, ApiError>, retry?: M) => {
  const error = apiError(result)
  if (error?.code === "not_found" || error?.status === 404) {
    return Page(h).children(
      Empty(h, {
        emoji: "🕳️",
        title: "Not found",
        description: "This page doesn't exist, or it isn't public yet.",
        action: [h.a.class("ui-button").attrs({ href: "/", "data-variant": "secondary", "data-size": "md" }).children("Go home")]
      })
    )
  }
  if (error?.code === "forbidden" || error?.status === 403) {
    return Page(h).children(Empty(h, { icon: "lock", title: "Not for you", description: error.message }))
  }
  if (error?.code === "unauthorized" || error?.status === 401) {
    return Page(h).children(
      Empty(h, {
        icon: "lock",
        title: "Log in to see this",
        description: "This page is for server members.",
        action: [LoginButton(h)]
      })
    )
  }
  return Page(h).children(
    h.div.style({ paddingTop: "28px" }).children(
      ErrorState(h, retry === undefined ? { message: describeFailure(result) } : { message: describeFailure(result), onRetry: retry })
    )
  )
}

export const loginHref = () => `/auth/discord?return_to=${encodeURIComponent(location.pathname + location.search)}`

export const LoginButton = <M>(h: Html.H<M>, label = "Log in with Discord") =>
  h.a.class("ui-button", "app-discord").attrs({
    href: loginHref(),
    rel: "external",
    "data-variant": "primary",
    "data-size": "md",
    "data-track": "login"
  }).children(DiscordLogo(h), label)

export const DiscordLogo = <M>(h: Html.H<M>) =>
  h.svg.attrs({ viewBox: "0 0 24 24", width: "16", height: "16", fill: "currentColor", "aria-hidden": "true" }).children(
    h.path.attr(
      "d",
      "M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.44.87-.61 1.25a18.27 18.27 0 0 0-5.49 0 12.64 12.64 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.74 19.74 0 0 0-4.88 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.22-1.99a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13c.13-.09.25-.19.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.07 0a.07.07 0 0 1 .08.01c.12.1.24.2.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.36 1.22 1.99a.08.08 0 0 0 .08.03 19.84 19.84 0 0 0 6-3.03.08.08 0 0 0 .03-.05c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03ZM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42 0-1.34.96-2.42 2.16-2.42 1.21 0 2.18 1.09 2.16 2.42 0 1.33-.96 2.42-2.16 2.42Zm7.97 0c-1.18 0-2.15-1.09-2.15-2.42 0-1.34.95-2.42 2.15-2.42 1.21 0 2.18 1.09 2.16 2.42 0 1.33-.95 2.42-2.16 2.42Z"
    )
  )

/** Skeleton rows for a page that is loading. */
export const PageSkeleton = <M>(h: Html.H<M>, rows = 6) =>
  Page(h).attr("aria-busy", "true").children(
    h.div.class("app-skeleton-head").children(
      Skeleton(h, { width: 220, height: 26, radius: 8 }),
      Skeleton(h, { width: "min(420px, 80%)", height: 12 })
    ),
    h.div.class("app-skeleton-grid").children(
      Array.from({ length: rows }, (_, i) =>
        h.div.key(String(i)).class("app-skeleton-card").children(
          Skeleton(h, { width: 36, height: 36, radius: 10 }),
          Skeleton(h, { width: "70%", height: 12 }),
          Skeleton(h, { width: "45%", height: 10 })
        ))
    )
  )

/** An avatar and a name, optionally linking to the member's profile. */
export const MemberLine = <M>(h: Html.H<M>, member: Member, options: {
  readonly size?: AvatarSize
  readonly href?: string | undefined
  readonly sub?: string | undefined
} = {}) => {
  const inner = [
    Avatar(h, { id: member.id, name: memberName(member), image: member.avatar_url }, options.size ?? 24),
    h.span.class("app-member-text").children(
      h.span.class("app-member-name").children(memberName(member)),
      options.sub !== undefined && h.span.class("app-member-sub").children(options.sub)
    )
  ]
  return options.href === undefined
    ? h.span.class("app-member").children(inner)
    : h.a.class("app-member", "app-member-link").attr("href", options.href).children(inner)
}

/** The members a write-in is linked to, as small avatars and names. */
export const LinkedPeople = <M>(h: Html.H<M>, people: ReadonlyArray<Member>) =>
  people.length === 0
    ? null
    : h.span.class("app-linked").children(
      people.map((p) =>
        h.span.key(p.id).class("app-linked-person").children(
          Avatar(h, { id: p.id, name: memberName(p), image: p.avatar_url }, 16),
          memberName(p)
        )
      )
    )

/** A write-in entry: the text as a quote, the members it's about, and who added it. */
export const EntryQuote = <M>(h: Html.H<M>, subject: Subject, options: { readonly compact?: boolean; readonly people?: boolean } = {}) =>
  h.span.class("app-quote").attr("data-compact", options.compact === true ? "" : undefined).children(
    h.span.class("app-quote-text").children(subject.entry?.text ?? subject.id),
    options.people !== false && LinkedPeople(h, subject.entry?.members ?? []),
    subject.entry?.created_by !== null && subject.entry?.created_by !== undefined &&
      h.span.class("app-quote-by").children(
        "added by ",
        h.strong(memberName(subject.entry.created_by))
      )
  )

/** A nominee or a standing, whichever kind it is. */
export const SubjectView = <M>(h: Html.H<M>, subject: Subject, options: {
  readonly size?: AvatarSize
  readonly sub?: string | undefined
  readonly compact?: boolean
  readonly people?: boolean
} = {}) =>
  subject.member !== null
    ? MemberLine(h, subject.member, { size: options.size ?? 28, sub: options.sub })
    : subject.entry?.message !== null && subject.entry?.message !== undefined
    ? MessageCard(h, subject.entry.message, { compact: options.compact ?? false })
    : EntryQuote(h, subject, { compact: options.compact ?? false, people: options.people ?? true })
