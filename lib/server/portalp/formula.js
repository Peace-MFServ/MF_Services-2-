// ─────────────────────────────────────────────────────────────────
// Excel formulas, as the Portalp workbook writes them
// ─────────────────────────────────────────────────────────────────
// A parser and evaluator for exactly what the Portalp estimating
// workbook uses — IF, AND, OR, NOT, VLOOKUP, ISNA, SUM, MAX, COUNTIF,
// ROUND, ROUNDUP, ROUNDDOWN, TODAY, and INDEX in its picture rules —
// with Excel's own rules for blank cells, text against numbers, and
// errors. It is not a general spreadsheet: anything the workbook does
// not use is refused loudly rather than guessed, so a new function in a
// future version of the workbook fails the exact-match test instead of
// pricing a door wrongly.
// ─────────────────────────────────────────────────────────────────

export const BLANK = Symbol("blank");

export class XlError {
  constructor(code) { this.code = code; }
  toString() { return this.code; }
}
const ERR = Object.fromEntries(
  ["#N/A", "#REF!", "#VALUE!", "#DIV/0!", "#NAME?", "#NUM!", "#NULL!"].map(c => [c, new XlError(c)]),
);
export const errorOf = code => ERR[code] ?? new XlError(code);
export const isError = v => v instanceof XlError;

// ─── Addresses ────────────────────────────────────────────────────

export function colNumber(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

export function colLetters(n) {
  let s = "";
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

const CELL = /^\$?([A-Z]{1,3})\$?(\d+)$/;
export function parseCell(a) {
  const m = CELL.exec(a);
  if (!m) return null;
  const c = colNumber(m[1]);
  if (c > 16384) return null;
  return { r: Number(m[2]), c };
}

export const addr = (r, c) => `${colLetters(c)}${r}`;

// ─── Tokens ───────────────────────────────────────────────────────

const ERROR_LITERAL = /^#(?:N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!)/;

function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === " " || ch === "\n" || ch === "\r" || ch === "\t") { i++; continue; }
    if (ch === '"') {
      let s = ""; i++;
      for (;;) {
        if (i >= src.length) throw new Error("Unterminated string");
        if (src[i] === '"') { if (src[i + 1] === '"') { s += '"'; i += 2; continue; } i++; break; }
        s += src[i++];
      }
      out.push({ t: "str", v: s });
      continue;
    }
    if (ch === "#") {
      const m = ERROR_LITERAL.exec(src.slice(i));
      if (!m) throw new Error(`Unknown error literal at ${i}: ${src.slice(i, i + 8)}`);
      out.push({ t: "err", v: m[0] }); i += m[0].length; continue;
    }
    if (/[0-9.]/.test(ch)) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      out.push({ t: "num", v: Number(m[0]) }); i += m[0].length; continue;
    }
    if (ch === "'") {
      // 'Sheet name'!A1
      let s = ""; i++;
      for (;;) {
        if (src[i] === "'") { if (src[i + 1] === "'") { s += "'"; i += 2; continue; } i++; break; }
        s += src[i++];
      }
      if (src[i] !== "!") throw new Error("Expected ! after quoted sheet name");
      i++;
      out.push({ t: "sheet", v: s });
      continue;
    }
    if (/[A-Za-z_$À-ſ]/.test(ch)) {
      const m = /^[A-Za-z_$À-ſ][A-Za-z0-9_$.À-ſ]*/.exec(src.slice(i));
      const word = m[0];
      i += word.length;
      if (src[i] === "!") { i++; out.push({ t: "sheet", v: word }); continue; }
      if (src[i] === "(") { out.push({ t: "fn", v: word.toUpperCase() }); continue; }
      const up = word.toUpperCase();
      if (up === "TRUE" || up === "FALSE") { out.push({ t: "bool", v: up === "TRUE" }); continue; }
      out.push({ t: "word", v: word });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === "<>" || two === "<=" || two === ">=") { out.push({ t: "op", v: two }); i += 2; continue; }
    if ("+-*/^&=<>%".includes(ch)) { out.push({ t: "op", v: ch }); i++; continue; }
    if (ch === "(" || ch === ")" || ch === "," || ch === ":") { out.push({ t: ch }); i++; continue; }
    throw new Error(`Unexpected character ${ch} at ${i}`);
  }
  return out;
}

