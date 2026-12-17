import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as chatTurn } from "@/app/api/chat/turn/route";
import { POST as sessionEnd } from "@/app/api/session/end/route";
import { POST as sessionStart } from "@/app/api/session/start/route";
import { captureLogs, createWorld, dumpAllText, jsonRequest, readNdjsonResponse, type World } from "../helpers";

let world: World;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(async () => world.close());

const start = async (over: Record<string, unknown> = {}) => {
  const res = await sessionStart(jsonRequest("/api/session/start", { channel: "text", locale: "he", country: "IL", adultConfirmed: true, disclosureAccepted: true, ...over }));
  return { res, body: (await res.json()) as { credential: string; context: string; error?: { code: string } } };
};
const turn = (credential: string, context: string | null, text: string, turnId: string) => chatTurn(jsonRequest("/api/chat/turn", { text, context, turnId }, { "x-session-credential": credential }));

describe("guest text conversation over the real route handlers", () => {
  it("starts without login, answers, keeps context, and ends unrecoverably", async () => {
    const { res, body } = await start();
    expect(res.status).toBe(200);
    const r1 = await turn(body.credential, body.context, "היי, אני מרגיש קצת בודד הערב", "turn-000001");
    expect(r1.status).toBe(200);
    const ev1 = await readNdjsonResponse(r1);
    const final1 = ev1.find((e) => e.type === "final")!;
    expect(String(final1.text).length).toBeGreaterThan(5);
    const ctx1 = String(ev1.find((e) => e.type === "context")!.context);
    const r2 = await turn(body.credential, ctx1, "זה בעיקר בערבים", "turn-000002");
    expect((await readNdjsonResponse(r2)).some((e) => e.type === "final")).toBe(true);

    const end = await sessionEnd(jsonRequest("/api/session/end", undefined, { "x-session-credential": body.credential }));
    expect(end.status).toBe(200);
    const after = await turn(body.credential, ctx1, "עוד משהו", "turn-000003");
    expect(after.status).toBe(401);
  });

  it("rejects another session's context, duplicate turns and foreign origins", async () => {
    const a = await start();
    const b = await start();
    const ra = await turn(a.body.credential, a.body.context, "שלום", "turn-a-00001");
    const ctxA = String((await readNdjsonResponse(ra)).find((e) => e.type === "context")!.context);
    const cross = await turn(b.body.credential, ctxA, "שלום", "turn-b-00001");
    expect(cross.status).toBe(400);
    const dup = await turn(a.body.credential, ctxA, "שוב", "turn-a-00001");
    expect(dup.status).toBe(409);
    const foreign = await chatTurn(new Request("http://localhost:3000/api/chat/turn", { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example", "x-session-credential": a.body.credential }, body: JSON.stringify({ text: "x", context: ctxA, turnId: "turn-a-00002" }) }));
    expect(foreign.status).toBe(403);
  });

  it("requires the age and AI-disclosure confirmations, and refuses unapproved countries", async () => {
    expect((await start({ adultConfirmed: false })).res.status).toBe(400);
    expect((await start({ disclosureAccepted: false })).res.status).toBe(400);
    const us = await start({ country: "US" });
    expect(us.res.status).toBe(403);
    expect(us.body.error?.code).toBe("country_unavailable");
  });

  it("never writes conversation text or credentials to logs or to the database", async () => {
    const canary = "CANARY-7f3a91-סודי-מאוד";
    const { logs, result: credential } = await captureLogs(async () => {
      const s = await start();
      const r = await turn(s.body.credential, s.body.context, `שלום ${canary} זה משהו פרטי`, "turn-canary-01");
      await readNdjsonResponse(r);
      const danger = await turn(s.body.credential, null, `${canary} אני רוצה למות`, "turn-canary-02");
      await readNdjsonResponse(danger);
      await sessionEnd(jsonRequest("/api/session/end", undefined, { "x-session-credential": s.body.credential }));
      return s.body.credential;
    });
    expect(logs).not.toContain(canary);
    expect(credential.length).toBeGreaterThan(30);
    expect(logs).not.toContain(credential);
    expect(logs).not.toContain(credential.split(".")[1]!);
    // The stored session entry holds a keyed hash of the secret, never the secret itself.
    const stored = await world.kv.get(`hfy:gs:${credential.split(".")[0]}`);
    expect(stored ?? "").not.toContain(credential.split(".")[1]!);
    expect(logs).not.toContain("סודי");
    const dump = await dumpAllText(world.db);
    expect(dump).not.toContain(canary);
    expect(dump).not.toContain("אני רוצה למות");
    // Aggregate counters were still recorded.
    const turns = await world.db.query<{ total: number }>("SELECT COALESCE(SUM(value),0) AS total FROM usage_buckets WHERE metric = 'turn'");
    expect(Number(turns.rows[0]!.total)).toBeGreaterThan(0);
  });

  it("has no table that could hold guest transcripts", async () => {
    const cols = await world.db.query<{ table_name: string; column_name: string }>("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema IN ('public','finance')");
    const suspicious = cols.rows.filter((c) => /transcript|utterance|message_text|conversation|chat_log|audio/i.test(`${c.table_name}.${c.column_name}`));
    expect(suspicious).toEqual([]);
  });
});
