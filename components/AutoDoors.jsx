'use client'
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { UI, FONT, fieldStyle, cardStyle } from "../lib/theme";
import { useAuth } from "./AuthProvider";
import { SaveProjectButton } from "./SavedProjects";
import { QS, CardTitle, ICONS } from "./quickSpecUI";
import PortalpPage, { pageSize } from "./PortalpPage";

// ─────────────────────────────────────────────────────────────────
// Auto Doors — the Portalp estimating workbook, on one page
// ─────────────────────────────────────────────────────────────────
// Every rule, list and price stays on the server (/api/portalp), which
// runs the workbook's own formulas. This screen only holds what has
// been typed and picked, sends it, and shows what comes back: the
// questions with the workbook's labels, which one to answer next, the
// parts, the price and the printed pages.
//
// The guidance is Excel's: the field the workbook would paint red as
// the next pick is painted the same red here (#FF8080, white bold).
//
// Work in progress is kept in session storage as you go, the same as
// the quick specification, and Save keeps it as a project.
// ─────────────────────────────────────────────────────────────────

export const AUTO_DOORS_KEY = "mf-autodoors-v1";

const NEXT_RED = "#FF8080";

const STEP_ICONS = {
  job: ICONS.project, door: ICONS.door, dimensions: ICONS.opening, locks: ICONS.key,
  devices: ICONS.gear, frames: ICONS.components, detections: ICONS.hardware,
  extras: ICONS.box, costs: ICONS.sheet, documents: ICONS.download,
};

const euro = n => (typeof n === "number"
  ? n.toLocaleString("en-IE", { style: "currency", currency: "EUR" })
  : "—");

