import { Calculation, CONTROLS, splitRef, formulaOf, savedValue, BLANK } from "./engine";
import { parseCell, addr, colLetters, colNumber, compare, isError } from "./formula";
import { formatValue } from "./format";
import LAYOUT from "../../../public/portalp/layout.json";

// ─────────────────────────────────────────────────────────────────
// The Données sheet, as steps on a screen
// ─────────────────────────────────────────────────────────────────
// Every field here is a cell the workbook already reads: the boxes on
// the Données sheet, the dropdowns that write their choice into the
// hidden sheets, the quantity overrides beside each part. The words on
// screen are the workbook's own labels, worked out per job — a label
// the workbook leaves empty means the question does not apply yet, and
// the field stays greyed (as the box does in Excel) under its name.
//
// The guidance is the workbook's too: each label is paired with a flag
// cell that holds the label's text when that question is the next one
// to answer (Excel paints the label semi-red then). The screen shows
// the same: `next` is set exactly when Excel would highlight it.
// ─────────────────────────────────────────────────────────────────

const D = "Données";
const MT = "Matrix text";
const MC = "Matrix calcul";
const key = (sheet, a) => `${sheet}!${a}`;

/** A field: the input cell, its label cell and its "next" flag cell. */
const f = (id, kind, input, label, flag, more = {}) => ({ id, kind, input, label, flag, ...more });

