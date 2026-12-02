"""
Portalp workbook -> how its pages look.

The Auto Doors portal draws the workbook's own pages — Simulation, Final
Offer, FRAME, HEADER — from the workbook's own layout: column widths,
row heights, merged cells, fonts, fills, borders, the conditional
formats, and every drawing: pictures, the smart (camera) pictures that
pick a profile drawing by rule, the numbered callouts, and the door plans
embedded as objects. This script reads all of that once and writes:

  public/portalp/layout.json     the layout (no prices: values come from
                                 the engine on the server, per job)
  public/portalp/media/*         the drawings, EMF converted to SVG

Run it with the same workbook as extract_workbook.py:

  python3 scripts/portalp/extract_layout.py path/to/PORTALP.xlsm

EMF conversion needs LibreOffice (soffice) on the PATH.
"""

import colorsys
import json
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

import openpyxl
from openpyxl.styles.colors import COLOR_INDEX
from openpyxl.utils import get_column_letter, range_boundaries

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "portalp"

PAGES = {
    "Simulation": [["Simulation", "B1:W80"]],
    "Final Offer": [["Final offer", "B1:W79"]],
    "FRAME": [["Frame", "A1:AR119"]],
    # One page per header the job carries; the print macro prints a block
    # only when its job number cell (U3, U68, U150, U121) is filled.
    # One page per header; a block is printed when its door-count cell is
    # filled, which happens only for its range. (The workbook's print
    # macro tests U121 for the RS block — its count is in U221.)
    "HEADER": [["DIVA RS FLEX header", "A1:AH65", "U3"], ["LEANA header", "A66:AH145", "U68"],
               ["TINA header", "A148:AH217", "U150"], ["RS header", "A219:AH282", "U221"]],
    "Données": [["Données", "A1:BS128"]],
}
SOURCES = ["Profils", "PLAN"]          # sheets the smart pictures look into

NS = {
    "xdr": "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "a14": "http://schemas.microsoft.com/office/drawing/2010/main",
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
    "rel": "http://schemas.openxmlformats.org/package/2006/relationships",
}
EMU_PX = 9525
R_ID = "{%s}id" % NS["r"]
R_EMBED = "{%s}embed" % NS["r"]


# ─── Colours ─────────────────────────────────────────────────────

def theme_colours(z):
    x = z.read("xl/theme/theme1.xml").decode()
    out = {}
    for name in ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"]:
        m = re.search(r"<a:%s>.*?(?:srgbClr val|lastClr)=\"([0-9A-Fa-f]{6})\"" % name, x, re.S)
        out[name] = m.group(1).upper() if m else "000000"
    # Cell styles number the theme lt1, dk1, lt2, dk2, accents…
    order = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"]
    return out, [out[n] for n in order]


def tinted(hexrgb, tint):
    if not tint:
        return hexrgb
    r, g, b = (int(hexrgb[i:i + 2], 16) / 255 for i in (0, 2, 4))
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    l = l * (1 + tint) if tint < 0 else l * (1 - tint) + tint
    r, g, b = colorsys.hls_to_rgb(h, max(0, min(1, l)), s)
    return "%02X%02X%02X" % (round(r * 255), round(g * 255), round(b * 255))


class Colours:
    def __init__(self, theme_list):
        self.theme = theme_list

    def css(self, c, default=None):
        """An openpyxl Color as #RRGGBB, or None."""
        if c is None:
            return default
        try:
            if c.type == "rgb" and isinstance(c.rgb, str):
                # 00000000 is openpyxl's "not set" — a real black is FF000000.
                if c.rgb == "00000000":
                    return default
                return "#" + c.rgb[-6:]
            if c.type == "indexed":
                i = c.indexed
                if i in (64, 65):              # system foreground / background
                    return default
                if i is not None and i < len(COLOR_INDEX):
                    return "#" + COLOR_INDEX[i][-6:]
            if c.type == "theme" and c.theme is not None and c.theme < len(self.theme):
                return "#" + tinted(self.theme[c.theme], c.tint or 0)
        except Exception:
            pass
        return default