// ─── Parser ───────────────────────────────────────────────────────

const PRECEDENCE = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5 };

export function parse(src) {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const expect = t => { const k = next(); if (!k || k.t !== t) throw new Error(`Expected ${t} in ${src}`); return k; };

  function reference(sheet) {
    const k = next();
    if (k?.t === "err") return { t: "err", v: k.v };
    if (!k || k.t !== "word") throw new Error(`Expected a reference in ${src}`);
    const a = parseCell(k.v);
    if (!a) {
      if (sheet) throw new Error(`Bad reference ${sheet}!${k.v}`);
      return { t: "name", v: k.v };
    }
    if (peek()?.t === ":") {
      next();
      const k2 = next();
      const b = k2 && k2.t === "word" ? parseCell(k2.v) : null;
      if (!b) throw new Error(`Bad range in ${src}`);
      return {
        t: "range", sheet,
        r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c),
      };
    }
    return { t: "ref", sheet, r: a.r, c: a.c };
  }

  function primary() {
    const k = peek();
    if (!k) throw new Error(`Unexpected end of ${src}`);
    if (k.t === "op" && (k.v === "-" || k.v === "+")) {
      next();
      const a = postfix(primary());
      return k.v === "-" ? { t: "neg", a } : a;
    }
    if (k.t === "num" || k.t === "str" || k.t === "bool" || k.t === "err") { next(); return { t: k.t, v: k.v }; }
    if (k.t === "(") { next(); const e = expr(0); expect(")"); return e; }
    if (k.t === "sheet") { next(); return reference(k.v); }
    if (k.t === "word") return reference(null);
    if (k.t === "fn") {
      next(); expect("(");
      const args = [];
      if (peek()?.t !== ")") {
        for (;;) {
          // An empty argument, as in IF(x,,y), is a missing value.
          if (peek()?.t === "," || peek()?.t === ")") args.push({ t: "missing" });
          else args.push(expr(0));
          if (peek()?.t === ",") { next(); continue; }
          break;
        }
      }
      expect(")");
      return { t: "fn", name: k.v, args };
    }
    throw new Error(`Unexpected token ${k.t} in ${src}`);
  }

  function postfix(a) {
    while (peek()?.t === "op" && peek().v === "%") { next(); a = { t: "pct", a }; }
    return a;
  }

  function expr(minPrec) {
    let left = postfix(primary());
    for (;;) {
      const k = peek();
      if (!k || k.t !== "op" || !(k.v in PRECEDENCE)) break;
      const prec = PRECEDENCE[k.v];
      if (prec <= minPrec) break;          // left to right at equal precedence
      next();
      const right = expr(prec);
      left = { t: "bin", op: k.v, a: left, b: right };
    }
    return left;
  }

  const e = expr(0);
  if (p !== toks.length) throw new Error(`Unexpected trailing input in ${src}`);
  return e;
}

// ─── Values ───────────────────────────────────────────────────────

/** A number as Excel would write it with the General format. */
export function generalText(n) {
  if (Number.isInteger(n)) return String(n);
  const s = Number(n.toPrecision(15)).toString();
  return s.includes("e") ? n.toPrecision(15).replace(/\.?0+e/, "E") : s;
}

export function toText(v) {
  if (v === BLANK) return "";
  if (typeof v === "number") return generalText(v);
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  return String(v);
}

/** Arithmetic operand: text that reads as a number counts, other text is #VALUE!. */
function toNumber(v) {
  if (v === BLANK) return 0;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (isError(v)) return v;
  const s = String(v).trim();
  if (s === "") return ERR["#VALUE!"];
  const n = Number(s);
  return Number.isFinite(n) ? n : ERR["#VALUE!"];
}

/** A condition, as IF reads it. */
function toBool(v) {
  if (isError(v)) return v;
  if (v === BLANK) return false;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  const s = String(v).toUpperCase();
  if (s === "TRUE") return true;
  if (s === "FALSE") return false;
  return ERR["#VALUE!"];
}