const STEPS = [
  {
    id: "job", title: "Job",
    fields: [
      f("customer", "text", key(D, "D3"), key(D, "A3"), key(D, "M3"), { required: true }),
      f("reference", "text", key(D, "D4"), key(D, "A4"), key(D, "M4"), { required: true }),
      f("productionDate", "text", key(D, "AQ4"), key(D, "AJ4"), null),
      f("issuer", "text", key(D, "AV4"), key(D, "AV3"), null),
    ],
  },
  {
    // The supply type and door count sit with the door: the price list
    // and the price follow them, and the door questions open after them.
    id: "door", title: "Door",
    fields: [
      f("supply", "select", key(MT, "E2"), key(D, "N3"), key(D, "W3")),
      f("doorsTotal", "number", key(D, "AG3"), key(D, "X3"), key(D, "AI3")),
      f("doorsHere", "number", key(D, "AG4"), key(D, "X4"), key(D, "AI4")),
      f("model", "select", key(MT, "E7"), key(D, "A8"), key(D, "J8")),
      f("operator", "select", key(MT, "I35"), key(D, "K8"), key(D, "V8")),
      f("range", "select", key(MT, "E16"), key(D, "A9"), key(D, "J9")),
      f("type", "select", key(MT, "E22"), key(D, "A10"), key(D, "J10")),
      f("finish", "select", key(MT, "E27"), key(D, "A11"), key(D, "J11")),
      f("ral", "number", key(D, "C12"), key(D, "A12"), key(D, "J12")),
      f("solution", "select", key(MT, "E33"), key(D, "A13"), key(D, "J13")),
      f("drawing", "select", key(MC, "A33"), key(D, "A14"), key(D, "J14")),
      f("closure", "select", key(MT, "E38"), key(D, "A15"), key(D, "J15")),
      f("definition", "select", key(MT, "E43"), key(D, "A16"), key(D, "J16")),
      f("casing", "select", key(MT, "E49"), key(D, "A17"), key(D, "J17")),
      f("casingOption", "select", key(MT, "E56"), key(D, "A18"), key(D, "J18"), { fallbackLabel: "Casing option:" }),
      f("infill", "select", key(MC, "B74"), key(D, "A19"), key(D, "J19")),
      f("infillRef", "text", key(D, "C20"), key(D, "A20"), key(D, "J20")),
      f("infillWeight", "number", key(D, "E21"), key(D, "A21"), key(D, "J21")),
      f("infillOption", "select", key(MT, "E63"), key(D, "A22"), key(D, "J22")),
      f("purchaseOption", "checkbox", key(D, "E26"), key(D, "A26"), null),
    ],
  },
  {
    id: "dimensions", title: "Dimensions",
    fields: [
      f("opening", "number", key(D, "Q11"), key(D, "L11"), key(D, "T11"), { min: key(D, "U11"), max: key(D, "W11"), unit: "mm" }),
      f("passage", "number", key(D, "Q12"), key(D, "L12"), key(D, "T12"), { min: key(D, "U12"), max: key(D, "W12"), unit: "mm" }),
      f("height", "number", key(D, "Q13"), key(D, "L13"), key(D, "T13"), { unit: "mm" }),
      f("gap", "number", key(D, "AA10"), key(D, "Y10"), key(D, "AB10"), { unit: "mm" }),
      f("casingLength", "number", key(D, "W18"), key(D, "L18"), key(D, "Z18"), { unit: "mm" }),
      f("coverParts", "number", key(D, "X20"), key(D, "L20"), null),
      f("coverL1", "number", key(D, "O21"), key(D, "M21"), key(D, "O22"), { unit: "mm" }),
      f("coverL2", "number", key(D, "S21"), key(D, "Q21"), key(D, "S22"), { unit: "mm" }),
      f("coverL3", "number", key(D, "W21"), key(D, "U21"), key(D, "W22"), { unit: "mm" }),
      f("midRailSlide", "number", key(D, "AK17"), key(D, "AA17"), null),
      f("midRailSide", "number", key(D, "AK18"), key(D, "AA18"), null),
      f("bottomRail1", "number", key(D, "AK19"), key(D, "AA19"), key(D, "AM19"), { unit: "mm" }),
      f("bottomRail2", "number", key(D, "AK20"), key(D, "AA20"), key(D, "AM20"), { unit: "mm" }),
    ],
    info: [
      [key(D, "L15"), key(D, "W15")], [key(D, "L16"), key(D, "W16")], [key(D, "L17"), null],
      [key(D, "L19"), key(D, "W19")], [key(D, "AC14"), key(D, "AV14")], [key(D, "AZ14"), key(D, "BO14")],
    ],
  },
  {
    id: "locks", title: "Guides & locks",
    fields: [
      f("guide", "select", key(MT, "R2"), key(D, "AN16"), key(D, "BB16")),
      f("mechLock", "select", key(MT, "T2"), key(D, "AN17"), null),
      f("mechLockQty", "number", key(D, "AZ18"), key(D, "AX18"), key(D, "BB18")),
      f("unlocking", "number", key(D, "AU18"), key(D, "AN18"), null),
      f("keyContact", "number", key(D, "AU19"), key(D, "AN19"), null),
      f("lockAssembly", "select", key(MT, "E69"), key(D, "AN20"), key(D, "AX20")),
      f("dlcHandles", "select", key(MT, "E74"), key(D, "AN23"), null),
    ],
  },
  { id: "devices", title: "Control devices", parts: { title: key(D, "A33"), rows: [35, 67], groups: ["A35", "S35", "AK35", "BC35"] } },
  { id: "frames", title: "Frames", parts: { title: key(D, "A72"), rows: [74, 96], groups: ["A74", "S74", "AK74", "AK80", "AK87"] } },
  { id: "detections", title: "Detections & securities", parts: { title: key(D, "A99"), rows: [99, 114], groups: [] } },
  { id: "extras", title: "Extra material", extras: { rows: [119, 128] } },
  {
    id: "costs", title: "Costs & price",
    fields: [
      f("infillPrice", "money", key(D, "E23"), key(D, "A23"), key(D, "J23")),
      f("paintCost", "money", key(D, "E24"), key(D, "A24"), key(D, "J24")),
      f("extraCost", "money", key(D, "E25"), key(D, "A25"), key(D, "J25")),
      f("cutting", "money", key(D, "X29"), key(D, "M29"), null),
      f("transport", "money", key(D, "X30"), key(D, "M30"), null),
      f("other", "money", key(D, "X31"), key(D, "M31"), null),
      f("markup", "percent", key(D, "AX29"), key(D, "AR29"), null),
      f("delivery", "money", key(D, "AX30"), key(D, "AR30"), null),
      f("installation", "money", key(D, "AX31"), key(D, "AR31"), null),
      f("discount", "percent", key(D, "BP1"), key(D, "BL1"), null),
    ],
  },
  {
    id: "documents", title: "Documents",
    fields: [
      f("contactName", "text", key("Final Offer", "P5"), key("Final Offer", "M5"), null, { fallbackLabel: "Customer contact:" }),
      f("contactEmail", "text", key("Final Offer", "P6"), key("Final Offer", "M6"), null),
      f("ourName", "text", key("Final Offer", "E6"), null, null, { fallbackLabel: "Your contact, name:" }),
      f("ourEmail", "text", key("Final Offer", "E7"), null, null, { fallbackLabel: "Your contact, e-mail:" }),
      f("ourPhone", "text", key("Final Offer", "E8"), null, null, { fallbackLabel: "Your contact, tel:" }),
      f("deliveryTime", "text", key("Final Offer", "F73"), key("Final Offer", "B73"), null),
      f("paymentTerms", "text", key("Final Offer", "G74"), key("Final Offer", "B74"), null),
      f("simContactName", "text", key("Simulation", "P5"), null, null, { fallbackLabel: "Simulation, contact:" }),
      f("simContactEmail", "text", key("Simulation", "P6"), null, null, { fallbackLabel: "Simulation, e-mail:" }),
      f("frameComment", "text", key("FRAME", "T18"), key("FRAME", "M18"), null),
      f("frameComment2", "text", key("FRAME", "T114"), null, null, { fallbackLabel: "Frame, second comment:" }),
      f("headerComment1", "text", key("HEADER", "U7"), key("HEADER", "P7"), null, { prefix: "DIVA RS FLEX header" }),
      f("headerComment2", "text", key("HEADER", "U72"), key("HEADER", "P72"), null, { prefix: "LEANA header" }),
      f("headerComment3", "text", key("HEADER", "U154"), key("HEADER", "P154"), null, { prefix: "TINA header" }),
    ],
  },
];