# ─── Styles ──────────────────────────────────────────────────────

class Styles:
    def __init__(self, colours):
        self.colours = colours
        self.list = []
        self.index = {}

    def add(self, st):
        key = json.dumps(st, sort_keys=True)
        if key not in self.index:
            self.index[key] = len(self.list)
            self.list.append(st)
        return self.index[key]

    def side(self, s):
        if s is None or s.style is None:
            return None
        return [s.style, self.colours.css(s.color, "#000000")]

    def of_cell(self, c):
        f, fill, b, al = c.font, c.fill, c.border, c.alignment
        st = {}
        if f is not None:
            font = {}
            if f.b: font["b"] = 1
            if f.i: font["i"] = 1
            if f.u: font["u"] = 1
            if f.sz: font["sz"] = float(f.sz)
            if f.name: font["name"] = f.name
            col = self.colours.css(f.color)
            if col and col.upper() != "#000000": font["color"] = col
            st["font"] = font
        if fill is not None and fill.fill_type == "solid":
            col = self.colours.css(fill.fgColor)
            if col: st["fill"] = col
        border = {}
        for k in ("left", "right", "top", "bottom"):
            s = self.side(getattr(b, k))
            if s: border[k[0]] = s
        if border: st["border"] = border
        if al is not None:
            a = {}
            if al.horizontal and al.horizontal != "general": a["h"] = al.horizontal
            if al.vertical: a["v"] = al.vertical
            if al.wrap_text: a["wrap"] = 1
            if al.text_rotation: a["rot"] = al.text_rotation
            if al.indent: a["indent"] = al.indent
            if al.shrink_to_fit: a["shrink"] = 1
            if a: st["align"] = a
        if c.number_format and c.number_format != "General":
            st["fmt"] = c.number_format
        return self.add(st)

    def of_dxf(self, dxf):
        st = {}
        if dxf is None:
            return self.add(st)
        if dxf.font is not None:
            font = {}
            if dxf.font.b is not None: font["b"] = 1 if dxf.font.b else 0
            if dxf.font.i is not None: font["i"] = 1 if dxf.font.i else 0
            col = self.colours.css(dxf.font.color)
            if col: font["color"] = col
            if font: st["font"] = font
        if dxf.fill is not None:
            col = self.colours.css(dxf.fill.bgColor) or self.colours.css(dxf.fill.fgColor)
            if col: st["fill"] = col
        if dxf.border is not None:
            border = {}
            for k in ("left", "right", "top", "bottom"):
                s = self.side(getattr(dxf.border, k))
                if s: border[k[0]] = s
            if border: st["border"] = border
        return self.add(st)


# ─── Grid ────────────────────────────────────────────────────────

def col_px(width):
    # Excel's own conversion for a 7-pixel maximum digit width (Arial 10).
    return int(((256 * width + int(128 / 7)) / 256) * 7)


def grid(ws, max_row, max_col):
    fmt = ws.sheet_format
    default_w = col_px(fmt.defaultColWidth or 8.43)
    default_h = (fmt.defaultRowHeight or 15) * 96 / 72
    cols = [default_w] * (max_col + 1)
    for key, d in ws.column_dimensions.items():
        lo, hi = d.min or 0, d.max or 0
        for c in range(lo, min(hi, max_col) + 1):
            if c >= 1:
                cols[c] = 0 if d.hidden else (col_px(d.width) if d.width else default_w)
    rows = [default_h] * (max_row + 1)
    for r, d in ws.row_dimensions.items():
        if 1 <= r <= max_row:
            rows[r] = 0 if d.hidden else (d.ht * 96 / 72 if d.ht else default_h)
    cols[0] = rows[0] = 0
    return [round(x, 2) for x in cols], [round(x, 2) for x in rows]


# ─── Drawings ────────────────────────────────────────────────────

