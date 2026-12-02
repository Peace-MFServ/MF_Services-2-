"""
Portalp estimating workbook -> data the Auto Doors portal runs.

The portal does not re-implement the Portalp workbook: it runs the
workbook's own formulas, unchanged, on the server (lib/server/portalp).
This script reads the .xlsm once and writes what the engine needs:

  lib/server/portalp/workbook.json   every cell: constants and formulas,
                                     the defined names, the dropdowns
  lib/server/portalp/cached.json     what Excel last calculated for every
                                     formula cell, for the exact-match test

Run it again whenever Norman updates the spreadsheet (new Portalp prices,
a changed rule), then commit the two files:

  python3 scripts/portalp/extract_workbook.py path/to/PORTALP.xlsm
"""

import datetime
import json
import re
import sys
import zipfile
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "lib" / "server" / "portalp"

EPOCH = datetime.datetime(1899, 12, 30)


def serial(v):
    """Excel stores dates as day numbers; formulas compare them as such."""
    if isinstance(v, datetime.datetime):
        d = v - EPOCH
        return d.days + d.seconds / 86400
    if isinstance(v, datetime.date):
        return (datetime.datetime(v.year, v.month, v.day) - EPOCH).days
    if isinstance(v, datetime.time):
        return (v.hour * 3600 + v.minute * 60 + v.second) / 86400
    return v


def plain(v):
    v = serial(v)
    if isinstance(v, float) and v.is_integer():
        return int(v)
    return v


def dropdowns(path):
    """Form-control dropdowns and checkboxes: which cell each writes its
    choice to, and which range lists its options."""
    z = zipfile.ZipFile(path)
    wb = z.read("xl/workbook.xml").decode()
    rels = z.read("xl/_rels/workbook.xml.rels").decode()
    out = []
    for name, rid in re.findall(r'<sheet name="([^"]+)" sheetId="\d+"(?: state="\w+")? r:id="(rId\d+)"', wb):
        m = re.search(r'Id="%s"[^>]*Target="([^"]+)"' % rid, rels) or re.search(r'Target="([^"]+)"[^>]*Id="%s"' % rid, rels)
        sheet_file = m.group(1).split("/")[-1]
        rel_path = "xl/worksheets/_rels/%s.rels" % sheet_file
        if rel_path not in z.namelist():
            continue
        srels = z.read(rel_path).decode()
        sx = z.read("xl/worksheets/" + sheet_file).decode()
        for rid2, target in re.findall(r'Id="(rId\d+)"[^>]*Target="\.\./ctrlProps/(ctrlProp\d+\.xml)"', srels):
            props = z.read("xl/ctrlProps/" + target).decode()
            kind = re.search(r'objectType="([^"]+)"', props).group(1)
            if kind not in ("Drop", "CheckBox"):
                continue
            ctl = re.search(r'<control [^>]*r:id="%s"[^>]*name="([^"]*)".*?<xdr:from><xdr:col>(\d+)</xdr:col>.*?<xdr:row>(\d+)</xdr:row>' % rid2, sx, re.S)
            link = re.search(r'fmlaLink="([^"]*)"', props)
            rng = re.search(r'fmlaRange="([^"]*)"', props)
            out.append({
                "id": target.replace(".xml", ""),
                "kind": "select" if kind == "Drop" else "checkbox",
                "sheet": name,
                "anchor": [int(ctl.group(3)), int(ctl.group(2))] if ctl else None,
                "link": link.group(1).replace("$", "") if link else None,
                "range": rng.group(1).replace("$", "") if rng else None,
            })
    return out


def main(src):
    wb = openpyxl.load_workbook(src)
    cached = openpyxl.load_workbook(src, data_only=True)
    sheets, values = [], {}
    for ws in wb.worksheets:
        consts, formulas, vals = {}, {}, {}
        for row in ws.iter_rows():
            for c in row:
                v = c.value
                if v is None:
                    continue
                if isinstance(v, str) and v.startswith("="):
                    formulas[c.coordinate] = v[1:]
                    vals[c.coordinate] = plain(cached[ws.title][c.coordinate].value)
                elif hasattr(v, "text"):           # an array formula object
                    formulas[c.coordinate] = str(v.text).lstrip("=")
                    vals[c.coordinate] = plain(cached[ws.title][c.coordinate].value)
                else:
                    consts[c.coordinate] = plain(v)
        sheets.append({"name": ws.title, "state": ws.sheet_state, "values": consts, "formulas": formulas})
        values[ws.title] = vals

    names = {n: d.attr_text for n, d in wb.defined_names.items()}
    OUT.mkdir(parents=True, exist_ok=True)
    data = {
        "source": Path(src).name,
        "sheets": sheets,
        "names": names,
        "controls": dropdowns(src),
    }
    (OUT / "workbook.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), default=str))
    (OUT / "cached.json").write_text(json.dumps(values, ensure_ascii=False, separators=(",", ":"), default=str))
    n = sum(len(s["formulas"]) for s in sheets)
    print(f"{len(sheets)} sheets, {n} formulas, {len(names)} names, {len(data['controls'])} controls")


if __name__ == "__main__":
    main(sys.argv[1])
