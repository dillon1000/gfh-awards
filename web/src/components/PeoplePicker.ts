import { ListMembers } from "#api/queries"
import { Member } from "#domain/Api"
import { memberName } from "#domain/awards"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Avatar } from "../ui/Avatar.ts"
import { Icon } from "../ui/Icon.ts"
import { MemberSearch } from "./MemberSearch.ts"
import "./member-search.css"

const PeoplePickerMessage = UiSchema.TaggedEnum({
  TypedPeopleQuery: { q: Schema.String },
  PickedPerson: { member: Member },
  RemovedPerson: { id: Schema.String }
})

export const PeoplePickerEvents = UiSchema.TaggedEnum({ Changed: { members: Schema.Array(Member) } })

/** Picks a few members, shown as removable chips above a member search. The caller owns the list. */
export const PeoplePicker = Html.component({
  name: "PeoplePicker",
  props: Schema.Struct({
    label: Schema.String,
    placeholder: Schema.String,
    selected: Schema.Array(Member),
    max: Schema.Number,
    id: Schema.optional(Schema.String)
  }),
  model: Schema.Struct({ q: Schema.String }),
  message: PeoplePickerMessage,
  events: PeoplePickerEvents,
  queries: {
    search: {
      query: ListMembers,
      debounce: "200 millis",
      args: ({ model }) => (model.q.trim() === "" ? undefined : { q: model.q.trim(), role: "", limit: 8, offset: 0 })
    }
  },
  restore: false
}).make({
  init: () => ({ q: "" }),
  update: ($, message) => {
    const { selected, max } = $.props
    return PeoplePickerMessage.match(message, {
      TypedPeopleQuery: ({ q }) => $.evolve({ q }),
      PickedPerson: ({ member }) =>
        $.evolve({ q: "" }).emit(PeoplePickerEvents.Changed({
          members: selected.some((m) => m.id === member.id) ? selected : [...selected, member].slice(0, max)
        })),
      RemovedPerson: ({ id }) => $.emit(PeoplePickerEvents.Changed({ members: selected.filter((m) => m.id !== id) }))
    })
  },
  view: (h, model) => {
    const { selected, max } = h.props
    const search = h.queries.search
    return h.div.class("app-people-picker").children(
      selected.length > 0 &&
        h.ul.class("app-people-chips").attr("aria-label", h.props.label).children(
          selected.map((m) =>
            h.li.key(m.id).class("app-people-chip").children(
              Avatar(h, { id: m.id, name: memberName(m), image: m.avatar_url }, 20),
              h.span.class("app-people-chip-name").children(memberName(m)),
              h.button.class("app-people-chip-remove").attrs({ type: "button", "aria-label": `Remove ${memberName(m)}` })
                .on("click", PeoplePickerMessage.RemovedPerson({ id: m.id }))
                .children(Icon(h, "x", { size: 12, weight: "bold" }))
            )
          )
        ),
      selected.length < max &&
        MemberSearch(h, {
          key: "people-search",
          props: {
            ...(h.props.id === undefined ? {} : { id: h.props.id }),
            label: h.props.label,
            placeholder: h.props.placeholder,
            query: model.q,
            results: AsyncResult.isSuccess(search) ? search.value.members : [],
            loading: AsyncResult.isInitial(search) || search.waiting,
            marked: selected.map((m) => m.id),
            markLabel: "Added"
          },
          onEmit: {
            Typed: ({ q }) => PeoplePickerMessage.TypedPeopleQuery({ q }),
            Picked: ({ member }) => PeoplePickerMessage.PickedPerson({ member })
          }
        })
    )
  }
})