def rels_of(z, path):
    p = path.rsplit("/", 1)
    rp = "%s/_rels/%s.rels" % (p[0], p[1])
    if rp not in z.namelist():
        return {}
    x = ET.fromstring(z.read(rp))
    out = {}
    for r in x:
        tgt = r.get("Target")
        if not tgt.startswith("/"):
            base = p[0].split("/")
            for part in tgt.split("/"):
                if part == "..":
                    base.pop()
                else:
                    base.append(part)
            tgt = "/".join(base)
        out[r.get("Id")] = tgt.lstrip("/")
    return out


def colour_of(el, theme_map):
    """A DrawingML fill or line colour, as #RRGGBB, None for none."""
    if el is None:
        return None
    if el.find("a:noFill", NS) is not None:
        return "none"
    sf = el.find("a:solidFill", NS)
    if sf is None:
        return None
    c = sf.find("a:srgbClr", NS)
    if c is not None:
        val = c.get("val")
    else:
        c = sf.find("a:schemeClr", NS)
        if c is not None:
            name = {"tx1": "dk1", "bg1": "lt1", "tx2": "dk2", "bg2": "lt2"}.get(c.get("val"), c.get("val"))
            val = theme_map.get(name, "000000")
        else:
            c = sf.find("a:sysClr", NS) or sf.find("a:prstClr", NS)
            if c is None:
                return None
            val = c.get("lastClr") or {"black": "000000", "white": "FFFFFF", "red": "FF0000", "blue": "0000FF"}.get(c.get("val"), "000000")
    for mod in c:
        tag = mod.tag.split("}")[1]
        if tag in ("lumMod", "lumOff", "shade", "tint"):
            r, g, b = (int(val[i:i + 2], 16) / 255 for i in (0, 2, 4))
            h, l, s = colorsys.rgb_to_hls(r, g, b)
            amt = int(mod.get("val")) / 100000
            if tag == "lumMod": l *= amt
            elif tag == "lumOff": l += amt
            elif tag == "shade": l *= amt
            elif tag == "tint": l = l * amt + (1 - amt)
            r, g, b = colorsys.hls_to_rgb(h, max(0, min(1, l)), s)
            val = "%02X%02X%02X" % (round(r * 255), round(g * 255), round(b * 255))
    return "#" + val.upper()


def xfrm(el):
    x = el.find("a:xfrm", NS)
    if x is None:
        return None
    off, ext = x.find("a:off", NS), x.find("a:ext", NS)
    d = {"x": int(off.get("x")), "y": int(off.get("y")), "w": int(ext.get("cx")), "h": int(ext.get("cy"))}
    if x.get("rot"): d["rot"] = int(x.get("rot")) / 60000
    if x.get("flipH") == "1": d["flipH"] = 1
    if x.get("flipV") == "1": d["flipV"] = 1
    ch_off, ch_ext = x.find("a:chOff", NS), x.find("a:chExt", NS)
    if ch_off is not None:
        d["chx"], d["chy"] = int(ch_off.get("x")), int(ch_off.get("y"))
        d["chw"], d["chh"] = int(ch_ext.get("cx")), int(ch_ext.get("cy"))
    return d


def shape_text(sp, theme_map):
    tx = sp.find("xdr:txBody", NS)
    if tx is None:
        return None
    paras = []
    for p in tx.findall("a:p", NS):
        algn = (p.find("a:pPr", NS).get("algn") if p.find("a:pPr", NS) is not None else None)
        runs = []
        for r in p.findall("a:r", NS):
            t = r.find("a:t", NS)
            if t is None or t.text is None:
                continue
            rp = r.find("a:rPr", NS)
            run = {"t": t.text}
            if rp is not None:
                if rp.get("sz"): run["sz"] = int(rp.get("sz")) / 100
                if rp.get("b") == "1": run["b"] = 1
                col = colour_of(rp, theme_map)
                if col and col != "none": run["color"] = col
            runs.append(run)
        paras.append({"algn": algn, "runs": runs})
    body = tx.find("a:bodyPr", NS)
    if not any(p["runs"] for p in paras):
        return None
    return {"paras": paras, "anchor": body.get("anchor") if body is not None else None}