function readSaved() {
  try {
    const raw = window.sessionStorage.getItem(AUTO_DOORS_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    if (saved && typeof saved.inputs === "object" && saved.inputs) return saved;
  } catch { /* storage blocked — start fresh */ }
  return null;
}

// ─── Inputs ──────────────────────────────────────────────────────

/** A text or number box that keeps what is being typed while the
 *  server works the job out, and shows the server's value otherwise. */
function TextBox({ id, value, onChange, kind = "text", scale, next, width, align, placeholder, label, compact, disabled }) {
  const shown = useCallback(v => {
    if (v === "" || v == null) return "";
    if (scale && typeof v === "number") return String(Number((v * scale).toFixed(6)));
    return String(v);
  }, [scale]);
  const [text, setText] = useState(shown(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(shown(value)); }, [value, shown]);

  const numeric = kind !== "text";
  const change = t => {
    setText(t);
    if (!scale) { onChange(t); return; }
    const n = Number(t.replace(",", ".").trim());
    onChange(t.trim() === "" ? "" : Number.isFinite(n) ? n / scale : t);
  };

  return (
    <div style={{ position: "relative", width: width ?? "100%" }}>
      {kind === "money" && <span aria-hidden="true" style={affix("left")}>€</span>}
      <input
        id={id} type="text" inputMode={numeric ? "decimal" : undefined}
        aria-label={label} placeholder={placeholder} disabled={disabled}
        value={text}
        onFocus={() => { focused.current = true; }}
        onBlur={() => { focused.current = false; setText(shown(value)); }}
        onChange={e => change(e.target.value)}
        className="mf-field"
        style={{
          ...fieldStyle, height: compact ? 30 : 38, padding: "0 10px", fontSize: compact ? 12.5 : 13,
          paddingLeft: kind === "money" ? 24 : 10,
          paddingRight: kind === "percent" ? 24 : 10,
          textAlign: align ?? (numeric ? "right" : "left"),
          borderColor: next ? NEXT_RED : disabled ? "#DCE2E8" : UI.ruleStrong,
          boxShadow: next ? `0 0 0 2px ${NEXT_RED}55` : "none",
          background: disabled ? UI.sunken : UI.surface,
          borderRadius: 4,
        }}
      />
      {kind === "percent" && <span aria-hidden="true" style={affix("right")}>%</span>}
    </div>
  );
}

const affix = side => ({
  position: "absolute", [side]: 9, top: 0, bottom: 0, display: "flex", alignItems: "center",
  fontSize: 12.5, color: UI.muted, pointerEvents: "none",
});

function Choice({ id, field, value, onChange }) {
  // Not open yet: a greyed box in its place, so nothing jumps in later.
  if (field.inactive) {
    return (
      <select id={id} aria-label={field.label} disabled value="" className="mf-field"
        style={{ ...fieldStyle, height: 38, padding: "0 8px", fontSize: 13, borderRadius: 4, background: UI.sunken, borderColor: "#DCE2E8", color: UI.muted }}>
        <option value="">—</option>
      </select>
    );
  }
  const short = field.options.length <= 6 && field.options.reduce((n, o) => n + o.label.length, 0) <= 64;
  if (short) {
    return (
      <div id={id} role="radiogroup" aria-label={field.label} tabIndex={-1} style={{
        display: "inline-flex", flexWrap: "wrap", maxWidth: "100%", borderRadius: 6, overflow: "hidden",
        border: `1px solid ${field.next ? NEXT_RED : "#CBD5E1"}`,
        boxShadow: field.next ? `0 0 0 2px ${NEXT_RED}55` : "none", background: UI.surface,
      }}>
        {field.options.map((o, i) => {
          const on = value === o.value;
          return (
            <button
              key={o.value} type="button" role="radio" aria-checked={on}
              onClick={() => onChange(o.value)}
              style={{
                height: 36, padding: "0 13px", fontSize: 13, fontWeight: on ? 600 : 500, fontFamily: FONT,
                border: "none", borderLeft: i > 0 ? "1px solid #D8E0EA" : "none", borderRadius: 0,
                background: on ? UI.accent : "transparent", color: on ? "#fff" : QS.ink,
                cursor: "pointer", whiteSpace: "nowrap",
              }}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    );
  }
  const known = field.options.some(o => o.value === value);
  return (
    <select
      id={id} aria-label={field.label}
      value={known ? String(value) : ""}
      onChange={e => onChange(e.target.value === "" ? "" : Number(e.target.value))}
      className="mf-field"
      style={{
        ...fieldStyle, height: 38, padding: "0 8px", fontSize: 13, borderRadius: 4,
        borderColor: field.next ? NEXT_RED : UI.ruleStrong,
        boxShadow: field.next ? `0 0 0 2px ${NEXT_RED}55` : "none",
      }}
    >
      <option value="">Choose…</option>
      {field.options.map(o => <option key={o.value} value={String(o.value)}>{o.label}</option>)}
    </select>
  );
}

function FieldLabel({ htmlFor, children, next, inactive, required }) {
  return (
    <label htmlFor={htmlFor} style={{
      display: "inline-block", marginBottom: 6, fontSize: 12, fontWeight: next ? 700 : 600,
      color: next ? "#FFFFFF" : inactive ? "#A3AEB9" : UI.muted, background: next ? NEXT_RED : "transparent",
      padding: next ? "2px 7px" : 0, borderRadius: 3, letterSpacing: "0.01em",
    }}>
      {children}
      {required && <span aria-hidden="true" style={{ color: next ? "#fff" : "#B42318", marginLeft: 3 }}>*</span>}
      {required && <span className="vh"> (required)</span>}
    </label>
  );
}

function FormField({ field, value, set }) {
  const id = `portalp-${field.id}`;
  const hint = [
    field.min != null && field.max != null ? `Between ${field.min} and ${field.max}${field.unit ? ` ${field.unit}` : ""}`
      : field.min != null ? `At least ${field.min}` : field.max != null ? `At most ${field.max}` : null,
  ].filter(Boolean)[0];

  if (field.kind === "checkbox") {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 10, paddingTop: 22 }}>
        <input
          id={id} type="checkbox" checked={value === true} disabled={field.inactive}
          onChange={e => set(field.key, e.target.checked, true)}
          style={{ width: 18, height: 18, accentColor: UI.accent }}
        />
        <label htmlFor={id} style={{ fontSize: 13, color: field.inactive ? "#A3AEB9" : UI.ink }}>{field.label}</label>
      </div>
    );
  }

  return (
    <div style={{ minWidth: 0 }}>
      <div><FieldLabel htmlFor={id} next={field.next} inactive={field.inactive} required={field.required}>{field.label}</FieldLabel></div>
      {field.kind === "select"
        ? <Choice id={id} field={field} value={value} onChange={v => set(field.key, v, true)} />
        : (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <TextBox
              id={id} label={field.label} value={value} kind={field.kind}
              scale={field.kind === "percent" ? 100 : undefined}
              next={field.next} width={field.kind === "text" ? "100%" : 150} disabled={field.inactive}
              onChange={v => set(field.key, v)}
            />
            {field.unit && <span style={{ fontSize: 12.5, color: UI.muted }}>{field.unit}</span>}
          </div>
        )}
      {hint && !field.inactive && <div style={{ marginTop: 5, fontSize: 11.5, color: QS.muted }}>{hint}</div>}
    </div>
  );
}

// ─── Parts ───────────────────────────────────────────────────────

const BLOCK_ORDER = ["A", "S", "AK", "BC"];

function sectionsOf(parts) {
  const sections = new Map();
  const lines = [...parts.lines].sort((a, b) =>
    BLOCK_ORDER.indexOf(a.block) - BLOCK_ORDER.indexOf(b.block) || a.row - b.row);
  for (const l of lines) {
    const g = parts.groups
      .filter(x => x.column === l.block && x.from <= l.row)
      .sort((a, b) => b.from - a.from)[0];
    const k = g ? `${g.column}${g.from}` : `${l.block}`;
    if (!sections.has(k)) sections.set(k, { title: g?.title ?? "", lines: [] });
    sections.get(k).lines.push(l);
  }
  return [...sections.values()];
}

const inUse = l => (typeof l.quantity === "number" && l.quantity !== 0) || (l.override !== "" && l.override != null);

function PartsTable({ parts, inputs, set }) {
  // On one long page the full price list would bury everything else, so
  // it starts at the parts in use; the tick shows the rest.
  const [onlyUsed, setOnlyUsed] = useState(true);
  const sections = useMemo(() => sectionsOf(parts), [parts]);
  if (!parts.lines.length) {
    return <p style={{ margin: 0, fontSize: 13, color: QS.muted }}>Pick the door model first — the parts list follows it.</p>;
  }
  const th = { textAlign: "left", padding: "8px 10px", fontSize: 11, fontWeight: 600, letterSpacing: "0.05em", textTransform: "uppercase", color: UI.muted, borderBottom: `1px solid ${UI.rule}` };
  const td = { padding: "5px 10px", fontSize: 12.5, borderBottom: "1px solid #EDF1F5", verticalAlign: "middle" };
  return (
    <>
      <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12.5, color: UI.body, marginBottom: 14, cursor: "pointer" }}>
        <input type="checkbox" checked={onlyUsed} onChange={e => setOnlyUsed(e.target.checked)} style={{ accentColor: UI.accent }} />
        Only show parts in use
      </label>
      {onlyUsed && !parts.lines.some(inUse) && (
        <p style={{ margin: "0 0 4px", fontSize: 13, color: QS.muted }}>None in use yet. Untick to see the whole list and add quantities.</p>
      )}
      {sections.map((s, i) => {
        const lines = onlyUsed ? s.lines.filter(inUse) : s.lines;
        if (!lines.length) return null;
        return (
          <div key={i} style={{ marginBottom: 18, overflowX: "auto" }}>
            {s.title && (
              <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: UI.accent, margin: "4px 0 6px" }}>
                {s.title}
              </div>
            )}
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 620 }}>
              <thead>
                <tr>
                  <th style={{ ...th, width: 110 }}>Article</th>
                  <th style={th}>Description</th>
                  <th style={{ ...th, width: 90, textAlign: "right" }}>Worked out</th>
                  <th style={{ ...th, width: 96, textAlign: "center" }}>Your qty</th>
                  <th style={{ ...th, width: 76, textAlign: "right" }}>Quantity</th>
                </tr>
              </thead>
              <tbody>
                {lines.map(l => {
                  const typedValue = l.key in inputs ? inputs[l.key] : l.typed ? l.quantity : l.override;
                  return (
                    <tr key={l.key} style={{ background: inUse(l) ? "#F5F8FD" : undefined }}>
                      <td style={{ ...td, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12, whiteSpace: "nowrap" }}>{l.code}</td>
                      <td style={td}>{l.name}</td>
                      <td style={{ ...td, textAlign: "right", color: UI.muted }}>{l.typed ? "" : l.default}</td>
                      <td style={{ ...td, textAlign: "center" }}>
                        <TextBox
                          label={`${l.code} quantity`} kind="number" width={72} align="center"
                          value={typedValue} onChange={v => set(l.key, v)}
                          placeholder={l.typed ? "" : "auto"} compact
                        />
                      </td>
                      <td style={{ ...td, textAlign: "right", fontWeight: 600, color: UI.ink }}>{l.quantity}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })}
    </>
  );
}

function ExtrasTable({ rows, inputs, set }) {
  const th = { textAlign: "left", padding: "8px 6px", fontSize: 11, fontWeight: 600, letterSpacing: "0.05em", textTransform: "uppercase", color: UI.muted, borderBottom: `1px solid ${UI.rule}` };
  const td = { padding: "4px 6px", borderBottom: "1px solid #EDF1F5" };
  const val = (r, k) => (r.keys[k] in inputs ? inputs[r.keys[k]] : r[k]);
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 720 }}>
        <thead>
          <tr>
            <th style={{ ...th, width: 130 }}>Article</th>
            <th style={th}>Designation</th>
            <th style={{ ...th, width: 76 }}>Qty</th>
            <th style={{ ...th, width: 120 }}>Unit price</th>
            <th style={{ ...th, width: 90 }}>Discount</th>
            <th style={{ ...th, width: 110, textAlign: "right" }}>Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.row}>
              <td style={td}><TextBox label={`Line ${r.row - 118} article`} compact value={val(r, "article")} onChange={v => set(r.keys.article, v)} /></td>
              <td style={td}><TextBox label={`Line ${r.row - 118} designation`} compact value={val(r, "designation")} onChange={v => set(r.keys.designation, v)} /></td>
              <td style={td}><TextBox label={`Line ${r.row - 118} quantity`} kind="number" align="center" compact value={val(r, "qty")} onChange={v => set(r.keys.qty, v)} /></td>
              <td style={td}><TextBox label={`Line ${r.row - 118} unit price`} kind="money" compact value={val(r, "price")} onChange={v => set(r.keys.price, v)} /></td>
              <td style={td}><TextBox label={`Line ${r.row - 118} discount`} kind="percent" scale={100} compact value={val(r, "discount")} onChange={v => set(r.keys.discount, v)} /></td>
              <td style={{ ...td, textAlign: "right", fontSize: 12.5, fontWeight: 600, color: UI.ink, whiteSpace: "nowrap" }}>{r.total ? euro(r.total) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── Pages ───────────────────────────────────────────────────────

let layoutCache = null;
function useLayout(wanted) {
  const [layout, setLayout] = useState(layoutCache);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!wanted || layout) return;
    let live = true;
    fetch("/portalp/layout.json")
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(l => { layoutCache = l; if (live) setLayout(l); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [wanted, layout]);
  return { layout, failed };
}

/** The width of an element, kept up to date. A callback ref, so it
 *  starts measuring whenever the element appears. */
function useWidth() {
  const [w, setW] = useState(0);
  const observer = useRef(null);
  const ref = useCallback(el => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    setW(el.getBoundingClientRect().width);
    observer.current = new ResizeObserver(([e]) => setW(e.contentRect.width));
    observer.current.observe(el);
  }, []);
  return [ref, w];
}

