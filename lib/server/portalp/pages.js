import LAYOUT from "../../../public/portalp/layout.json";
import { BLANK, parseCell, addr, compare, isError } from "./formula";
import { formatValue } from "./format";

// ─────────────────────────────────────────────────────────────────
// The workbook's pages, filled in for one job
// ─────────────────────────────────────────────────────────────────
// The layout (public/portalp/layout.json) says how each page looks;
// this works out what goes in it for a job: every cell's value as Excel
// would show it (its number format applied), the conditional formats
// that hold for it, which header blocks the job carries, and where each
// smart picture is pointing — the drawing Excel would show in it.
// ─────────────────────────────────────────────────────────────────

function bounds(ref) {
  const [a, b] = ref.split(":");
  const p = parseCell(a), q = parseCell(b ?? a);
  return { r1: Math.min(p.r, q.r), c1: Math.min(p.c, q.c), r2: Math.max(p.r, q.r), c2: Math.max(p.c, q.c) };
}

const inside = (r, c, b) => r >= b.r1 && r <= b.r2 && c >= b.c1 && c <= b.c2;

/** The cells a sheet has anything in: a value, a formula or a style. */
function cellsOf(sheet) {
  const s = LAYOUT.sheets[sheet];
  return Object.keys(s.cells ?? {});
}

/** A conditional format's comparison value, worked out for one cell. */
function ruleValue(calc, sheet, formula) {
  if (formula === '""') return "";
  return calc.formula(formula, sheet);
}

function cfFor(calc, sheet, page) {
  const out = {};
  for (const block of LAYOUT.sheets[sheet].cf ?? []) {
    const cells = [];
    for (const ref of block.ranges) {
      const b = bounds(ref);
      for (let r = Math.max(b.r1, page.r1); r <= Math.min(b.r2, page.r2); r++) {
        for (let c = Math.max(b.c1, page.c1); c <= Math.min(b.c2, page.c2); c++) cells.push([r, c]);
      }
    }
    if (!cells.length) continue;
    // Most rules compare with a constant or an absolute cell, so one value
    // serves the whole range. A plain relative reference ("T99" on V99)
    // moves with each cell, measured from the range's top-left corner.
    const origin = bounds(block.ranges[0]);
    const values = block.rules.map(rule => {
      const rel = /^(\$?)([A-Z]{1,3})(\$?)(\d+)$/.exec(rule.f);
      if (rel && !(rel[1] && rel[3])) {
        const at = parseCell(`${rel[2]}${rel[4]}`);
        return { rel: true, dr: rel[3] ? null : at.r - origin.r1, dc: rel[1] ? null : at.c - origin.c1, r: at.r, c: at.c };
      }
      try { return ruleValue(calc, sheet, rule.f); } catch { return null; }
    });
    for (const [r, c] of cells) {
      const v = calc.cell(sheet, r, c);
      const applied = [];
      block.rules.forEach((rule, i) => {
        if (applied.stopped) return;
        let target = values[i];
        if (target && target.rel) {
          target = calc.cell(sheet, target.dr === null ? target.r : r + target.dr, target.dc === null ? target.c : c + target.dc);
        }
        if (target === null || isError(target)) return;
        const left = v === BLANK ? "" : v;
        const right = target === BLANK ? "" : target;
        const eq = compare(left, right) === 0;
        if ((rule.op === "equal" && eq) || (rule.op === "notEqual" && !eq)) {
          applied.push(rule.style);
          if (rule.stop) applied.stopped = true;
        }
      });
      if (applied.length) {
        const a = addr(r, c);
        out[a] = [...(out[a] ?? []), ...applied];
      }
    }
  }
  return out;
}

/** Every page the job carries, with what goes in each cell. */
export function buildPages(calc) {
  const pages = [];
  for (const [sheet, s] of Object.entries(LAYOUT.sheets)) {
    if (!s.pages) continue;
    for (const [name, range, trigger] of s.pages) {
      if (sheet === "Données") continue;
      if (trigger) {
        const t = calc.get(sheet, trigger);
        if (t === BLANK || t === "" || t === 0) continue;
      }
      const b = bounds(range);
      const values = {};
      const fmt = a => LAYOUT.styles[s.cells?.[a]]?.fmt;
      const seen = new Set(cellsOf(sheet));
      for (const a of seen) {
        const { r, c } = parseCell(a);
        if (!inside(r, c, b)) continue;
        const t = formatValue(calc.get(sheet, a), fmt(a));
        if (t) values[a] = t;
      }
      const cameras = {};
      for (const d of s.drawings) {
        if (!d.camera || d.camera in cameras) continue;
        cameras[d.camera] = calc.pictureTarget(d.camera, sheet);
      }
      pages.push({ sheet, name, range, values, cf: cfFor(calc, sheet, b), cameras });
    }
  }
  return pages;
}