def anchor_of(anchor):
    """Where a top-level drawing sits: the cells (and offsets) Excel ties
    it to. Positions are worked from these on the page's own grid, so a
    drawing stays on its cells whatever screen the workbook was saved on."""
    tag = anchor.tag.split("}")[1]
    def cell(el):
        return [int(el.find("xdr:row", NS).text) + 1, int(el.find("xdr:col", NS).text) + 1,
                int(el.find("xdr:rowOff", NS).text) / EMU_PX, int(el.find("xdr:colOff", NS).text) / EMU_PX]
    if tag == "twoCellAnchor":
        return {"from": cell(anchor.find("xdr:from", NS)), "to": cell(anchor.find("xdr:to", NS))}
    if tag == "oneCellAnchor":
        ext = anchor.find("xdr:ext", NS)
        return {"from": cell(anchor.find("xdr:from", NS)), "ext": [int(ext.get("cx")) / EMU_PX, int(ext.get("cy")) / EMU_PX]}
    if tag == "absoluteAnchor":
        pos, ext = anchor.find("xdr:pos", NS), anchor.find("xdr:ext", NS)
        return {"abs": [int(pos.get("x")) / EMU_PX, int(pos.get("y")) / EMU_PX, int(ext.get("cx")) / EMU_PX, int(ext.get("cy")) / EMU_PX]}
    return None


def walk(node, theme_map, media_of, out, anchor=None, parent=None):
    """Flatten a drawing tree. Each item keeps its anchor and, inside a
    group, the fraction of the group's box it fills."""
    for el in node:
        tag = el.tag.split("}")[1]
        if tag == "AlternateContent":
            # Newer drawings (the camera pictures among them) sit inside
            # mc:AlternateContent; the Choice is what Excel shows.
            choice = el.find("mc:Choice", NS)
            if choice is not None:
                walk(choice, theme_map, media_of, out, anchor, parent)
            continue
        if tag not in ("sp", "pic", "grpSp", "cxnSp"):
            continue
        nv = el.find(".//xdr:cNvPr", NS)
        if nv is not None and nv.get("hidden") == "1":
            continue
        name = nv.get("name") if nv is not None else ""
        if name.startswith("CommandButton"):
            continue
        sppr = el.find("xdr:spPr", NS) if tag != "grpSp" else el.find("xdr:grpSpPr", NS)
        box = xfrm(sppr) if sppr is not None else None
        if box is None:
            continue
        if parent is None:
            frac = [0.0, 0.0, 1.0, 1.0]
        else:
            # Child coordinates → the share of the group's box.
            pf, g = parent["frac"], parent["box"]
            cw, ch = (g.get("chw") or 1), (g.get("chh") or 1)
            f = [(box["x"] - g.get("chx", 0)) / cw, (box["y"] - g.get("chy", 0)) / ch, box["w"] / cw, box["h"] / ch]
            frac = [pf[0] + f[0] * pf[2], pf[1] + f[1] * pf[3], f[2] * pf[2], f[3] * pf[3]]
        if tag == "grpSp":
            walk(el, theme_map, media_of, out, anchor, {"frac": frac, "box": box})
            continue
        item = {"anchor": anchor, "frac": [round(v, 6) for v in frac]}
        for k in ("rot", "flipH", "flipV"):
            if k in box: item[k] = box[k]
        if tag == "pic":
            blip = el.find(".//a:blip", NS)
            cam = el.find(".//a14:cameraTool", NS)
            item["kind"] = "pic"
            item["src"] = media_of(blip.get(R_EMBED)) if blip is not None else None
            if cam is not None:
                item["camera"] = cam.get("cellRange")
            out.append(item)
            continue
        geom = sppr.find("a:prstGeom", NS)
        item["kind"] = "shape"
        item["geom"] = geom.get("prst") if geom is not None else "rect"
        fill = colour_of(sppr, theme_map)
        ln = sppr.find("a:ln", NS)
        line = colour_of(ln, theme_map) if ln is not None else None
        # Without spPr colours the shape takes its style's.
        style = el.find("xdr:style", NS)
        if fill is None and style is not None:
            sc = style.find("a:fillRef/a:schemeClr", NS)
            if sc is not None:
                fill = "#" + theme_map.get(sc.get("val"), "5B9BD5")
        if line is None and style is not None:
            sc = style.find("a:lnRef/a:schemeClr", NS)
            if sc is not None:
                line = "#" + theme_map.get(sc.get("val"), "000000")
        item["fill"] = fill or "none"
        item["line"] = line or ("#000000" if tag == "cxnSp" or item["geom"] == "line" else "none")
        if ln is not None and ln.get("w"):
            item["lw"] = int(ln.get("w")) / EMU_PX
        if ln is not None and ln.find("a:tailEnd", NS) is not None and ln.find("a:tailEnd", NS).get("type") not in (None, "none"):
            item["arrow"] = 1
        text = shape_text(el, theme_map)
        if text:
            item["text"] = text
        out.append(item)