// ─── Parts: found in the formulas, not typed out ─────────────────
// A part line is a code, its description four columns to the right,
// and a quantity. Where the workbook works the quantity out, it sits in
// a "default" cell with an override beside it and the final figure
// after: IF(code="","",IF(AND(default<>"",override=""),default,…)).
// Where it does not, the quantity is typed straight in.

const BLOCKS = [
  { code: "A", qty: ["P", "Q"] },
  { code: "S", qty: ["AH", "AI"] },
  { code: "AK", qty: ["AZ", "BA"] },
  { code: "BC", qty: ["BR", "BS"] },
];

// The cells the workbook's reset button clears: its own list of what a
// person types. Parts quantities are the ones from row 35 down.
const RESET = [
  "D3", "D4", "AG3", "AG4", "C12", "Q11:Q13", "AA10", "W18", "X20", "O21", "S21", "W21", "AK17:AK20", "AU18:AU19",
  "AZ18", "X29:X31", "AX29:AX31", "C20", "E21:E26", "AU22",
  "P36", "Q37", "P38:P39", "Q40:Q41", "P42:P44", "Q45:Q55", "P56:P57", "Q58:Q64", "P65:P66", "Q67",
  "AH36", "AI37", "AH38:AH39", "AI40", "AH41:AH42", "AI43:AI60", "AH61", "AH62", "AI63",
  "AZ36:AZ38", "BA39:BA51",
  "BR36:BR43", "BS44:BS46", "BR47", "BS48:BS52", "BR53:BR54", "BS55:BS56", "BR57", "BS58:BS64", "BR65", "BS66:BS67",
  "P81:P90", "AH80:AH94", "AZ82:AZ85", "BA89:BA95", "AZ96",
  "Q101:Q109", "AH101:AH104", "AI105:AI113", "BA101:BA111", "AZ112:AZ114",
  "J119:AN128",
];

function expand(ref) {
  const [a, b] = ref.split(":");
  const p = parseCell(a), q = parseCell(b ?? a);
  const out = [];
  for (let r = p.r; r <= q.r; r++) for (let c = p.c; c <= q.c; c++) out.push(addr(r, c));
  return out;
}
const RESET_CELLS = new Set(RESET.flatMap(expand));

