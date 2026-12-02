// The Auto Doors portal prices with the Portalp workbook's own formulas,
// run on the server. These tests hold the engine to Excel:
//
//  - every one of the workbook's 16,348 formula cells must come out as
//    Excel last calculated it for the saved job (ETB Cork, Morrisons
//    Island Campus), to the cent and to the word;
//  - four other door set-ups must price as an independent spreadsheet
//    (LibreOffice, recalculating the real workbook) priced them;
//  - the Excel rules the workbook leans on — blank cells, lookups that
//    find nothing, empty lookups joined to text — behave as Excel's do.

import { describe, it, expect } from "vitest"
import CACHED from "../server/portalp/cached.json"
import { Calculation, formulaCells, BLANK } from "../server/portalp/engine"
import { parse, evaluate, isError } from "../server/portalp/formula"

const SAVED_ON = 46352   // the day the workbook was last calculated (TODAY())

const same = (got, want) => {
  if (want === null || want === undefined) return got === BLANK || got === ""
  if (isError(got)) return got.code === want
  if (typeof want === "number") return typeof got === "number" && Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want))
  return got === want
}

describe("the Portalp engine against Excel", () => {
  it("reproduces every formula cell of the saved job", () => {
    const calc = new Calculation({}, { today: SAVED_ON })
    const wrong = []
    let n = 0
    for (const [s, a] of formulaCells()) {
      n++
      const got = calc.get(s, a)
      if (!same(got, CACHED[s][a])) wrong.push(`${s}!${a}`)
    }
    expect(n).toBe(16348)
    expect(wrong).toEqual([])
  })

  it("prices the saved job as the workbook does", () => {
    const calc = new Calculation({}, { today: SAVED_ON })
    // Portalp cost × (1 + 60% mark-up) + €1,500 installation × 4 doors.
    expect(calc.get("Données", "AT32")).toBeCloseTo(27226.1763584, 6)
  })

  // Recalculated by LibreOffice from the real workbook with these inputs.
  const SET_UPS = [
    [{ "Matrix text!E7": 5, "Matrix text!E16": 1, "Matrix text!E22": 2 }, 19101.67552],       // LEANA, sliding, double
    [{ "Matrix text!E7": 1, "Matrix text!E16": 2, "Matrix text!E22": 2 }, 26754.0370688],     // RS breakout
    [{ "Matrix text!E2": 1 }, 28405.0048],                                                    // finished product
    [{ "Matrix text!E27": 1, "Matrix calcul!B74": 1, "Données!Q11": 2400, "Données!Q12": 1000, "Données!Q13": 2300 }, 26259.0979584],
  ]
  it.each(SET_UPS)("prices other set-ups as an independent spreadsheet does (%#)", (inputs, price) => {
    expect(new Calculation(inputs, { today: SAVED_ON }).get("Données", "AT32")).toBeCloseTo(price, 6)
  })
})

describe("Excel's rules", () => {
  const cells = { "S!A1": BLANK, "S!A2": "x", "S!B1": 7, "S!B2": BLANK }
  const ctx = {
    sheet: "S",
    cell: (s, r, c) => cells[`${s}!${String.fromCharCode(64 + c)}${r}`] ?? BLANK,
    name: () => null,
  }
  const run = f => evaluate(parse(f), ctx)

  it("treats a blank cell as both empty text and zero", () => {
    expect(run('A1=""')).toBe(true)
    expect(run("A1=0")).toBe(true)
    expect(run("A1+1")).toBe(1)
  })

  it("keeps text and numbers apart", () => {
    expect(run('"3000"=3000')).toBe(false)
    expect(run('"3000"*1')).toBe(3000)
  })

  it("says #N/A for a missing value before it checks the column", () => {
    expect(run("VLOOKUP(\"y\",A1:B2,3,0)").code).toBe("#N/A")
    expect(run("VLOOKUP(\"x\",A1:B2,3,0)").code).toBe("#REF!")
  })

  it("joins an empty lookup to text as nothing", () => {
    expect(run('"Leaf"&VLOOKUP("x",A2:B2,2,0)')).toBe("Leaf")
  })

  it("rounds as Excel shows the number", () => {
    expect(run("ROUND(2.675,2)")).toBe(2.68)
    expect(run("ROUNDUP(1.21,1)")).toBe(1.3)
    expect(run("ROUNDDOWN(-1.29,1)")).toBe(-1.2)
  })

  it("refuses a function the workbook has never used", () => {
    expect(() => run("SUMPRODUCT(B1:B2)")).toThrow(/does not support/)
  })
})