// A4 portrait less 8 mm margins, in CSS pixels.
const PRINT_W = (210 - 16) * 96 / 25.4;
const PRINT_H = (297 - 16) * 96 / 25.4;

function PrintRoot({ layout, pages, onReady }) {
  const ref = useRef(null);
  useEffect(() => {
    const imgs = [...(ref.current?.querySelectorAll("img") ?? [])];
    Promise.all(imgs.map(img => (img.complete ? null : new Promise(res => { img.onload = res; img.onerror = res; }))))
      .then(() => onReady());
  }, [onReady]);
  return createPortal(
    <div className="portalp-print-root" ref={ref}>
      {pages.map((p, i) => {
        const s = pageSize(layout, p);
        // A hair under the full page, so rounding never spills a blank sheet.
        const scale = Math.min(PRINT_W / s.w, PRINT_H / s.h) * 0.985;
        return (
          <div key={i} className="portalp-print-page">
            <PortalpPage layout={layout} page={p} scale={scale} />
          </div>
        );
      })}
    </div>,
    document.body,
  );
}

function Pages({ pages, busy }) {
  const { layout, failed } = useLayout(true);
  const [index, setIndex] = useState(0);
  const [printing, setPrinting] = useState(null);
  const [boxRef, width] = useWidth();

  useEffect(() => {
    if (!printing) return;
    const done = () => { document.body.classList.remove("portalp-printing"); setPrinting(null); };
    window.addEventListener("afterprint", done);
    return () => window.removeEventListener("afterprint", done);
  }, [printing]);

  const ready = useCallback(() => {
    document.body.classList.add("portalp-printing");
    window.print();
  }, []);

  if (failed) return <p style={{ fontSize: 13, color: UI.warn }}>Could not load the page layouts. Refresh and try again.</p>;
  if (!layout || !pages) return <p style={{ fontSize: 13, color: QS.muted }}>Drawing the pages…</p>;
  if (!pages.length) return <p style={{ fontSize: 13, color: QS.muted }}>No pages yet.</p>;

  const page = pages[Math.min(index, pages.length - 1)];
  const size = pageSize(layout, page);
  const scale = width ? Math.min(1.4, width / size.w) : 0;

  const button = {
    display: "inline-flex", alignItems: "center", gap: 7, padding: "7px 13px", fontSize: 12.5,
    fontFamily: FONT, fontWeight: 500, border: "1px solid #CBD5E1", background: UI.surface,
    color: UI.body, cursor: "pointer", borderRadius: 4,
  };

  return (
    <>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
        <div role="tablist" aria-label="Pages" style={{ display: "flex", gap: 6, flexWrap: "wrap", flex: 1 }}>
          {pages.map((p, i) => {
            const on = p === page;
            return (
              <button
                key={i} type="button" role="tab" aria-selected={on} onClick={() => setIndex(i)}
                style={{
                  padding: "7px 12px", fontSize: 12.5, fontFamily: FONT, fontWeight: on ? 600 : 500, borderRadius: 4,
                  border: `1px solid ${on ? UI.accent : "#CBD5E1"}`, background: on ? UI.accent : UI.surface,
                  color: on ? "#fff" : QS.ink, cursor: "pointer",
                }}
              >
                {p.name}
              </button>
            );
          })}
        </div>
        <button type="button" style={button} onClick={() => setPrinting([page])}>Print or save this page</button>
        <button type="button" style={button} onClick={() => setPrinting(pages)}>Print all pages</button>
      </div>
      <div ref={boxRef} style={{ width: "100%", background: "#E9EDF1", padding: 12, boxSizing: "border-box", borderRadius: 6, opacity: busy ? 0.6 : 1, transition: "opacity 120ms" }}>
        {scale > 0 && (
          <div style={{ boxShadow: "0 2px 10px rgba(15,23,42,0.15)", width: size.w * Math.min(scale, (width - 24) / size.w), margin: "0 auto" }}>
            <PortalpPage layout={layout} page={page} scale={Math.min(scale, (width - 24) / size.w)} />
          </div>
        )}
      </div>
      {printing && <PrintRoot layout={layout} pages={printing} onReady={ready} />}
    </>
  );
}

