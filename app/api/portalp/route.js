import { roleOf } from "../../../lib/server/staffRole";
import { buildForm, blankInputs } from "../../../lib/server/portalp/form";
import { buildPages } from "../../../lib/server/portalp/pages";

// ─────────────────────────────────────────────────────────────────
// POST /api/portalp — Auto Doors, MF staff only
// ─────────────────────────────────────────────────────────────────
// The Portalp workbook — its price lists and its rules — runs here, on
// the server. A request sends what has been typed and picked so far;
// the answer is the screen for that job (labels, options, what to fill
// in next, the parts and the price) and, when asked, the job's pages.
// Neither the workbook nor its price lists ever reach a browser.
// ─────────────────────────────────────────────────────────────────

export const dynamic = "force-dynamic";

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Malformed request." }, { status: 400 });
  }

  const { idToken, inputs, pages: wantPages } = body ?? {};
  if (typeof idToken !== "string" || !idToken) {
    return Response.json({ error: "Not signed in." }, { status: 401 });
  }

  let role;
  try {
    role = await roleOf(idToken);
  } catch {
    return Response.json({ error: "Could not confirm your account." }, { status: 503 });
  }
  if (!role) return Response.json({ error: "Not signed in." }, { status: 401 });
  if (role !== "staff") {
    return Response.json({ error: "Auto Doors is for MF Services staff." }, { status: 403 });
  }

  if (inputs != null && (typeof inputs !== "object" || Array.isArray(inputs))) {
    return Response.json({ error: "Malformed request." }, { status: 400 });
  }

  try {
    const { calc, ...form } = buildForm(inputs ?? blankInputs());
    return Response.json({ ...form, ...(wantPages ? { pages: buildPages(calc) } : {}) });
  } catch (err) {
    console.error("portalp", err);
    return Response.json({ error: "Could not work that out. Check the last change and try again." }, { status: 500 });
  }
}
