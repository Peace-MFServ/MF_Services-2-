'use client'
import { Fragment } from "react";

// ─────────────────────────────────────────────────────────────────
// One page of the Portalp workbook, drawn as Excel draws it
// ─────────────────────────────────────────────────────────────────
// The layout comes from the workbook (public/portalp/layout.json): the
// column widths and row heights, merged cells, fonts, fills, borders,
// and the drawings. The job's values and conditional formats come from
// the server (/api/portalp). Smart pictures — Excel camera pictures —
// show the part of the Profils or PLAN sheet their rule points at, cut
// to that cell and scaled to the picture's frame, exactly as Excel
// shows them.
// ─────────────────────────────────────────────────────────────────

const PT = 96 / 72;

function colNumber(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
function parse(a) {
  const m = /^([A-Z]+)(\d+)$/.exec(a);
  return { r: Number(m[2]), c: colNumber(m[1]) };
}
function bounds(ref) {
  const [a, b] = ref.split(":");
  const p = parse(a), q = parse(b ?? a);
  return { r1: Math.min(p.r, q.r), c1: Math.min(p.c, q.c), r2: Math.max(p.r, q.r), c2: Math.max(p.c, q.c) };
}

/** Running totals of widths or heights: offsets[i] is where index i starts. */
function offsets(sizes) {
  const out = [0];
  for (let i = 0; i < sizes.length; i++) out.push(out[i] + (i === 0 ? 0 : sizes[i]));
  // out[i+1] - out[i] = sizes[i]; index 0 is unused (sheets count from 1)
  return out;
}

function grid(sheet) {
  if (sheet._grid) return sheet._grid;
  const x = offsets(sheet.cols), y = offsets(sheet.rows);
  const colX = c => (c < x.length ? x[c] : x[x.length - 1] + (c - x.length + 1) * 64);
  const rowY = r => (r < y.length ? y[r] : y[y.length - 1] + (r - y.length + 1) * 17);
  const merges = new Map();
  const covered = new Set();
  for (const m of sheet.merges ?? []) {
    const b = bounds(m);
    merges.set(`${b.r1},${b.c1}`, b);
    for (let r = b.r1; r <= b.r2; r++) for (let c = b.c1; c <= b.c2; c++) if (r !== b.r1 || c !== b.c1) covered.add(`${r},${c}`);
  }
  sheet._grid = { colX, rowY, merges, covered };
  return sheet._grid;
}

const BORDER = { thin: 1, hair: 1, dotted: 1, dashed: 1, dashDot: 1, dashDotDot: 1, medium: 2, mediumDashed: 2, mediumDashDot: 2, mediumDashDotDot: 2, slantDashDot: 2, thick: 3, double: 3 };
const border = side => {
  if (!side) return undefined;
  const [style, colour] = side;
  const w = BORDER[style] ?? 1;
  const kind = style === "double" ? "double" : /dot/i.test(style) && !/dash/i.test(style) ? "dotted" : /dash/i.test(style) ? "dashed" : "solid";
  return `${w}px ${kind} ${colour ?? "#000"}`;
};

/** A cell's style with its conditional formats laid over it. */
function styleOf(layout, base, extra) {
  const s = layout.styles[base] ?? {};
  if (!extra?.length) return s;
  const out = { ...s, font: { ...(s.font ?? {}) }, border: { ...(s.border ?? {}) } };
  const set = { fill: false, color: false, b: false, i: false };
  for (const id of extra) {
    const d = layout.styles[id] ?? {};
    if (d.fill && !set.fill) { out.fill = d.fill; set.fill = true; }
    if (d.font?.color && !set.color) { out.font.color = d.font.color; set.color = true; }
    if (d.font?.b !== undefined && !set.b) { out.font.b = d.font.b; set.b = true; }
    if (d.font?.i !== undefined && !set.i) { out.font.i = d.font.i; set.i = true; }
    if (d.border) for (const k of Object.keys(d.border)) if (!out.border[k]) out.border[k] = d.border[k];
  }
  return out;
}

const looksNumeric = t => /^-?[\d,. ]+(?:€|%)?$/.test(t.trim()) && /\d/.test(t);

function Cell({ rect, st, text, spill }) {
  const font = st.font ?? {};
  const al = st.align ?? {};
  const h = al.h ?? (text && looksNumeric(text) ? "right" : "left");
  const v = al.v ?? "bottom";
  const wrap = !!al.wrap;
  const rot = al.rot;
  return (
    <div style={{
      position: "absolute", left: rect.x, top: rect.y, width: rect.w, height: rect.h,
      background: st.fill ?? undefined,
      borderLeft: border(st.border?.l), borderRight: border(st.border?.r),
      borderTop: border(st.border?.t), borderBottom: border(st.border?.b),
      boxSizing: "border-box",
    }}>
      {text ? (
        <div style={{
          position: "absolute", display: "flex",
          left: spill ? spill.left : 0, right: spill ? spill.right : 0, top: 0, bottom: 0,
          justifyContent: h === "center" || h === "centerContinuous" ? "center" : h === "right" ? "flex-end" : "flex-start",
          alignItems: v === "center" ? "center" : v === "top" ? "flex-start" : "flex-end",
          padding: "0 2px", overflow: "hidden",
          paddingLeft: al.indent ? 2 + al.indent * 9 : 2,
        }}>
          <span style={{
            fontFamily: `${font.name ?? "Arial"}, Arial, Helvetica, sans-serif`,
            fontSize: (font.sz ?? 10) * PT, lineHeight: 1.15,
            fontWeight: font.b ? 700 : 400, fontStyle: font.i ? "italic" : undefined,
            textDecoration: font.u ? "underline" : undefined,
            color: font.color ?? "#000",
            whiteSpace: wrap ? "pre-wrap" : "pre",
            textAlign: h === "center" ? "center" : h === "right" ? "right" : "left",
            transform: rot === 90 ? "rotate(-90deg)" : rot === 180 ? "rotate(90deg)" : undefined,
            maxWidth: wrap ? "100%" : undefined,
          }}>
            {text}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function Shape({ d, x, y }) {
  const w = Math.max(d.w, 0.5), h = Math.max(d.h, 0.5);
  const stroke = d.line && d.line !== "none" ? d.line : null;
  const fill = d.fill && d.fill !== "none" ? d.fill : "none";
  const lw = d.lw ?? 1;
  const tf = [d.rot ? `rotate(${d.rot}deg)` : "", d.flipH ? "scaleX(-1)" : "", d.flipV ? "scaleY(-1)" : ""].join(" ").trim();
  let body;
  if (d.geom === "line" || d.geom?.startsWith("straightConnector")) {
    body = <line x1={0} y1={0} x2={w} y2={h} stroke={stroke ?? "#000"} strokeWidth={lw} />;
  } else if (d.geom === "ellipse") {
    body = <ellipse cx={w / 2} cy={h / 2} rx={Math.max(w / 2 - lw / 2, 0)} ry={Math.max(h / 2 - lw / 2, 0)} fill={fill} stroke={stroke ?? "none"} strokeWidth={lw} />;
  } else {
    const r = d.geom === "roundRect" ? Math.min(w, h) * 0.16 : 0;
    body = <rect x={lw / 2} y={lw / 2} width={Math.max(w - lw, 0)} height={Math.max(h - lw, 0)} rx={r} fill={fill} stroke={stroke ?? "none"} strokeWidth={lw} />;
  }
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: h, transform: tf || undefined, pointerEvents: "none" }}>
      <svg width={w} height={h} style={{ position: "absolute", inset: 0, overflow: "visible" }}>{body}</svg>
      {d.text && (
        <div style={{
          position: "absolute", inset: 0, display: "flex", flexDirection: "column",
          justifyContent: d.text.anchor === "t" ? "flex-start" : d.text.anchor === "b" ? "flex-end" : "center",
          fontFamily: "Arial, Helvetica, sans-serif", lineHeight: 1.1,
        }}>
          {d.text.paras.map((p, i) => (
            <div key={i} style={{ textAlign: p.algn === "ctr" ? "center" : p.algn === "r" ? "right" : "left", whiteSpace: "pre" }}>
              {p.runs.map((r, j) => (
                <span key={j} style={{ fontSize: (r.sz ?? 11) * PT, fontWeight: r.b ? 700 : 400, color: r.color ?? "#000" }}>{r.t}</span>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * A drawing's rectangle on its sheet, in pixels: worked from the cells
 * it is anchored to, on this sheet's own grid (and, inside a group, the
 * share of the group's box it fills).
 */
function rectOf(sheet, d) {
  const g = grid(sheet);
  const a = d.anchor;
  let box;
  if (a?.from) {
    const x = g.colX(a.from[1]) + a.from[3], y = g.rowY(a.from[0]) + a.from[2];
    box = a.to
      ? { x, y, w: g.colX(a.to[1]) + a.to[3] - x, h: g.rowY(a.to[0]) + a.to[2] - y }
      : { x, y, w: a.ext[0], h: a.ext[1] };
  } else if (a?.abs) {
    box = { x: a.abs[0], y: a.abs[1], w: a.abs[2], h: a.abs[3] };
  } else {
    return { x: d.x ?? 0, y: d.y ?? 0, w: d.w ?? 0, h: d.h ?? 0 };
  }
  const f = d.frac ?? [0, 0, 1, 1];
  return { x: box.x + f[0] * box.w, y: box.y + f[1] * box.h, w: f[2] * box.w, h: f[3] * box.h };
}

const SRC = src => `/portalp/${src}`;

function Camera({ layout, d, target, x, y }) {
  if (!target) return null;
  const sheet = layout.sheets[target.sheet];
  if (!sheet) return null;
  const g = grid(sheet);
  // A single cell stands for its whole merged area.
  let t = { r1: target.r1, c1: target.c1, r2: target.r2, c2: target.c2 };
  if (t.r1 === t.r2 && t.c1 === t.c2) t = g.merges.get(`${t.r1},${t.c1}`) ?? t;
  const tx = g.colX(t.c1), ty = g.rowY(t.r1);
  const tw = g.colX(t.c2 + 1) - tx, th = g.rowY(t.r2 + 1) - ty;
  if (tw <= 0 || th <= 0) return null;
  const inside = sheet.drawings
    .map(dr => ({ dr, r: rectOf(sheet, dr) }))
    .filter(({ r }) => r.x < tx + tw && r.x + r.w > tx && r.y < ty + th && r.y + r.h > ty);
  return (
    <div style={{ position: "absolute", left: x, top: y, width: d.w, height: d.h, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: tw, height: th, transform: `scale(${d.w / tw}, ${d.h / th})`, transformOrigin: "0 0" }}>
        {inside.map(({ dr, r }, i) => (
          dr.kind === "pic"
            ? dr.src && <img key={i} src={SRC(dr.src)} alt="" style={{ position: "absolute", left: r.x - tx, top: r.y - ty, width: r.w, height: r.h }} />
            : <Shape key={i} d={{ ...dr, ...r }} x={r.x - tx} y={r.y - ty} />
        ))}
      </div>
    </div>
  );
}

/**
 * A page: `layout` is the whole layout file, `page` what the server
 * worked out for this job — { sheet, range, values, cf, cameras }.
 */
export default function PortalpPage({ layout, page, scale = 1 }) {
  const sheet = layout.sheets[page.sheet];
  const g = grid(sheet);
  const b = bounds(page.range);
  const x0 = g.colX(b.c1), y0 = g.rowY(b.r1);
  const W = g.colX(b.c2 + 1) - x0, H = g.rowY(b.r2 + 1) - y0;

  const cells = [];
  const keys = new Set([...Object.keys(sheet.cells ?? {}), ...Object.keys(page.values)]);
  for (const a of keys) {
    const { r, c } = parse(a);
    if (r < b.r1 || r > b.r2 || c < b.c1 || c > b.c2) continue;
    if (g.covered.has(`${r},${c}`)) continue;
    const m = g.merges.get(`${r},${c}`);
    const r2 = m ? Math.min(m.r2, b.r2) : r, c2 = m ? Math.min(m.c2, b.c2) : c;
    const rect = { x: g.colX(c) - x0, y: g.rowY(r) - y0, w: g.colX(c2 + 1) - g.colX(c), h: g.rowY(r2 + 1) - g.rowY(r) };
    if (rect.w <= 0 || rect.h <= 0) continue;
    let st = styleOf(layout, sheet.cells?.[a], page.cf[a]);
    if (m) {
      // A merged area's outer edges come from the cells along them.
      const edge = (rr, cc) => layout.styles[sheet.cells?.[`${letters(cc)}${rr}`]]?.border ?? {};
      st = { ...st, border: { ...st.border, r: edge(r, c2).r ?? st.border?.r, b: edge(r2, c).b ?? st.border?.b } };
    }
    cells.push({ a, rect, st, text: page.values[a] ?? "" });
  }

  // Text that does not fit runs on over empty neighbours, as in Excel —
  // rightwards when left-aligned, leftwards when right-aligned, both
  // ways when centred — and stops at the next cell with something in it.
  const filled = new Set(cells.filter(c => c.text).map(c => c.a));
  for (const c of cells) {
    if (!c.text || c.st.align?.wrap) continue;
    const { r, c: col } = parse(c.a);
    if (g.merges.get(`${r},${col}`)) continue;
    const h = c.st.align?.h ?? (looksNumeric(c.text) ? "right" : "left");
    if (looksNumeric(c.text) && !c.st.align?.h) continue;      // numbers never spill
    const free = cc => cc >= b.c1 && cc <= b.c2 && !filled.has(`${letters(cc)}${r}`) && !g.covered.has(`${r},${cc}`) && !g.merges.has(`${r},${cc}`);
    let right = 0, left = 0;
    if (h === "left" || h === "center" || h === "general") {
      for (let cc = col + 1; free(cc) && right < 600; cc++) right += g.colX(cc + 1) - g.colX(cc);
    }
    if (h === "right" || h === "center") {
      for (let cc = col - 1; free(cc) && left < 600; cc--) left += g.colX(cc + 1) - g.colX(cc);
    }
    if (h === "center") { const m = Math.min(left, right); left = m; right = m; }
    if (left || right) c.spill = { left: -left, right: -right };
  }

  const drawings = sheet.drawings
    .map(d => ({ d, r: rectOf(sheet, d) }))
    .filter(({ r }) => r.x < x0 + W && r.x + r.w > x0 && r.y < y0 + H && r.y + r.h > y0);

  return (
    <div style={{ width: W * scale, height: H * scale, position: "relative", background: "#fff" }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H, transform: scale !== 1 ? `scale(${scale})` : undefined, transformOrigin: "0 0", overflow: "hidden" }}>
        {cells.filter(c => !c.text).map(c => <Cell key={c.a} rect={c.rect} st={c.st} />)}
        {cells.filter(c => c.text).map(c => <Cell key={c.a} rect={c.rect} st={c.st} text={c.text} spill={c.spill} />)}
        {drawings.map(({ d, r }, i) => (
          <Fragment key={i}>
            {d.kind === "pic" && d.camera
              ? <Camera layout={layout} d={r} target={page.cameras[d.camera]} x={r.x - x0} y={r.y - y0} />
              : d.kind === "pic"
                ? d.src && <img src={SRC(d.src)} alt="" style={{ position: "absolute", left: r.x - x0, top: r.y - y0, width: r.w, height: r.h }} />
                : <Shape d={{ ...d, ...r }} x={r.x - x0} y={r.y - y0} />}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function letters(n) {
  let s = "";
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/** Page width and height in pixels, for fitting it to paper or screen. */
export function pageSize(layout, page) {
  const sheet = layout.sheets[page.sheet];
  const g = grid(sheet);
  const b = bounds(page.range);
  return { w: g.colX(b.c2 + 1) - g.colX(b.c1), h: g.rowY(b.r2 + 1) - g.rowY(b.r1) };
}
