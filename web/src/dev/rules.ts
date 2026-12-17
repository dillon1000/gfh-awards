/* A small evaluator for the rule language, so the mock API's rule tester behaves like the real one. */

type Value = number | string | boolean | null | ReadonlyArray<Value> | { readonly [key: string]: Value }

export class RuleError extends Error {
  constructor(message: string, readonly position: number) {
    super(message)
  }
}

interface Tok {
  readonly t: "num" | "str" | "id" | "op" | "eof"
  readonly v: string
  readonly at: number
}

const lex = (src: string): Array<Tok> => {
  const out: Array<Tok> = []
  let i = 0
  while (i < src.length) {
    const c = src[i]!
    if (/\s/.test(c)) { i++; continue }
    if (c === "#") { while (i < src.length && src[i] !== "\n") i++; continue }
    if (/\d/.test(c)) {
      const m = /^\d+(\.\d+)?/.exec(src.slice(i))!
      out.push({ t: "num", v: m[0], at: i }); i += m[0].length; continue
    }
    if (c === "\"" || c === "'") {
      let j = i + 1; let s = ""
      while (j < src.length && src[j] !== c) { if (src[j] === "\\") j++; s += src[j] ?? ""; j++ }
      if (j >= src.length) throw new RuleError("Unclosed string", i)
      out.push({ t: "str", v: s, at: i }); i = j + 1; continue
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!
      out.push({ t: "id", v: m[0], at: i }); i += m[0].length; continue
    }
    const two = src.slice(i, i + 2)
    if (["==", "!=", "<=", ">="].includes(two)) { out.push({ t: "op", v: two, at: i }); i += 2; continue }
    if ("<>+-*/%()[],.".includes(c)) { out.push({ t: "op", v: c, at: i }); i++; continue }
    throw new RuleError(`Unexpected character "${c}"`, i)
  }
  out.push({ t: "eof", v: "", at: src.length })
  return out
}

type Node =
  | { k: "lit"; v: Value; at: number }
  | { k: "var"; name: string; at: number }
  | { k: "get"; obj: Node; name: string; at: number }
  | { k: "call"; name: string; args: Array<Node>; at: number }
  | { k: "list"; items: Array<Node>; at: number }
  | { k: "un"; op: string; e: Node; at: number }
  | { k: "bin"; op: string; l: Node; r: Node; at: number }
  | { k: "if"; c: Node; a: Node; b: Node; at: number }

const ROOTS = new Set(["voter", "nominee", "award", "season", "now"])
const FUNCS = new Set(["has_role", "has_any_role", "len", "lower", "upper", "contains", "starts_with", "ends_with", "days_since", "min", "max", "abs", "round", "clamp", "matches"])

export const parse = (src: string): Node => {
  const toks = lex(src)
  let p = 0
  const peek = () => toks[p]!
  const next = () => toks[p++]!
  const is = (v: string) => (peek().t === "op" || peek().t === "id") && peek().v === v
  const expect = (v: string) => {
    if (!is(v)) throw new RuleError(`Expected "${v}"`, peek().at)
    return next()
  }
  const PREC: Record<string, number> = { or: 1, and: 2, "==": 4, "!=": 4, "<": 4, "<=": 4, ">": 4, ">=": 4, in: 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 }
  const primary = (): Node => {
    const t = next()
    if (t.t === "num") return { k: "lit", v: Number(t.v), at: t.at }
    if (t.t === "str") return { k: "lit", v: t.v, at: t.at }
    if (t.t === "op" && t.v === "(") { const e = expr(0); expect(")"); return e }
    if (t.t === "op" && t.v === "[") {
      const items: Array<Node> = []
      if (!is("]")) { do { items.push(expr(0)) } while (is(",") && next()) }
      expect("]")
      return { k: "list", items, at: t.at }
    }
    if (t.t === "op" && t.v === "-") return { k: "un", op: "-", e: unary(), at: t.at }
    if (t.t === "id") {
      if (t.v === "true" || t.v === "false") return { k: "lit", v: t.v === "true", at: t.at }
      if (t.v === "null") return { k: "lit", v: null, at: t.at }
      if (t.v === "if") {
        const c = expr(0); expect("then"); const a = expr(0); expect("else"); const b = expr(0)
        return { k: "if", c, a, b, at: t.at }
      }
      if (is("(")) {
        if (!FUNCS.has(t.v)) throw new RuleError(`Unknown function "${t.v}"`, t.at)
        next()
        const args: Array<Node> = []
        if (!is(")")) { do { args.push(expr(0)) } while (is(",") && next()) }
        expect(")")
        return { k: "call", name: t.v, args, at: t.at }
      }
      if (!ROOTS.has(t.v)) throw new RuleError(`Unknown variable "${t.v}"`, t.at)
      let node: Node = { k: "var", name: t.v, at: t.at }
      while (is(".")) {
        next()
        const f = next()
        if (f.t !== "id") throw new RuleError("Expected a field name", f.at)
        node = { k: "get", obj: node, name: f.v, at: f.at }
      }
      return node
    }
    throw new RuleError(t.t === "eof" ? "Unexpected end of rule" : `Unexpected "${t.v}"`, t.at)
  }
  const unary = (): Node => {
    if (is("not")) { const t = next(); return { k: "un", op: "not", e: unary(), at: t.at } }
    return primary()
  }
  const expr = (min: number): Node => {
    let left = unary()
    for (;;) {
      const t = peek()
      let op = t.v
      if (t.t !== "op" && t.t !== "id") break
      if (op === "not" && toks[p + 1]?.v === "in") op = "not in"
      const prec = PREC[op === "not in" ? "in" : op]
      if (prec === undefined || prec <= min - 1 || prec < min) break
      next()
      if (op === "not in") next()
      const right = expr(prec + 1)
      left = { k: "bin", op, l: left, r: right, at: t.at }
    }
    return left
  }
  const tree = expr(0)
  if (peek().t !== "eof") throw new RuleError(`Unexpected "${peek().v}"`, peek().at)
  return tree
}

