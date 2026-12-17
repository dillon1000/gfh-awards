import type { Renderer } from "effect/ui"
import type { Html } from "effect/ui/html"
import "./codeeditor.css"

export type TokenType =
  | "keyword"
  | "string"
  | "number"
  | "literal"
  | "property"
  | "variable"
  | "function"
  | "comment"
  | "punctuation"
  | "operator"
  | "invalid"
  | "text"

export interface Token {
  readonly text: string
  readonly type: TokenType
}

/** Splits tokens so the character at `position` is its own piece, for the error mark. */
const splitAt = (tokens: ReadonlyArray<Token>, position: number | null) => {
  if (position === null) return tokens.map((token) => ({ ...token, error: false }))
  const out: Array<Token & { readonly error: boolean }> = []
  let at = 0
  for (const token of tokens) {
    const end = at + token.text.length
    if (position >= at && position < end) {
      const i = position - at
      if (i > 0) out.push({ text: token.text.slice(0, i), type: token.type, error: false })
      out.push({ text: token.text.slice(i, i + 1), type: token.type, error: true })
      if (i + 1 < token.text.length) out.push({ text: token.text.slice(i + 1), type: token.type, error: false })
    } else {
      out.push({ ...token, error: false })
    }
    at = end
  }
  return out
}

type Piece = Token & { readonly error: boolean; readonly caret?: true }

/** Splits the piece the caret is in, and puts an empty caret piece there for the suggestions to hang from. */
const markCaret = (pieces: ReadonlyArray<Token & { readonly error: boolean }>, caret: number | null): ReadonlyArray<Piece> => {
  if (caret === null) return pieces
  const out: Array<Piece> = []
  let at = 0
  let placed = false
  for (const piece of pieces) {
    const end = at + piece.text.length
    if (!placed && caret >= at && caret < end) {
      const i = caret - at
      if (i > 0) out.push({ ...piece, text: piece.text.slice(0, i) })
      out.push({ text: "", type: "text", error: false, caret: true })
      out.push({ ...piece, text: piece.text.slice(i) })
      placed = true
    } else {
      out.push(piece)
    }
    at = end
  }
  if (!placed) out.push({ text: "", type: "text", error: false, caret: true })
  return out
}

/** One suggestion in the editor's completion list. */
export interface CodeSuggestion {
  readonly label: string
  readonly kind: string
  readonly detail: string
  readonly doc: string
}

/**
 * A small code editor with syntax highlighting: a transparent textarea over the highlighted text,
 * wrapped identically so the caret lines up. The language is a tokenizer the caller passes. An
 * error `position` (a character offset) is underlined in place.
 */
export const CodeEditor = <M>(h: Html.H<M>, options: {
  readonly value: string
  readonly onInput: (value: string, edit: { readonly caret: number | null; readonly inputType: string }) => M
  readonly tokenize: (source: string) => ReadonlyArray<Token>
  readonly label: string
  readonly language: string
  readonly placeholder?: string
  readonly id?: string
  readonly error?: { readonly message: string; readonly position: number | null } | null
  readonly status?: string
  readonly ref?: Renderer.Ref<HTMLTextAreaElement>
  /** Keys pressed in the editor. Returning a message cancels the browser's default for that key. */
  readonly onKeyDown?: (key: Html.KeyPayload) => M | undefined
  readonly onCaret?: (caret: number) => M
  readonly onBlur?: M
  /** Suggestions shown under the caret, with the highlighted one at `active`. */
  readonly suggestions?: {
    readonly items: ReadonlyArray<CodeSuggestion>
    readonly active: number
    readonly caret: number
    readonly onPick: (index: number) => M
  } | null
}) => {
  const error = options.error ?? null
  const position = error?.position ?? null
  const suggestions = options.suggestions ?? null
  const listId = `${options.id ?? "code"}-suggestions`
  const pieces = markCaret(splitAt(options.tokenize(options.value), position), suggestions?.caret ?? null)
  const active = suggestions?.items[suggestions.active]
  const textarea = h.textarea.class("ui-code-input").attrs({
    id: options.id,
    "aria-label": options.label,
    "aria-invalid": error === null ? undefined : "true",
    "aria-autocomplete": options.suggestions === undefined ? undefined : "list",
    "aria-expanded": options.suggestions === undefined ? undefined : suggestions === null ? "false" : "true",
    "aria-controls": suggestions === null ? undefined : listId,
    "aria-activedescendant": suggestions === null ? undefined : `${listId}-${suggestions.active}`,
    spellcheck: "false",
    autocomplete: "off",
    autocapitalize: "off",
    placeholder: options.placeholder
  }).value(options.value)
  const pastEnd = position !== null && position >= options.value.length
  return h.div.class("ui-code-editor").children(
    h.div.class("ui-code").attr("data-invalid", error === null ? undefined : "").children(
      h.pre.class("ui-code-highlight").attr("aria-hidden", "true").children(
        pieces.map((piece) =>
          piece.caret === true
            ? h.span.class("ui-code-caret")
            : h.span.attrs({ "data-token": piece.type === "text" ? undefined : piece.type })
              .class(piece.error && "ui-code-error")
              .children(piece.text)
        ),
        pastEnd && h.span.class("ui-code-error-end"),
        "\n"
      ),
      (options.ref === undefined ? textarea : textarea.ref(options.ref))
        .on("input", ({ value, selectionStart, inputType }) => options.onInput(value, { caret: selectionStart, inputType }))
        .on("keydown", (key) => options.onKeyDown?.(key), { preventDefault: true })
        .on("selectionchange", ({ selectionStart }) =>
          selectionStart === null || options.onCaret === undefined ? undefined : options.onCaret(selectionStart))
        .on("blur", () => options.onBlur)
    ),
    suggestions !== null &&
      h.div.class("ui-code-suggest").children(
        h.div.class("ui-code-suggest-list").attrs({ id: listId, role: "listbox", "aria-label": "Suggestions" }).children(
          suggestions.items.map((item, i) =>
            h.div.key(item.label).class("ui-code-suggest-item").attrs({
              id: `${listId}-${i}`,
              role: "option",
              "aria-selected": i === suggestions.active ? "true" : "false",
              "data-active": i === suggestions.active ? "" : undefined,
              "data-kind": item.kind
            }).on("mousedown", () => suggestions.onPick(i), { preventDefault: true }).children(
              h.span.class("ui-code-suggest-kind").attr("aria-hidden", "true").children(item.kind.slice(0, 1)),
              h.span.class("ui-code-suggest-label").children(item.label),
              h.span.class("ui-code-suggest-detail").children(item.detail)
            )
          )
        ),
        active !== undefined && active.doc !== "" && h.p.class("ui-code-suggest-doc").children(active.doc),
        h.p.class("ui-code-suggest-keys").children("Tab or Enter to insert, Esc to close")
      ),
    h.div.class("ui-code-bar").children(
      error === null
        ? h.span(options.status ?? options.language)
        : h.span.class("ui-code-bar-error").attr("role", "alert").children(
          position === null ? error.message : `${error.message} (at ${position + 1})`
        ),
      error === null ? null : h.span(options.language)
    )
  )
}
