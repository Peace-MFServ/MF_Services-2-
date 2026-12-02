import { describe, it, expect, vi, afterEach } from "vitest";
import { roleOf } from "../server/staffRole";

// The role check asks Firestore with the caller's own token, and reuses
// an answer for that exact token for a short while so that a screen
// asking on every pick is not slowed by it.

const token = (uid, expInSeconds) => {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "RS256" })}.${b64({ user_id: uid, exp: Math.floor(Date.now() / 1000) + expInSeconds })}.sig-${uid}`;
};
const firestore = role => vi.fn(async () => ({ ok: true, json: async () => ({ fields: { role: { stringValue: role } } }) }));

afterEach(() => vi.unstubAllGlobals());

describe("roleOf", () => {
  it("asks Firestore once and reuses the answer for the same token", async () => {
    const fetch = firestore("staff");
    vi.stubGlobal("fetch", fetch);
    const t = token("a1", 3600);
    expect(await roleOf(t)).toBe("staff");
    expect(await roleOf(t)).toBe("staff");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not reuse an answer across different tokens", async () => {
    const fetch = firestore("trade");
    vi.stubGlobal("fetch", fetch);
    await roleOf(token("b1", 3600));
    await roleOf(token("b2", 3600));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("never remembers a refusal, nor past the token's expiry", async () => {
    const refused = vi.fn(async () => ({ ok: false, json: async () => ({}) }));
    vi.stubGlobal("fetch", refused);
    const t = token("c1", 3600);
    expect(await roleOf(t)).toBe(null);
    expect(await roleOf(t)).toBe(null);
    expect(refused).toHaveBeenCalledTimes(2);

    const fetch = firestore("staff");
    vi.stubGlobal("fetch", fetch);
    const expired = token("c2", -10);
    await roleOf(expired);
    await roleOf(expired);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
