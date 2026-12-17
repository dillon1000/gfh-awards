import type { Token } from "../ui/CodeEditor.ts"

export const KEYWORDS = new Set(["and", "or", "not", "in", "if", "then", "else"])
export const LITERALS = new Set(["true", "false", "null"])
const ROOTS = new Set(["voter", "nominee", "award", "season", "now"])

/** Tokens of the rule language, for the editor's highlighting. Unknown characters are marked invalid. */
export const tokenizeRule = (source: string): ReadonlyArray<Token> => {
  const tokens: Array<Token> = []
  let i = 0
  const push = (text: string, type: Token["type"]) => tokens.push({ text, type })
  while (i < source.length) {
    const rest = source.slice(i)
    const ch = source[i]!
    let m: RegExpExecArray | null
    if ((m = /^\s+/.exec(rest)) !== null) {
      push(m[0], "text")
    } else if (ch === "#") {
      m = /^#[^\n]*/.exec(rest)!
      push(m[0], "comment")
    } else if (ch === "\"" || ch === "'") {
      let j = i + 1
      while (j < source.length && source[j] !== ch) j += source[j] === "\\" ? 2 : 1
      push(source.slice(i, Math.min(j + 1, source.length)), j < source.length ? "string" : "invalid")
      i = Math.min(j + 1, source.length)
      continue
    } else if ((m = /^\d+(\.\d+)?/.exec(rest)) !== null) {
      push(m[0], "number")
    } else if ((m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest)) !== null) {
      const word = m[0]
      const prev = tokens.at(-1)
      const after = source.slice(i + word.length)
      if (prev?.text === ".") push(word, "property")
      else if (KEYWORDS.has(word)) push(word, "keyword")
      else if (LITERALS.has(word)) push(word, "literal")
      else if (/^\s*\(/.test(after)) push(word, "function")
      else if (ROOTS.has(word)) push(word, "variable")
      else push(word, "invalid")
    } else if ((m = /^(==|!=|<=|>=|[<>+\-*\/%])/.exec(rest)) !== null) {
      push(m[0], "operator")
    } else if (/[()[\],.]/.test(ch)) {
      push(ch, "punctuation")
    } else {
      push(ch, "invalid")
    }
    i += tokens.at(-1)!.text.length
  }
  return tokens
}
