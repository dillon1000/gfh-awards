import type { RuleReference } from "./Api.ts"
import { KEYWORDS, LITERALS, tokenizeRule } from "./ruleLanguage.ts"

export type CompletionKind = "variable" | "root" | "function" | "keyword"

export interface Completion {
  readonly label: string
  readonly kind: CompletionKind
  readonly detail: string
  readonly doc: string
  /** What replaces the word at the caret. */
  readonly insert: string
  /** Where the caret lands inside `insert`. */
  readonly caret: number
}

export interface Completions {
  readonly from: number
  readonly to: number
  readonly items: ReadonlyArray<Completion>
}

const kindOrder: Record<CompletionKind, number> = { root: 0, variable: 1, function: 2, keyword: 3 }
const word = /[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*\.?$/

const inStringOrComment = (before: string) => {
  const last = tokenizeRule(before).at(-1)
  if (last === undefined) return false
  return last.type === "comment" || (last.type === "invalid" && /^["']/.test(last.text))
}

const candidates = (reference: RuleReference): ReadonlyArray<Omit<Completion, "insert" | "caret">> => {
  const roots = [...new Set(reference.variables.map((v) => v.name.split(".")[0]!).filter((r) => r !== ""))]
  return [
    ...roots.filter((r) => !reference.variables.some((v) => v.name === r)).map((r) => ({
      label: r,
      kind: "root" as const,
      detail: r === "voter" || r === "nominee" ? "member" : "object",
      doc: r === "voter" ? "The member voting." : r === "nominee" ? "The member or write-in being voted for." : `The ${r}'s fields.`
    })),
    ...reference.variables.map((v) => ({ label: v.name, kind: "variable" as const, detail: v.type, doc: v.doc })),
    ...reference.functions.map((f) => ({ label: f.name, kind: "function" as const, detail: f.signature, doc: f.doc })),
    ...[...KEYWORDS, ...LITERALS].map((k) => ({ label: k, kind: "keyword" as const, detail: LITERALS.has(k) ? "literal" : "keyword", doc: "" }))
  ]
}

const score = (label: string, prefix: string): number | null => {
  const l = label.toLowerCase()
  if (l.startsWith(prefix)) return 0
  if (prefix.includes(".")) return null
  if (prefix.length >= 2 && l.split(/[._]/).some((part) => part.startsWith(prefix))) return 1
  if (prefix.length >= 3 && l.includes(prefix)) return 2
  return null
}

/** What could complete the word at `caret`, or null when there's nothing to suggest. */
export const completeRule = (source: string, caret: number, reference: RuleReference | null, limit = 8): Completions | null => {
  if (reference === null) return null
  const before = source.slice(0, caret)
  const match = word.exec(before)
  if (match === null || inStringOrComment(before)) return null
  const charBefore = before[match.index - 1]
  if (charBefore !== undefined && /[0-9]/.test(charBefore)) return null
  const prefix = match[0].toLowerCase()
  const from = match.index
  const rest = /^[A-Za-z0-9_]*/.exec(source.slice(caret))![0]
  const to = caret + rest.length
  const typed = source.slice(from, to)
  const callFollows = source.slice(to).trimStart().startsWith("(")

  const items = candidates(reference)
    .map((c) => ({ c, s: score(c.label, prefix) }))
    .filter((x): x is { c: typeof x.c; s: number } => x.s !== null && x.c.label !== typed)
    .sort((a, b) => a.s - b.s || kindOrder[a.c.kind] - kindOrder[b.c.kind] || a.c.label.localeCompare(b.c.label))
    .slice(0, limit)
    .map(({ c }) => {
      const insert = c.kind === "function" && !callFollows ? `${c.label}()` : c.label
      return { ...c, insert, caret: c.kind === "function" && !callFollows ? insert.length - 1 : insert.length }
    })

  return items.length === 0 ? null : { from, to, items }
}

/** The source and caret after taking `item`. */
export const applyCompletion = (source: string, completions: Completions, item: Completion) => ({
  value: source.slice(0, completions.from) + item.insert + source.slice(completions.to),
  caret: completions.from + item.caret
})
