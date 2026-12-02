import { describe, it, expect } from "vitest";
import { buildForm, blankInputs, cleanInputs, INPUT_KEYS } from "../server/portalp/form";
import { savedValue } from "../server/portalp/engine";

// The Auto Doors screen: the workbook's questions, its guidance and its
// price, for a new job and for the job the workbook was saved with.

const TODAY = 46352;
const saved = () => Object.fromEntries(INPUT_KEYS.map(k => {
  const i = k.lastIndexOf("!");
  return [k, savedValue(k.slice(0, i), k.slice(i + 1)) ?? ""];
}));
const nextFields = form => form.steps.flatMap(s => (s.fields ?? []).filter(f => f.next).map(f => f.id));

describe("Auto Doors form", () => {
  it("prices the saved job exactly as the workbook does", () => {
    const form = buildForm(saved(), { today: TODAY });
    expect(form.status).toBe("OK");
    expect(form.defects).toEqual([]);
    expect(form.price.total).toBeCloseTo(27226.1763584, 6);
    expect(form.summary.model).toBe("RS · Double");
    expect(nextFields(form)).toEqual([]);
  });

  it("starts a new job by asking for the customer (as Excel does) and the supply type", () => {
    const form = buildForm({}, { today: TODAY });
    expect(nextFields(form)).toEqual(["customer", "supply"]);
    expect(form.steps.find(s => s.id === "job").next).toBe(true);
    // Questions that do not apply yet stay on screen, greyed, by name.
    const door = form.steps.find(s => s.id === "door").fields;
    expect(door.length).toBeGreaterThan(10);
    expect(door.filter(f => f.id !== "supply").every(f => f.inactive)).toBe(true);
    expect(door.find(f => f.id === "model").label).toBe("Model");
  });

  it("lets the door be done before the customer and reference", () => {
    const inputs = blankInputs();
    const order = [];
    const answers = { supply: 2, doorsTotal: 4, doorsHere: 4, model: 1, operator: 1 };
    for (let i = 0; i < 5; i++) {
      const form = buildForm(inputs, { today: TODAY });
      const fields = form.steps.flatMap(s => s.fields ?? []);
      expect(fields.find(x => x.id === "customer").next).toBe(true);   // still asked for
      const f = fields.find(x => x.next && !x.required);
      order.push(f.id);
      inputs[f.key] = answers[f.id];
    }
    expect(order).toEqual(["supply", "doorsTotal", "doorsHere", "model", "operator"]);
    const form = buildForm(inputs, { today: TODAY });
    expect(form.missing).toEqual(["Customer", "Reference"]);
    expect(buildForm(saved(), { today: TODAY }).missing).toEqual([]);
  });

  it("moves the guidance on as each answer goes in", () => {
    const inputs = blankInputs();
    const order = [];
    const answers = { customer: "Test Co", reference: "Job 1", supply: 1, doorsTotal: 1, doorsHere: 1, model: 3 };
    for (let i = 0; i < 6; i++) {
      const form = buildForm(inputs, { today: TODAY });
      const f = form.steps.flatMap(s => s.fields ?? []).find(x => x.next);
      order.push(f.id);
      inputs[f.key] = answers[f.id];
    }
    expect(order).toEqual(["customer", "reference", "supply", "doorsTotal", "doorsHere", "model"]);
  });

  it("keeps typed text as typed and reads numbers as Excel would", () => {
    const out = cleanInputs({ "Final Offer!E8": "0871234567", "Données!Q11": " 3000 " });
    expect(out["Final Offer!E8"]).toBe("0871234567");
    expect(out["Données!Q11"]).toBe(3000);
  });

  it("flags a structural opening outside the drawing's range", () => {
    const inputs = { ...saved(), "Données!Q11": 9000 };
    const form = buildForm(inputs, { today: TODAY });
    expect(form.status).toBe("NOK");
    expect(form.defects.length).toBeGreaterThan(0);
  });
});