export type Env = Record<string, Value>

const truthy = (v: Value) => v !== null && v !== false && v !== 0 && v !== "" && !(Array.isArray(v) && v.length === 0)
const num = (v: Value, at: number) => {
  if (typeof v !== "number") throw new RuleError(`Expected a number, got ${v === null ? "null" : typeof v}`, at)
  return v
}

export const evaluate = (node: Node, env: Env): Value => {
  const ev = (n: Node): Value => evaluate(n, env)
  switch (node.k) {
    case "lit": return node.v
    case "var": return node.name === "now" ? new Date().toISOString() : env[node.name] ?? null
    case "get": {
      const o = ev(node.obj)
      if (o === null) return null
      if (typeof o !== "object" || Array.isArray(o)) throw new RuleError(`No field "${node.name}"`, node.at)
      const rec = o as { readonly [key: string]: Value }
      if (!(node.name in rec)) throw new RuleError(`No field "${node.name}"`, node.at)
      return rec[node.name] ?? null
    }
    case "list": return node.items.map(ev)
    case "un": return node.op === "not" ? !truthy(ev(node.e)) : -num(ev(node.e), node.at)
    case "if": return truthy(ev(node.c)) ? ev(node.a) : ev(node.b)
    case "bin": {
      if (node.op === "and") return truthy(ev(node.l)) ? ev(node.r) : false
      if (node.op === "or") { const l = ev(node.l); return truthy(l) ? l : ev(node.r) }
      const l = ev(node.l), r = ev(node.r)
      switch (node.op) {
        case "==": return JSON.stringify(l) === JSON.stringify(r)
        case "!=": return JSON.stringify(l) !== JSON.stringify(r)
        case "<": return num(l, node.at) < num(r, node.at)
        case "<=": return num(l, node.at) <= num(r, node.at)
        case ">": return num(l, node.at) > num(r, node.at)
        case ">=": return num(l, node.at) >= num(r, node.at)
        case "+": return typeof l === "string" || typeof r === "string" ? `${String(l)}${String(r)}` : num(l, node.at) + num(r, node.at)
        case "-": return num(l, node.at) - num(r, node.at)
        case "*": return num(l, node.at) * num(r, node.at)
        case "/": return num(l, node.at) / num(r, node.at)
        case "%": return num(l, node.at) % num(r, node.at)
        case "in":
        case "not in": {
          const has = Array.isArray(r) ? r.some((x) => JSON.stringify(x) === JSON.stringify(l)) : typeof r === "string" && typeof l === "string" && r.includes(l)
          return node.op === "in" ? has : !has
        }
      }
      return null
    }
    case "call": {
      const a = node.args.map(ev)
      const s = (v: Value) => (typeof v === "string" ? v : "")
      const rolesOf = (m: Value): ReadonlyArray<string> =>
        m !== null && typeof m === "object" && !Array.isArray(m) && Array.isArray((m as Record<string, Value>)["roles"])
          ? ((m as Record<string, Value>)["roles"] as ReadonlyArray<string>)
          : []
      switch (node.name) {
        case "has_role": return rolesOf(a[0] ?? null).some((r) => r.toLowerCase() === s(a[1] ?? null).toLowerCase())
        case "has_any_role": return Array.isArray(a[1]) && (a[1] as ReadonlyArray<Value>).some((x) => rolesOf(a[0] ?? null).includes(s(x)))
        case "len": return Array.isArray(a[0]) ? a[0].length : s(a[0] ?? null).length
        case "lower": return s(a[0] ?? null).toLowerCase()
        case "upper": return s(a[0] ?? null).toUpperCase()
        case "contains": return Array.isArray(a[0]) ? a[0].includes(a[1] ?? null) : s(a[0] ?? null).includes(s(a[1] ?? null))
        case "starts_with": return s(a[0] ?? null).startsWith(s(a[1] ?? null))
        case "ends_with": return s(a[0] ?? null).endsWith(s(a[1] ?? null))
        case "days_since": return a[0] === null ? null : Math.floor((Date.now() - new Date(s(a[0] ?? null)).getTime()) / 86_400_000)
        case "min": return Math.min(num(a[0] ?? null, node.at), num(a[1] ?? null, node.at))
        case "max": return Math.max(num(a[0] ?? null, node.at), num(a[1] ?? null, node.at))
        case "abs": return Math.abs(num(a[0] ?? null, node.at))
        case "round": return Math.round(num(a[0] ?? null, node.at))
        case "clamp": return Math.min(num(a[2] ?? null, node.at), Math.max(num(a[1] ?? null, node.at), num(a[0] ?? null, node.at)))
        case "matches": try { return new RegExp(s(a[1] ?? null)).test(s(a[0] ?? null)) } catch { throw new RuleError("Bad regex", node.at) }
      }
      return null
    }
  }
}

export const isTruthy = truthy
export type { Value }
