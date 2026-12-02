// ─────────────────────────────────────────────────────────────────
// Who is asking — settled by Firestore, not by us
// ─────────────────────────────────────────────────────────────────
// The caller's own sign-in token is used to read their profile, so
// Google verifies the token and the security rules decide what may be
// read. A forged token gets nowhere, and a real one belonging to someone
// who is not staff reads back a role that is not "staff". Shared by the
// routes that hand out prices (steel doors, auto doors).
// ─────────────────────────────────────────────────────────────────

const PROJECT = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "mf-specification-tool";

/** The subject a token claims to be. Unverified — Firestore checks it. */
function claimedUid(idToken) {
  try {
    const payload = idToken.split(".")[1];
    const json = Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    return JSON.parse(json).user_id ?? JSON.parse(json).sub ?? null;
  } catch {
    return null;
  }
}

/** The caller's role ("staff", "trade"…), or null if not signed in. */
export async function roleOf(idToken) {
  const uid = claimedUid(idToken);
  if (!uid) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/users/${uid}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const doc = await res.json();
  return doc?.fields?.role?.stringValue ?? null;
}