// Excel orders numbers before text before logicals; text compares
// without regard to case.
const rank = v => (typeof v === "number" ? 0 : typeof v === "string" ? 1 : 2);

export function compare(a, b) {
  if (a === BLANK && b === BLANK) return 0;
  if (a === BLANK) a = typeof b === "string" ? "" : typeof b === "boolean" ? false : 0;
  if (b === BLANK) b = typeof a === "string" ? "" : typeof a === "boolean" ? false : 0;
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra < rb ? -1 : 1;
  if (ra === 1) {
    const x = a.toLowerCase(), y = b.toLowerCase();
    return x === y ? 0 : x < y ? -1 : 1;
  }
  if (ra === 2) return a === b ? 0 : a ? 1 : -1;
  return a === b ? 0 : a < b ? -1 : 1;
}

/** Equality as VLOOKUP's exact match and COUNTIF test it. */
function sameValue(a, b) {
  if (a === BLANK || b === BLANK) return false;
  if (typeof a !== typeof b) return false;
  return typeof a === "string" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

// Rounding as Excel does it: to the decimal written, half away from
// zero — the binary float is cleaned to 15 significant digits first,
// so 2.675 rounds to 2.68 as it does on screen.
function roundWith(x, digits, mode) {
  const p = Math.pow(10, digits);
  const scaled = Number((Math.abs(x) * p).toPrecision(15));
  let r;
  if (mode === "up") r = Math.ceil(scaled);
  else if (mode === "down") r = Math.floor(scaled);
  else r = Math.floor(scaled + 0.5);
  return Math.sign(x) * r / p || 0;
}

/** Today as an Excel day number. */
function todaySerial(now = new Date()) {
  const utc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((utc - Date.UTC(1899, 11, 30)) / 86400000);
}

// ─── Evaluation ───────────────────────────────────────────────────

/**
 * Evaluate a parsed formula. `ctx` supplies cells and names:
 *   ctx.cell(sheet, r, c)   → a value (BLANK for an empty cell)
 *   ctx.name(name)          → a parsed name formula, or null
 *   ctx.sheet               → the sheet the formula lives on
 */
export function evaluate(node, ctx) {
  const v = evalNode(node, ctx);
  if (v && v.range) return ERR["#VALUE!"];   // a bare range has no single value
  return v;
}

function* rangeValues(rg, ctx) {
  for (let r = rg.r1; r <= rg.r2; r++) for (let c = rg.c1; c <= rg.c2; c++) yield ctx.cell(rg.sheet, r, c);
}

/** Values from an argument: a range gives each cell, anything else itself. */
function* argValues(node, ctx) {
  const v = evalNode(node, ctx);
  if (v && v.range) { for (const x of rangeValues(v, ctx)) yield { v: x, fromRange: true }; }
  else yield { v, fromRange: node.t === "ref" };
}

function evalNode(node, ctx) {
  switch (node.t) {
    case "num": case "str": case "bool": return node.v;
    case "err": return errorOf(node.v);
    case "missing": return BLANK;
    case "ref": return ctx.cell(node.sheet ?? ctx.sheet, node.r, node.c);
    case "range": return { range: true, sheet: node.sheet ?? ctx.sheet, r1: node.r1, c1: node.c1, r2: node.r2, c2: node.c2 };
    case "name": {
      const f = ctx.name(node.v);
      if (!f) return ERR["#NAME?"];
      return evalNode(f, { ...ctx, sheet: ctx.sheet });
    }
    case "neg": {
      const a = toNumber(evaluate(node.a, ctx));
      return isError(a) ? a : -a;
    }
    case "pct": {
      const a = toNumber(evaluate(node.a, ctx));
      return isError(a) ? a : a / 100;
    }
    case "bin": return binary(node, ctx);
    case "fn": return call(node, ctx);
    default: throw new Error(`Unknown node ${node.t}`);
  }
}

function binary(node, ctx) {
  const a = evaluate(node.a, ctx);
  if (isError(a)) return a;
  const b = evaluate(node.b, ctx);
  if (isError(b)) return b;
  switch (node.op) {
    case "&": return toText(a) + toText(b);
    case "=": return compare(a, b) === 0;
    case "<>": return compare(a, b) !== 0;
    case "<": return compare(a, b) < 0;
    case ">": return compare(a, b) > 0;
    case "<=": return compare(a, b) <= 0;
    case ">=": return compare(a, b) >= 0;
    default: {
      const x = toNumber(a); if (isError(x)) return x;
      const y = toNumber(b); if (isError(y)) return y;
      if (node.op === "+") return x + y;
      if (node.op === "-") return x - y;
      if (node.op === "*") return x * y;
      if (node.op === "/") return y === 0 ? ERR["#DIV/0!"] : x / y;
      if (node.op === "^") return Math.pow(x, y);
      throw new Error(`Unknown operator ${node.op}`);
    }
  }
}

function logicalArgs(args, ctx) {
  const out = [];
  for (const a of args) {
    for (const { v, fromRange } of argValues(a, ctx)) {
      if (isError(v)) return v;
      if (v === BLANK) continue;
      if (typeof v === "string") {
        if (fromRange) continue;
        const b = toBool(v);
        if (isError(b)) return b;
        out.push(b);
        continue;
      }
      out.push(typeof v === "boolean" ? v : v !== 0);
    }
  }
  return out.length ? out : ERR["#VALUE!"];
}

function numbersOf(args, ctx) {
  const out = [];
  for (const a of args) {
    for (const { v, fromRange } of argValues(a, ctx)) {
      if (isError(v)) return v;
      if (fromRange) { if (typeof v === "number") out.push(v); continue; }
      if (v === BLANK) continue;
      const n = toNumber(v);
      if (isError(n)) return n;
      out.push(n);
    }
  }
  return out;
}

function criteria(crit) {
  let op = "=", val = crit;
  if (typeof crit === "string") {
    const m = /^(<>|<=|>=|=|<|>)?(.*)$/s.exec(crit);
    op = m[1] ?? "="; val = m[2];
    const n = Number(val);
    if (val.trim() !== "" && Number.isFinite(n)) val = n;
  }
  return v => {
    if (typeof val === "string" && (op === "=" || op === "<>")) {
      const re = new RegExp(`^${val.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "i");
      const hit = val === "" ? v === BLANK || v === "" : typeof v === "string" && re.test(v);
      return op === "=" ? hit : !hit;
    }
    if (v === BLANK || typeof v !== typeof val) return op === "<>";
    const c = compare(v, val);
    return op === "=" ? c === 0 : op === "<>" ? c !== 0 : op === "<" ? c < 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : c >= 0;
  };
}

function call(node, ctx) {
  const { name, args } = node;
  const arg = i => (i < args.length ? evaluate(args[i], ctx) : BLANK);
  switch (name) {
    case "IF": {
      const c = toBool(arg(0));
      if (isError(c)) return c;
      if (c) return args.length > 1 ? valueOrRef(args[1], ctx) : true;
      return args.length > 2 ? valueOrRef(args[2], ctx) : false;
    }
    case "AND": { const l = logicalArgs(args, ctx); return isError(l) ? l : l.every(Boolean); }
    case "OR": { const l = logicalArgs(args, ctx); return isError(l) ? l : l.some(Boolean); }
    case "NOT": { const b = toBool(arg(0)); return isError(b) ? b : !b; }
    case "ISNA": { const v = arg(0); return isError(v) && v.code === "#N/A"; }
    case "SUM": { const n = numbersOf(args, ctx); return isError(n) ? n : n.reduce((s, x) => s + x, 0); }
    case "MAX": { const n = numbersOf(args, ctx); return isError(n) ? n : n.length ? Math.max(...n) : 0; }
    case "ROUND": case "ROUNDUP": case "ROUNDDOWN": {
      const x = toNumber(arg(0)); if (isError(x)) return x;
      const d = toNumber(arg(1)); if (isError(d)) return d;
      return roundWith(x, Math.trunc(d), name === "ROUNDUP" ? "up" : name === "ROUNDDOWN" ? "down" : "half");
    }
    case "TODAY": return ctx.today ?? todaySerial();
    case "COUNTIF": {
      const rg = evalNode(args[0], ctx);
      if (!rg?.range) return ERR["#VALUE!"];
      const test = criteria(arg(1));
      let n = 0;
      for (const v of rangeValues(rg, ctx)) if (test(v)) n++;
      return n;
    }
    case "VLOOKUP": {
      const key = arg(0);
      if (isError(key)) return key;
      const rg = evalNode(args[1], ctx);
      if (isError(rg)) return rg;
      if (!rg?.range) return ERR["#N/A"];
      const col = toNumber(arg(2));
      if (isError(col)) return col;
      const k = Math.trunc(col);
      if (k < 1) return ERR["#VALUE!"];
      const exact = args.length > 3 && !toBool(arg(3));
      let hit = -1;
      for (let r = rg.r1; r <= rg.r2; r++) {
        const v = ctx.cell(rg.sheet, r, rg.c1);
        if (exact) {
          if (sameValue(v, key === BLANK ? 0 : key)) { hit = r; break; }
        } else if (v !== BLANK && rank(v) === rank(key)) {
          if (compare(v, key) <= 0) hit = r; else break;
        }
      }
      // Excel looks the value up before it checks the column: a missing
      // value is #N/A even when the column is out of range (#REF!).
      if (hit < 0) return ERR["#N/A"];
      if (k > rg.c2 - rg.c1 + 1) return ERR["#REF!"];
      // An empty result stays empty: it shows as 0 only as a cell's
      // whole value, and joins text as "" — Excel's VLOOKUP(...)&"" trick.
      return ctx.cell(rg.sheet, hit, rg.c1 + k - 1);
    }
    case "INDEX": {
      const ref = indexRef(node, ctx);
      if (isError(ref)) return ref;
      return ctx.cell(ref.sheet, ref.r1, ref.c1);
    }
    default:
      throw new Error(`The Portalp engine does not support ${name}()`);
  }
}

/** IF can hand back a reference rather than a value; keep it as one so
 *  a caller asking for a reference (the picture rules) gets it. */
function valueOrRef(node, ctx) {
  return evalNode(node, ctx);
}

function indexRef(node, ctx) {
  const rg = evalNode(node.args[0], ctx);
  if (!rg?.range) return ERR["#REF!"];
  const row = node.args.length > 1 ? toNumber(evaluate(node.args[1], ctx)) : 1;
  const col = node.args.length > 2 ? toNumber(evaluate(node.args[2], ctx)) : 1;
  if (isError(row)) return row;
  if (isError(col)) return col;
  const r = rg.r1 + Math.max(1, Math.trunc(row)) - 1;
  const c = rg.c1 + Math.max(1, Math.trunc(col)) - 1;
  if (r > rg.r2 || c > rg.c2) return ERR["#REF!"];
  return { range: true, sheet: rg.sheet, r1: r, c1: c, r2: r, c2: c };
}

/**
 * Resolve a formula to the cell or range it points at — what Excel's
 * camera pictures show. Follows IF and INDEX down to a reference.
 */
export function resolveRef(node, ctx) {
  switch (node.t) {
    case "ref": return { sheet: node.sheet ?? ctx.sheet, r1: node.r, c1: node.c, r2: node.r, c2: node.c };
    case "range": return { sheet: node.sheet ?? ctx.sheet, r1: node.r1, c1: node.c1, r2: node.r2, c2: node.c2 };
    case "name": { const f = ctx.name(node.v); return f ? resolveRef(f, ctx) : null; }
    case "fn":
      if (node.name === "IF") {
        const c = toBool(evaluate(node.args[0], ctx));
        if (isError(c)) return null;
        const branch = c ? node.args[1] : node.args[2];
        return branch ? resolveRef(branch, ctx) : null;
      }
      if (node.name === "INDEX") {
        const r = indexRef(node, ctx);
        return isError(r) ? null : r;
      }
      return null;
    default: return null;
  }
}

export { todaySerial };