const PATTERN = /^IF\(([A-Z]+\d+)="","",IF\(AND\(([A-Z]+\d+)<>"",([A-Z]+\d+)=""\),\2,/;
const PATTERN_NO_CODE = /^IF\(AND\(([A-Z]+\d+)<>"",([A-Z]+\d+)=""\),\1,/;

function partLines() {
  const lines = [];
  for (let r = 35; r <= 114; r++) {
    for (const b of BLOCKS) {
      const code = `${b.code}${r}`;
      const name = `${colLetters(colNumber(b.code) + 4)}${r}`;
      let line = null;
      for (const q of b.qty) {
        const a = `${q}${r}`;
        const fx = formulaOf(D, a);
        const m = fx && (PATTERN.exec(fx) ?? PATTERN_NO_CODE.exec(fx));
        if (m) {
          const [def, over] = m.length === 4 ? [m[2], m[3]] : [m[1], m[2]];
          line = { row: r, code, name, def, input: over, final: a };
          break;
        }
      }
      if (!line) {
        const typed = b.qty.map(q => `${q}${r}`).find(a => RESET_CELLS.has(a) && !formulaOf(D, a));
        if (typed) line = { row: r, code, name, input: typed, final: typed };
      }
      if (line) lines.push(line);
    }
  }
  return lines;
}
const PART_LINES = partLines();

const EXTRAS = { article: "J", designation: "O", qty: "AI", price: "AK", discount: "AN", total: "AP" };

/** Every input the portal can send: field cells, part quantities, extras. */
export const INPUT_KEYS = [
  ...STEPS.flatMap(s => (s.fields ?? []).map(x => x.input)),
  ...PART_LINES.map(l => key(D, l.input)),
  ...Array.from({ length: 10 }, (_, i) => 119 + i).flatMap(r =>
    ["article", "designation", "qty", "price", "discount"].map(k => key(D, `${EXTRAS[k]}${r}`))),
];

/**
 * A new job: what the reset button leaves. Cells it clears start empty;
 * the rest (the Portalp discount, the offer's contact and terms) keep
 * the workbook's own values.
 */
export function blankInputs() {
  const out = {};
  for (const k of INPUT_KEYS) {
    const [sheet, a] = [k.slice(0, k.lastIndexOf("!")), k.slice(k.lastIndexOf("!") + 1)];
    const cleared = (sheet === D && RESET_CELLS.has(a))
      || sheet === MT || (sheet === MC && (a === "A33" || a === "B74"))
      || (sheet === "Final Offer" && ["P5", "P6", "G72", "G73"].includes(a))
      || (sheet === "Simulation" && ["P5", "P6"].includes(a))
      || (sheet === "FRAME" && ["T18", "T114"].includes(a))
      || (sheet === "HEADER" && ["U7", "U72", "U154"].includes(a))
      || (sheet === D && ["AQ4", "AV4"].includes(a));      // job details, not the workbook's
    const v = savedValue(sheet, a);
    out[k] = cleared || v == null ? "" : v;
  }
  return out;
}

// Which inputs hold text: those are kept exactly as typed (a phone
// number keeps its leading 0). Everything else is read as Excel reads a
// General cell — a number when it looks like one.
const TEXT_KEYS = new Set([
  ...STEPS.flatMap(s => (s.fields ?? []).filter(x => x.kind === "text").map(x => x.input)),
  ...Array.from({ length: 10 }, (_, i) => 119 + i).flatMap(r => [key(D, `J${r}`), key(D, `O${r}`)]),
]);

/** What a person typed, as Excel would store it. */
export function cleanInputs(raw = {}) {
  const out = blankInputs();
  for (const k of INPUT_KEYS) {
    if (!(k in raw)) continue;
    let v = raw[k];
    if (v === null || v === undefined) v = "";
    if (typeof v === "string") {
      const t = TEXT_KEYS.has(k) ? v : v.trim();
      v = !TEXT_KEYS.has(k) && t !== "" && Number.isFinite(Number(t)) ? Number(t) : t;
    }
    if (typeof v !== "number" && typeof v !== "string" && typeof v !== "boolean") v = "";
    out[k] = v;
  }
  // Language and offer layout: English, as the team uses it.
  out[key(D, "BB1")] = 1;
  out[key("Final Offer", "X1")] = 1;
  return out;
}

// ─── Building the screen ─────────────────────────────────────────

// What each question is called while it does not apply yet (its label
// in the workbook is blank then). The workbook's own words, English.
const NAMES = {
  customer: "Customer", reference: "Reference", supply: "Type", doorsTotal: "Total quantity of doors",
  doorsHere: "Quantity on these documents", productionDate: "Production date", issuer: "Issuer",
  model: "Model", operator: "Operator type", range: "Range", type: "Type", finish: "Finish", ral: "Ref",
  solution: "Solution", drawing: "Drawing", closure: "Closure", definition: "Definition", casing: "Casing",
  casingOption: "Casing option", infill: "Door Infill", infillRef: "Ref", infillWeight: "Infill kg/m²",
  infillOption: "Glazing seal", purchaseOption: "Wooden desk",
  opening: "Structural opening", passage: "Passage", height: "Height", gap: "Gap", casingLength: "Custom length",
  coverParts: "Extra cover part", coverL1: "L1", coverL2: "L2", coverL3: "L3",
  midRailSlide: "Quantity of mid rail/Slide", midRailSide: "Quantity of mid rail/Side screen",
  bottomRail1: "Bottom Frame/Bottom Mid rail N°1", bottomRail2: "Bottom Frame/Bottom mid rail N°2",
  guide: "Type of guide", mechLock: "Mech.Lock", mechLockQty: "Qty", unlocking: "Unlocking / Jamb",
  keyContact: "Key Contact / Jamb", lockAssembly: "Locks installation", dlcHandles: "DLC Clean Handles",
  infillPrice: "INFILL PRICE/m²", paintCost: "Paint cost/door", extraCost: "Transport cost",
  cutting: "Cutting & Assembling cost / Door", transport: "transportation cost / Door",
  other: "Other costs (drawings, travels..)", markup: "Mark Up %", delivery: "Site delivery/1 door",
  installation: "Installation/1 door", discount: "Discount",
};

const text = v => (v === BLANK || v == null || isError(v) ? "" : String(v)).trim();

function controlFor(input) {
  return CONTROLS.find(c => {
    if (!c.link) return false;
    const { sheet, a } = splitRef(c.link, c.sheet === "Données" ? D : c.sheet);
    return key(sheet, a) === input;
  });
}

function optionsOf(calc, control) {
  if (!control?.range) return [];
  const [first, last] = control.range.split(":");
  const { sheet, a } = splitRef(first, D);
  const end = splitRef(last ?? first, sheet).a;
  const opts = [];
  expand(`${a}:${end}`).forEach((cell, i) => {
    const v = calc.get(sheet, cell);
    const label = text(v === BLANK || isError(v) ? "" : String(v));
    if (label) opts.push({ value: i + 1, label });
  });
  return opts;
}

const at = (calc, k) => {
  if (!k) return BLANK;
  const i = k.lastIndexOf("!");
  return calc.get(k.slice(0, i), k.slice(i + 1));
};

function field(calc, def) {
  const label = def.label ? text(at(calc, def.label)).replace(/[:\s]+$/, "") : "";
  const shown = label || (!def.label && def.fallbackLabel?.replace(/:$/, "")) || "";
  const value = at(calc, def.input);
  const out = {
    id: def.id, kind: def.kind, key: def.input,
    label: def.prefix ? `${def.prefix}: ${shown}` : shown,
    value: value === BLANK ? "" : isError(value) ? "" : value,
  };
  if (def.kind === "select") {
    out.options = optionsOf(calc, controlFor(def.input));
    if (!label && def.fallbackLabel && out.options.length) out.label = def.fallbackLabel.replace(/:$/, "");
    if (!out.options.length) out.inactive = true;
  }
  // A label the workbook leaves empty: the question does not apply yet
  // (or not to this door). It stays on screen, greyed, under its name.
  if (def.label && !label && !def.fallbackLabel) out.inactive = true;
  if (out.inactive && !out.label) out.label = NAMES[def.id] ?? def.id;
  // Excel paints the label when its flag holds the label's own text.
  if (def.flag && label) {
    const flag = at(calc, def.flag);
    out.next = compare(at(calc, def.label), flag) === 0;
  }
  if (def.min) { const v = at(calc, def.min); if (typeof v === "number") out.min = v; }
  if (def.max) { const v = at(calc, def.max); if (typeof v === "number") out.max = v; }
  if (def.unit) out.unit = def.unit;
  if (def.required) out.required = true;
  return out;
}

function parts(calc, spec) {
  const [r1, r2] = spec.rows;
  const lines = [];
  for (const l of PART_LINES) {
    if (l.row < r1 || l.row > r2) continue;
    const code = text(calc.get(D, l.code));
    if (!code) continue;
    const def = l.def ? calc.get(D, l.def) : BLANK;
    const fin = calc.get(D, l.final);
    lines.push({
      key: key(D, l.input), code, name: text(calc.get(D, l.name)),
      block: l.code.replace(/\d+$/, ""), row: l.row,
      default: typeof def === "number" ? def : text(def),
      quantity: typeof fin === "number" ? fin : text(fin),
      override: l.def ? (() => { const o = calc.get(D, l.input); return o === BLANK ? "" : o; })() : undefined,
      typed: !l.def,
    });
  }
  const groups = spec.groups
    .map(a => ({ title: text(calc.get(D, a)), column: a.replace(/\d+/, ""), from: Number(a.replace(/\D+/, "")) }))
    .filter(g => g.title);
  return { title: text(at(calc, spec.title)), lines, groups };
}

function extras(calc, spec) {
  const rows = [];
  for (let r = spec.rows[0]; r <= spec.rows[1]; r++) {
    const cell = k => calc.get(D, `${EXTRAS[k]}${r}`);
    const val = v => (v === BLANK ? "" : v);
    rows.push({
      row: r,
      keys: Object.fromEntries(["article", "designation", "qty", "price", "discount"].map(k => [k, key(D, `${EXTRAS[k]}${r}`)])),
      article: val(cell("article")), designation: val(cell("designation")), qty: val(cell("qty")),
      price: val(cell("price")), discount: val(cell("discount")),
      total: (v => (typeof v === "number" ? v : null))(cell("total")),
    });
  }
  return rows;
}

/** The number format Excel shows a Données cell in. */
function fmtOf(k) {
  const [sheet, a] = [k.slice(0, k.lastIndexOf("!")), k.slice(k.lastIndexOf("!") + 1)];
  return LAYOUT.styles[LAYOUT.sheets[sheet]?.cells?.[a]]?.fmt;
}

const money = (calc, a) => { const v = calc.get(D, a); return typeof v === "number" ? v : null; };

/** The questions, parts and extras, as the workbook has them for a job. */
function stepsOf(calc) {
  return STEPS.map(s => {
    const step = { id: s.id, title: s.title };
    if (s.fields) step.fields = s.fields.map(d => field(calc, d)).filter(x => !x.hidden);
    if (s.info) {
      step.info = s.info
        .map(([l, v]) => ({ label: text(at(calc, l)).replace(/[:\s]+$/, ""), value: v ? formatValue(at(calc, v), fmtOf(v)) : "" }))
        .filter(x => x.label);
    }
    if (s.parts) step.parts = parts(calc, s.parts);
    if (s.extras) step.extras = extras(calc, s.extras);
    step.next = (step.fields ?? []).some(x => x.next);
    return step;
  });
}

// Needed before the documents go out, but not for the door.
const REQUIRED = ["customer", "reference"];
const REQUIRED_KEYS = { customer: key(D, "D3"), reference: key(D, "D4") };

/** The whole screen for one job. */
export function buildForm(inputs, { today } = {}) {
  const clean = cleanInputs(inputs);
  const calc = new Calculation(clean, { today });
  const steps = stepsOf(calc);

  // The customer and reference are needed for the documents, not for
  // the door: nothing in the price reads them. The workbook still paints
  // them first and holds its red there until they are in, so the next
  // door question is also found as if they were filled — and painted too.
  const missing = REQUIRED.filter(id => text(clean[REQUIRED_KEYS[id]]) === "");
  if (missing.length) {
    const filled = { ...clean };
    for (const id of missing) filled[REQUIRED_KEYS[id]] = "-";
    const ahead = stepsOf(new Calculation(filled, { today }));
    steps.forEach((step, i) => {
      (step.fields ?? []).forEach(x => {
        if (REQUIRED.includes(x.id)) return;
        const y = ahead[i].fields?.find(z => z.id === x.id);
        if (y?.next) x.next = true;
      });
      step.next = (step.fields ?? []).some(x => x.next);
    });
  }

  const defects = ["AD22", "AD23", "AD24", "AD25"].map(a => text(calc.get(D, a))).filter(Boolean);
  const status = text(calc.get(D, "L23"));
  const required = steps.flatMap(st => (st.fields ?? []).filter(x => x.required && missing.includes(x.id)).map(x => x.label));
  const price = {
    filling: money(calc, "G29"), painting: money(calc, "G30"),
    portalp: money(calc, "AM29"), mfCosts: money(calc, "AM30"), purchase: money(calc, "AM31"),
    netMargin: money(calc, "BF29"), total: money(calc, "AT32"),
    labels: Object.fromEntries([["portalp", "AD29"], ["mfCosts", "AD30"], ["purchase", "AD31"], ["netMargin", "BB29"], ["total", "AD32"], ["filling", "A29"], ["painting", "A30"]]
      .map(([k, a]) => [k, text(calc.get(D, a)).replace(/[:\s]+$/, "")])),
  };
  // The model as picked, with leaves: "RS · Double".
  const pick = id => {
    const x = steps.find(s => s.id === "door").fields.find(y => y.id === id);
    return x?.options?.find(o => o.value === x.value)?.label ?? "";
  };
  const summary = {
    model: [pick("model"), pick("type")].filter(Boolean).join(" · ") || null,
    doors: typeof calc.get(D, "AG4") === "number" ? calc.get(D, "AG4") : null,
    customer: text(calc.get(D, "D3")), reference: text(calc.get(D, "D4")),
  };
  return { steps, status, defects, price, summary, missing: required, calc };
}

export { STEPS, PART_LINES };