// ─── Summary ─────────────────────────────────────────────────────

function Summary({ form, busy, error }) {
  const p = form?.price;
  const rows = p ? [
    ["portalp", p.portalp], ["mfCosts", p.mfCosts], ["purchase", p.purchase], ["netMargin", p.netMargin],
  ].filter(([, v]) => typeof v === "number") : [];
  const ok = form?.status === "OK";
  return (
    <div style={{ ...cardStyle, padding: 20 }}>
      <CardTitle icon={ICONS.sheet}>This job</CardTitle>
      {!form ? (
        <p style={{ margin: 0, fontSize: 13, color: QS.muted }}>{error ?? "Working it out…"}</p>
      ) : (
        <>
          <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", gap: "5px 12px", fontSize: 13 }}>
            {[["Customer", form.summary.customer], ["Reference", form.summary.reference], ["Model", form.summary.model], ["Doors", form.summary.doors]]
              .filter(([, v]) => v !== "" && v != null)
              .map(([k, v]) => (
                <div key={k} style={{ display: "contents" }}>
                  <dt style={{ color: QS.muted }}>{k}</dt>
                  <dd style={{ margin: 0, color: UI.ink, fontWeight: 500, minWidth: 0, overflowWrap: "anywhere" }}>{v}</dd>
                </div>
              ))}
          </dl>

          <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{
              padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 700, letterSpacing: "0.04em",
              background: form.status ? (ok ? "#E3F4EA" : "#FDE8E8") : UI.sunken,
              color: form.status ? (ok ? "#17663A" : "#B42318") : UI.muted,
            }}>
              {form.status || "Not checked yet"}
            </span>
            <span style={{ fontSize: 12, color: QS.muted }}>
              {busy ? "Working it out…" : error ? "" : "Kept as you go"}
            </span>
          </div>
          {error && <p style={{ margin: "10px 0 0", fontSize: 12.5, color: UI.warn }}>{error}</p>}
          {form.missing?.length > 0 && (
            <p style={{ margin: "10px 0 0", fontSize: 12.5, color: "#B42318" }}>
              Still needed for the documents: {form.missing.join(", ")}.
            </p>
          )}
          {form.defects.length > 0 && (
            <ul style={{ margin: "12px 0 0", paddingLeft: 18, fontSize: 12.5, color: "#B42318", lineHeight: 1.5 }}>
              {form.defects.map(d => <li key={d}>{d}</li>)}
            </ul>
          )}

          {rows.length > 0 && (
            <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid #E2E8F0" }}>
              {rows.map(([k, v]) => (
                <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5, padding: "3px 0" }}>
                  <span style={{ color: UI.body }}>{p.labels[k] || k}</span>
                  <span style={{ color: UI.ink, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{euro(v)}</span>
                </div>
              ))}
              {typeof p.total === "number" && (
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginTop: 10, paddingTop: 10, borderTop: "1px solid #E2E8F0" }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: QS.ink }}>{p.labels.total || "Total"}</span>
                  <span style={{ fontSize: 17, fontWeight: 700, color: UI.accent, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{euro(p.total)}</span>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ─── The screen ──────────────────────────────────────────────────
// Everything on one page, as the quick specification does it: the
// sections run down the page and every question is always there. A
// question that does not apply yet is greyed under its name; the picks
// above it decide when it opens and what its list offers.

function Section({ step, children, busy }) {
  // The parts lists are long: they start folded, showing what is in use.
  const foldable = !!step.parts;
  const [open, setOpen] = useState(!foldable);
  const used = step.parts?.lines.filter(inUse) ?? [];
  return (
    <section id={`portalp-section-${step.id}`} style={{ ...cardStyle, marginBottom: 16, scrollMarginTop: 76, opacity: busy ? 0.94 : 1 }}>
      {foldable ? (
        <button
          type="button" aria-expanded={open} onClick={() => setOpen(o => !o)}
          style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", padding: 0, border: "none", background: "none", cursor: "pointer", fontFamily: FONT, textAlign: "left" }}
        >
          <div style={{ flex: 1, minWidth: 0, marginBottom: open ? 0 : -20 }}>
            <CardTitle icon={STEP_ICONS[step.id]}>{step.title}</CardTitle>
          </div>
          <span style={{ fontSize: 12.5, color: QS.muted, whiteSpace: "nowrap" }}>
            {used.length ? `${used.length} in use` : "None in use"}
          </span>
          <span aria-hidden="true" style={{ display: "inline-flex", color: UI.accent, transform: open ? "rotate(180deg)" : "none", transition: "transform 120ms" }}>
            <svg width="16" height="16" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
        </button>
      ) : (
        <CardTitle icon={STEP_ICONS[step.id]}>{step.title}</CardTitle>
      )}
      {(!foldable || open) && children}
    </section>
  );
}

function Info({ items }) {
  if (!items?.length) return null;
  return (
    <dl style={{ margin: "22px 0 0", padding: 14, background: UI.sunken, borderRadius: 6, display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 16px", fontSize: 12.5 }}>
      {items.map(x => (
        <div key={x.label} style={{ display: "contents" }}>
          <dt style={{ color: UI.muted }}>{x.label}</dt>
          <dd style={{ margin: 0, color: UI.ink, fontWeight: 500 }}>{x.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Contents({ steps, onGo }) {
  return (
    <nav aria-label="Sections" style={{ ...cardStyle, padding: "14px 10px", marginTop: 16 }}>
      {steps.map(s => (
        <button
          key={s.id} type="button" onClick={() => onGo(s.id)}
          className="portalp-step"
          style={{ display: "flex", width: "100%", color: QS.ink, borderRadius: 4 }}
        >
          <span aria-hidden="true" style={{ display: "inline-flex", color: QS.muted }}>{STEP_ICONS[s.id]}</span>
          <span style={{ flex: 1, textAlign: "left" }}>{s.title}</span>
          {s.next && <span title="Something to fill in here" style={{ width: 8, height: 8, borderRadius: 4, background: NEXT_RED, flexShrink: 0 }} />}
        </button>
      ))}
    </nav>
  );
}

export default function AutoDoors({ openProject, onSavedProject }) {
  const { user } = useAuth();
  const [inputs, setInputs] = useState({});
  const [showPages, setShowPages] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [form, setForm] = useState(null);
  const [pages, setPages] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const request = useRef(0);
  // A click is sent at once; typing waits a moment for the next key.
  const delay = useRef(0);
  // Answers given since the last reply: their red goes at once, before
  // the workbook says what comes next.
  const [answered, setAnswered] = useState(() => new Set());

  // Pick up where this tab left off (or the project just opened).
  useEffect(() => {
    const saved = readSaved();
    if (saved) {
      setInputs(saved.inputs);
      if (saved.showPages === true) setShowPages(true);
    }
    setHydrated(true);
  }, []);

  // Keep every change as it happens.
  useEffect(() => {
    if (!hydrated) return;
    try { window.sessionStorage.setItem(AUTO_DOORS_KEY, JSON.stringify({ inputs, showPages })); } catch { /* best-effort */ }
  }, [inputs, showPages, hydrated]);

  // Ask the workbook. Rapid typing sends one request once it settles;
  // an answer that has been overtaken is dropped.
  useEffect(() => {
    if (!hydrated || !user) return;
    const id = ++request.current;
    setBusy(true);
    const t = setTimeout(async () => {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch("/api/portalp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken, inputs, pages: showPages }),
        });
        const data = await res.json().catch(() => ({}));
        if (id !== request.current) return;
        if (!res.ok) { setError(data.error || "Could not work that out."); return; }
        setError(null);
        const { pages: newPages, ...rest } = data;
        setForm(rest);
        setAnswered(new Set());
        setPages(showPages ? newPages ?? [] : null);
      } catch {
        if (id === request.current) setError("Could not reach the server. Check your connection and try again.");
      } finally {
        if (id === request.current) setBusy(false);
      }
    }, delay.current);
    return () => clearTimeout(t);
  }, [inputs, showPages, hydrated, user]);

  const set = useCallback((key, value, instant = false) => {
    delay.current = instant ? 0 : 160;
    setAnswered(prev => (prev.has(key) ? prev : new Set(prev).add(key)));
    setInputs(prev => ({ ...prev, [key]: value }));
  }, []);

  const goToSection = useCallback(id => {
    document.getElementById(`portalp-section-${id}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);
  const goToField = useCallback(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.focus({ preventScroll: true });
  }, []);

  const startOver = () => {
    if (!window.confirm("Start a new job? Everything entered for this one is cleared (a saved project stays saved).")) return;
    setInputs({});
    setForm(null);
    setPages(null);
    onSavedProject?.(null);
    window.scrollTo({ top: 0 });
  };

  const steps = form?.steps ?? [];
  // The door comes first in the bar; the customer and reference are
  // still asked for (and still red) but do not hold the door up.
  const nexts = steps.flatMap(s => (s.fields ?? []).filter(f => f.next).map(f => ({ step: s, field: f })));
  const waiting = nexts.filter(n => !answered.has(n.field.key));
  const next = waiting.find(n => !n.field.required) ?? waiting[0];
  const missing = form?.missing ?? [];
  const valueOf = f => (f.key in inputs ? inputs[f.key] : f.value);

  const headerButton = {
    display: "inline-flex", alignItems: "center", gap: 8, padding: "8px 14px", fontSize: 12.5,
    fontFamily: FONT, fontWeight: 500, border: "1px solid #CBD5E1", background: UI.surface,
    color: UI.body, cursor: "pointer", whiteSpace: "nowrap",
  };

  const fields = step => step.fields?.length > 0 && (
    <div className="qs-3col" style={{ rowGap: 20 }}>
      {step.fields.map(f => (
        <FormField key={f.id} field={answered.has(f.key) && f.next ? { ...f, next: false } : f} value={valueOf(f)} set={set} />
      ))}
    </div>
  );

  return (
    <div style={{ background: QS.bg, borderTop: `1px solid ${UI.rule}`, minHeight: "calc(100vh - 62px)", fontFamily: FONT, color: UI.body }}>
      <div className="qs-page">

        <div style={{ marginBottom: 18, display: "flex", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 260 }}>
            <h2 style={{ margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: "-0.015em", color: QS.ink }}>Auto Doors</h2>
            <p style={{ margin: "8px 0 0", fontSize: 14, lineHeight: 1.55, color: UI.body, maxWidth: 680 }}>
              Portalp automatic doors, priced with the estimating workbook&rsquo;s own rules and price lists.
              The field in red is the one to fill in next, as in the workbook; greyed ones open up as you go.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <SaveProjectButton kind="autodoors" selectionId="portalp" openProject={openProject} onSaved={onSavedProject} />
            <button type="button" style={headerButton} onClick={startOver}>
              <span aria-hidden="true" style={{ display: "inline-flex", color: UI.accent }}>{ICONS.restart}</span>
              Start over
            </button>
          </div>
        </div>

        <div className="qs-grid">
          <div style={{ minWidth: 0 }}>

            {/* What the workbook wants next — stays in view down the page */}
            {form && (
              <div style={{ position: "sticky", top: 8, zIndex: 5, marginBottom: 16 }}>
                {next ? (
                  <div style={{ ...cardStyle, padding: "11px 16px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", borderLeft: `4px solid ${NEXT_RED}`, boxShadow: "0 4px 14px rgba(15,23,42,0.08)" }}>
                    <span style={{ fontSize: 13, color: UI.body }}>
                      Next: <strong style={{ color: QS.ink }}>{next.field.label}</strong>
                      <span style={{ color: QS.muted }}> — {next.step.title}</span>
                    </span>
                    <button
                      type="button" onClick={() => goToField(`portalp-${next.field.id}`)}
                      style={{ marginLeft: "auto", padding: "6px 12px", fontSize: 12.5, fontFamily: FONT, fontWeight: 600, border: "none", background: UI.accent, color: "#fff", cursor: "pointer", borderRadius: 4 }}
                    >
                      Go there
                    </button>
                  </div>
                ) : answered.size === 0 && form.status === "OK" ? (
                  <div style={{ ...cardStyle, padding: "11px 16px", borderLeft: "4px solid #2F9E5B", fontSize: 13 }}>
                    The workbook has everything it asks for. Check the parts and costs, then print the documents.
                  </div>
                ) : null}
              </div>
            )}

            {!form ? (
              <section style={cardStyle}>
                <p style={{ margin: 0, fontSize: 13, color: error ? UI.warn : QS.muted }}>{error ?? "Opening the workbook…"}</p>
              </section>
            ) : steps.map(step => (
              <Section key={step.id} step={step} busy={busy}>
                {fields(step)}
                <Info items={step.info} />
                {step.parts && <PartsTable parts={step.parts} inputs={inputs} set={set} />}
                {step.extras && <ExtrasTable rows={step.extras} inputs={inputs} set={set} />}

                {step.id === "costs" && (typeof form.price.filling === "number" || typeof form.price.painting === "number") && (
                  <div style={{ marginTop: 22, padding: 14, background: UI.sunken, borderRadius: 6, display: "grid", gridTemplateColumns: "1fr auto", gap: "6px 16px", fontSize: 12.5 }}>
                    {[["filling", form.price.filling], ["painting", form.price.painting]]
                      .filter(([k, v]) => typeof v === "number" && form.price.labels[k])
                      .map(([k, v]) => (
                        <div key={k} style={{ display: "contents" }}>
                          <span style={{ color: UI.muted }}>{form.price.labels[k]}</span>
                          <span style={{ color: UI.ink, fontWeight: 500, textAlign: "right" }}>{euro(v)}</span>
                        </div>
                      ))}
                  </div>
                )}

                {step.id === "documents" && (
                  <div style={{ marginTop: 24, paddingTop: 18, borderTop: "1px solid #E2E8F0" }}>
                    {missing.length > 0 ? (
                      <p style={{ margin: 0, fontSize: 13, color: "#B42318" }}>
                        Fill in {missing.join(" and ")} to print the documents — every page carries them.
                      </p>
                    ) : showPages ? (
                      <>
                        <div style={{ display: "flex", alignItems: "center", marginBottom: 12 }}>
                          <span style={{ fontSize: 14, fontWeight: 650, color: QS.ink }}>Pages</span>
                          <button type="button" onClick={() => setShowPages(false)} style={{ ...headerButton, marginLeft: "auto", padding: "6px 12px" }}>Hide pages</button>
                        </div>
                        <Pages pages={pages} busy={busy} />
                      </>
                    ) : (
                      <button type="button" onClick={() => setShowPages(true)} style={{ ...headerButton, background: UI.accent, color: "#fff", border: `1px solid ${UI.accent}` }}>
                        <span aria-hidden="true" style={{ display: "inline-flex" }}>{ICONS.download}</span>
                        Show the pages (simulation, offer, frame, header)
                      </button>
                    )}
                  </div>
                )}
              </Section>
            ))}
          </div>

          <aside className="qs-aside">
            <Summary form={form} busy={busy} error={error} />
            {steps.length > 0 && <Contents steps={steps} onGo={goToSection} />}
          </aside>
        </div>
      </div>
    </div>
  );
}