def drawings_of(z, sheet_path, theme_map, media_of):
    rels = rels_of(z, sheet_path)
    out = []
    for target in rels.values():
        if "/drawings/drawing" not in target or target.endswith(".vml"):
            continue
        x = ET.fromstring(z.read(target))
        drels = rels_of(z, target)
        for anchor in x:
            if anchor.tag.endswith("AlternateContent"):
                choice = anchor.find("mc:Choice", NS)
                inner = list(choice) if choice is not None else []
            else:
                inner = [anchor]
            for a in inner:
                walk(a, theme_map, lambda rid: media_of(drels.get(rid)), out, anchor_of(a))
    return out


def ole_objects(z, sheet_path, media_of, ws_xml):
    """Embedded objects (the PLAN sheet's door plans) by the cell they sit in."""
    rels = rels_of(z, sheet_path)
    out = []
    for m in re.finditer(r'<oleObject [^>]*>.*?</oleObject>', ws_xml, re.S):
        o = m.group(0)
        pr = re.search(r'<objectPr [^>]*r:id="(rId\d+)"', o)
        frm = re.search(r'<from><xdr:col>(\d+)</xdr:col><xdr:colOff>(\d+)</xdr:colOff><xdr:row>(\d+)</xdr:row><xdr:rowOff>(\d+)</xdr:rowOff></from>', o)
        to = re.search(r'<to><xdr:col>(\d+)</xdr:col><xdr:colOff>(\d+)</xdr:colOff><xdr:row>(\d+)</xdr:row><xdr:rowOff>(\d+)</xdr:rowOff></to>', o)
        if not (pr and frm and to):
            continue
        out.append({
            "kind": "pic", "src": media_of(rels.get(pr.group(1))), "frac": [0, 0, 1, 1],
            "anchor": {
                "from": [int(frm.group(3)) + 1, int(frm.group(1)) + 1, int(frm.group(4)) / EMU_PX, int(frm.group(2)) / EMU_PX],
                "to": [int(to.group(3)) + 1, int(to.group(1)) + 1, int(to.group(4)) / EMU_PX, int(to.group(2)) / EMU_PX],
            },
        })
    return out


# ─── Media ───────────────────────────────────────────────────────

