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

/**
 * A small code editor with syntax highlighting: a transparent textarea over the highlighted text,
 * wrapped identically so the caret lines up. The language is a tokenizer the caller passes. An
 * error `position` (a character offset) is underlined in place.
 */
export const CodeEditor = <M>(h: Html.H<M>, options: {
  readonly value: string
  readonly onInput: (value: string) => M
  readonly tokenize: (source: string) => ReadonlyArray<Token>
  readonly label: string
  readonly language: string
  readonly placeholder?: string
  readonly id?: string
  readonly error?: { readonly message: string; readonly position: number | null } | null
  readonly status?: string
}) => {
  const error = options.error ?? null
  const position = error?.position ?? null
  const pieces = splitAt(options.tokenize(options.value), position)
  const pastEnd = position !== null && position >= options.value.length
  return h.div.class("ui-code-editor").children(
    h.div.class("ui-code").attr("data-invalid", error === null ? undefined : "").children(
      h.pre.class("ui-code-highlight").attr("aria-hidden", "true").children(
        pieces.map((piece) =>
          h.span.attrs({ "data-token": piece.type === "text" ? undefined : piece.type })
            .class(piece.error && "ui-code-error")
            .children(piece.text)
        ),
        pastEnd && h.span.class("ui-code-error-end"),
        "\n"
      ),
      h.textarea.class("ui-code-input").attrs({
        id: options.id,
        "aria-label": options.label,
        "aria-invalid": error === null ? undefined : "true",
        spellcheck: "false",
        autocomplete: "off",
        autocapitalize: "off",
        placeholder: options.placeholder
      }).value(options.value).on("input", ({ value }) => options.onInput(value))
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
