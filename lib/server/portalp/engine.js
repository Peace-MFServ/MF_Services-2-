import WORKBOOK from "./workbook.json";
import { parse, evaluate, resolveRef, BLANK, errorOf, parseCell, addr } from "./formula";

// ─────────────────────────────────────────────────────────────────
// The Portalp workbook, running on the server
// ─────────────────────────────────────────────────────────────────
// Holds the workbook as extracted by scripts/portalp/extract_workbook.py
// — every constant, every formula, the picture rules — and calculates it
// for a set of inputs: the cells a person fills in on the Données sheet
// and the dropdowns that write to the hidden sheets. Cells are worked
// out only when something asks for them, each once per calculation.
//
// The price lists live inside the workbook, so this module is server
// code only: nothing here may be imported by a component.
// ─────────────────────────────────────────────────────────────────

const sheets = new Map();
for (const s of WORKBOOK.sheets) {
  sheets.set(s.name, { name: s.name, state: s.state, values: s.values, formulas: s.formulas, parsed: new Map() });
}

const parsedNames = new Map();

export const CONTROLS = WORKBOOK.controls;
export const SHEET_NAMES = [...sheets.keys()];

function parsedName(n) {
  if (!(n in WORKBOOK.names)) return null;
  if (!parsedNames.has(n)) parsedNames.set(n, parse(WORKBOOK.names[n].replace(/^=/, "")));
  return parsedNames.get(n);
}

/** A key for an input or a cell: "Données!Q11". */
export const cellKey = (sheet, a) => `${sheet}!${a}`;

/** Split "'Matrix text'!E7" or "E7" (on `sheet`) into sheet and address. */
export function splitRef(ref, sheet) {
  const m = /^(?:'?(.+?)'?!)?\$?([A-Z]{1,3})\$?(\d+)$/.exec(ref.replace(/\$/g, ""));
  if (!m) throw new Error(`Bad reference ${ref}`);
  return { sheet: m[1] ?? sheet, a: `${m[2]}${m[3]}` };
}

/**
 * One calculation of the workbook. `inputs` maps "Sheet!A1" to what a
 * person typed or picked; anything not given keeps the workbook's own
 * value — which for the input cells means the saved job, so callers
 * pass every input, blank ones as "".
 */
export class Calculation {
  constructor(inputs = {}, { today } = {}) {
    this.inputs = inputs;
    this.memo = new Map();
    this.busy = new Set();
    this.today = today;
  }

  get(sheetName, a) {
    const { r, c } = parseCell(a);
    return this.cell(sheetName, r, c);
  }

  cell(sheetName, r, c) {
    const a = addr(r, c);
    const key = `${sheetName}!${a}`;
    if (key in this.inputs) {
      const v = this.inputs[key];
      return v === "" || v == null ? BLANK : v;
    }
    if (this.memo.has(key)) return this.memo.get(key);
    const sheet = sheets.get(sheetName);
    if (!sheet) return errorOf("#REF!");
    const f = sheet.formulas[a];
    if (f == null) {
      const v = sheet.values[a];
      return v == null ? BLANK : v;
    }
    if (this.busy.has(key)) return errorOf("#CIRC!");   // a loop: Excel would refuse it too
    this.busy.add(key);
    let ast = sheet.parsed.get(a);
    if (!ast) { ast = parse(f); sheet.parsed.set(a, ast); }
    // A formula that lands on an empty cell shows 0, as in Excel.
    let v = evaluate(ast, this.ctx(sheetName));
    if (v === BLANK) v = 0;
    this.busy.delete(key);
    this.memo.set(key, v);
    return v;
  }

  ctx(sheetName) {
    return {
      sheet: sheetName,
      today: this.today,
      cell: (s, r, c) => this.cell(s, r, c),
      name: n => parsedName(n),
    };
  }

  /** The cell or range a named picture rule points at, e.g. "JAMB". */
  pictureTarget(name, onSheet) {
    const f = parsedName(name);
    if (!f) return null;
    return resolveRef(f, this.ctx(onSheet));
  }

  /** Evaluate a free formula, as written in a conditional format. */
  formula(src, onSheet) {
    return evaluate(parse(src), this.ctx(onSheet));
  }
}

/** Every formula cell, for the exact-match test. */
export function* formulaCells() {
  for (const s of sheets.values()) for (const a of Object.keys(s.formulas)) yield [s.name, a];
}

/** A constant typed into the workbook (an input's saved value). */
export function savedValue(sheetName, a) {
  const s = sheets.get(sheetName);
  if (!s) return undefined;
  return s.values[a];
}

export function formulaOf(sheetName, a) {
  return sheets.get(sheetName)?.formulas[a];
}

export { BLANK };