class Media:
    def __init__(self, z):
        self.z = z
        self.used = {}

    def __call__(self, target):
        if not target:
            return None
        name = target.split("/")[-1]
        stem, ext = name.rsplit(".", 1)
        out = stem + (".svg" if ext.lower() in ("emf", "wmf") else "." + ext.lower())
        self.used[target] = out
        return "media/" + out

    def write(self):
        dest = OUT / "media"
        if dest.exists():
            shutil.rmtree(dest)
        dest.mkdir(parents=True)
        vector = []
        with tempfile.TemporaryDirectory() as tmp:
            for target, out in self.used.items():
                data = self.z.read(target)
                if out.endswith(".svg"):
                    p = Path(tmp) / target.split("/")[-1]
                    p.write_bytes(data)
                    vector.append(p)
                else:
                    (dest / out).write_bytes(data)
            if vector:
                subprocess.run(["soffice", "--headless", "--convert-to", "svg", "--outdir", tmp] + [str(p) for p in vector],
                               check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=1800)
                for p in vector:
                    svg = (Path(tmp) / (p.stem + ".svg")).read_text()
                    # LibreOffice centres the drawing on an A4 page; its
                    # BoundingBox is the drawing's own frame — crop to it.
                    bb = re.search(r'<rect class="BoundingBox" stroke="none" fill="none" x="(-?\d+)" y="(-?\d+)" width="(\d+)" height="(\d+)"/>', svg)
                    if bb:
                        x, y, w, h = bb.groups()
                        svg = re.sub(r'width="210mm" height="297mm" viewBox="0 0 21000 29700"',
                                     'width="%s" height="%s" viewBox="%s %s %s %s"' % (int(w) / 100, int(h) / 100, x, y, w, h), svg, count=1)
                        svg = svg.replace('preserveAspectRatio="xMidYMid"', 'preserveAspectRatio="none"', 1)
                    (dest / (p.stem + ".svg")).write_text(svg)


# ─── Main ────────────────────────────────────────────────────────

def main(src):
    z = zipfile.ZipFile(src)
    theme_map, theme_list = theme_colours(z)
    colours = Colours(theme_list)
    styles = Styles(colours)
    media = Media(z)
    wb = openpyxl.load_workbook(src)

    wbx = z.read("xl/workbook.xml").decode()
    wrels = rels_of(z, "xl/workbook.xml")
    path_of = {name: wrels[rid] for name, rid in re.findall(r'<sheet name="([^"]+)" sheetId="\d+"(?: state="\w+")? r:id="(rId\d+)"', wbx)}

    sheets = {}
    for name in list(PAGES) + SOURCES:
        ws = wb[name]
        sheet_path = path_of[name]
        ws_xml = z.read(sheet_path).decode()
        max_row, max_col = ws.max_row + 2, ws.max_column + 2
        cols, rows = grid(ws, max_row, max_col)
        entry = {"cols": cols, "rows": rows, "merges": [str(m) for m in ws.merged_cells.ranges]}
        if name in PAGES:
            entry["pages"] = PAGES[name]
            ps = ws.page_setup
            entry["print"] = {
                "orientation": ps.orientation or "portrait",
                "scale": ps.scale,
                "fitWidth": ws.sheet_properties.pageSetUpPr.fitToPage if ws.sheet_properties.pageSetUpPr else False,
            }
            cells = {}
            for row in ws.iter_rows(min_row=1, max_row=ws.max_row):
                for c in row:
                    if c.has_style or c.value is not None:
                        s = styles.of_cell(c)
                        if s or c.value is not None:
                            cells[c.coordinate] = s
            entry["cells"] = cells
            cf = []
            for rng in ws.conditional_formatting:
                rules = []
                for rule in rng.rules:
                    if rule.type != "cellIs" or not rule.formula:
                        continue
                    rules.append({"op": rule.operator, "f": rule.formula[0], "style": styles.of_dxf(rule.dxf),
                                  "stop": 1 if rule.stopIfTrue else 0, "priority": rule.priority})
                if rules:
                    cf.append({"ranges": str(rng.sqref).split(), "rules": sorted(rules, key=lambda r: r["priority"])})
            entry["cf"] = cf
        entry["drawings"] = drawings_of(z, sheet_path, theme_map, media) + ole_objects(z, sheet_path, media, ws_xml)
        sheets[name] = entry

    OUT.mkdir(parents=True, exist_ok=True)
    media.write()
    data = {"sheets": sheets, "styles": styles.list}
    (OUT / "layout.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    print("sheets:", {k: len(v["drawings"]) for k, v in sheets.items()}, "styles:", len(styles.list), "media:", len(media.used))


if __name__ == "__main__":
    main(sys.argv[1])
