import { BLANK, isError, generalText } from "./formula";

// ─────────────────────────────────────────────────────────────────
// Values as Excel shows them
// ─────────────────────────────────────────────────────────────────
// Only the number formats the Portalp pages use: General, 0, 0.0,
// 0.00, percentages, euro amounts, dates and text. Dates follow the
// Irish short form (Excel's built-in date format follows the machine's
// locale).
// ─────────────────────────────────────────────────────────────────

const group = (n, decimals) =>
  n.toLocaleString("en-IE", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

const EPOCH = Date.UTC(1899, 11, 30);

function dateText(serial, short) {
  const d = new Date(EPOCH + Math.round(serial * 86400000));
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yy = short ? String(d.getUTCFullYear()).slice(2) : d.getUTCFullYear();
  return `${dd}/${mm}/${yy}`;
}

/** General: up to ten significant figures, as a normal-width cell shows. */
function general(n) {
  if (Number.isInteger(n)) return String(n);
  const s = Number(n.toPrecision(10)).toString();
  return s.includes("e") ? generalText(n) : s;
}

export function formatValue(v, fmt) {
  if (v === BLANK || v == null || v === "") return "";
  if (isError(v)) return v.code;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v !== "number") return String(v);
  if (!fmt || fmt === "General" || fmt === "@") return general(v);
  const f = fmt.replace(/\\/g, "");
  if (/^0\.00%$/.test(f)) return `${(v * 100).toFixed(2)}%`;
  if (/^0%$/.test(f)) return `${Math.round(v * 100)}%`;
  if (/€/.test(f)) {
    const decimals = /0\.00/.test(f) ? 2 : 0;
    return `${group(v, decimals)} €`;
  }
  if (/^(mm-dd-yy|dd\/mm\/yy;@|dd\/mm\/yyyy|d\/m\/yyyy)$/.test(f)) return dateText(v, f.startsWith("dd/mm/yy;"));
  const m = /^#?,?#*0(?:\.(0+))?$/.exec(f);
  if (m) {
    const decimals = m[1]?.length ?? 0;
    return f.includes(",") ? group(v, decimals) : v.toFixed(decimals);
  }
  return general(v);
}
