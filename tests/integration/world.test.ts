import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as chatTurn } from "@/app/api/chat/turn/route";
import { POST as sessionEnd } from "@/app/api/session/end/route";
import { POST as sessionStart } from "@/app/api/session/start/route";
import { POST as voiceTurn } from "@/app/api/voice/turn/route";
import { POST as realtimeCredential } from "@/app/api/voice/realtime-credential/route";
import { POST as realtimeTurn } from "@/app/api/voice/realtime-turn/route";
import { POST as realtimeUsage } from "@/app/api/voice/realtime-usage/route";
import { captureLogs, createWorld, dumpAllText, jsonRequest, readNdjsonResponse, reconfigure, type World } from "../helpers";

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

describe("voice call over the real route handler", () => {
  const voice = (credential: string, context: string, turnId: string, text: string, pcm: boolean) => {
    const form = new FormData();
    form.set("turnId", turnId);
    form.set("epoch", "0");
    form.set("audio", new Blob([new Uint8Array(3200)], { type: "audio/webm" }), "turn.webm");
    form.set("context", context);
    form.set("fakeTranscript", text); // read only by the simulated transcriber
    if (pcm) form.set("pcm", "1");
    return voiceTurn(new Request("http://localhost:3000/api/voice/turn", { method: "POST", headers: { origin: "http://localhost:3000", "x-session-credential": credential }, body: form }));
  };
  it("streams speech as ordered PCM chunks when the client asks for it, and complete clips otherwise", async () => {
    const a = await start({ channel: "voice" });
    const streamed = await readNdjsonResponse(await voice(a.body.credential, a.body.context, "voice-pcm-0001", "היה לי יום ארוך. אני עייף מאוד. רציתי רק לדבר קצת.", true));
    const chunks = streamed.filter((e) => e.type === "audio_chunk");
    expect(chunks.length).toBeGreaterThan(1);
    expect(streamed.some((e) => e.type === "audio")).toBe(false);
    // Whole 16-bit samples only, a known sample rate, and sentences never interleave.
    for (const c of chunks) {
      expect(Buffer.from(String(c.data), "base64").length % 2).toBe(0);
      expect(c.rate).toBe(24_000);
    }
    const order = streamed.filter((e) => e.type === "audio_chunk" || e.type === "audio_end").map((e) => `${e.type === "audio_end" ? "end" : "chunk"}:${e.index}`);
    const firstEnd = (i: number) => order.indexOf(`end:${i}`);
    const indexes = [...new Set(chunks.map((c) => Number(c.index)))];
    expect(indexes).toEqual(indexes.map((_, i) => i));
    for (const i of indexes.slice(1)) expect(order.indexOf(`chunk:${i}`)).toBeGreaterThan(firstEnd(i - 1));
    // The sentence text travels once, with the first chunk of that sentence.
    for (const i of indexes) expect(chunks.filter((c) => c.index === i && typeof c.text === "string").length).toBe(1);
    // Everything spoken is emitted before the final event.
    const types = streamed.map((e) => e.type);
    expect(types.lastIndexOf("audio_end")).toBeLessThan(types.indexOf("final"));

    const b = await start({ channel: "voice" });
    const clips = await readNdjsonResponse(await voice(b.body.credential, b.body.context, "voice-clip-0001", "היה לי יום ארוך. אני עייף מאוד.", false));
    expect(clips.some((e) => e.type === "audio_chunk")).toBe(false);
    expect(clips.filter((e) => e.type === "audio").map((e) => e.index)).toEqual(clips.filter((e) => e.type === "audio").map((_, i) => i));
  });
});

describe("live speech-to-speech call: credential, safety gate and metering", () => {
  const post = (handler: (req: Request) => Promise<Response>, path: string, credential: string, body: unknown = {}) => handler(jsonRequest(path, body, { "x-session-credential": credential }));
  it("is refused unless the switch is on, and never in production", async () => {
    const s = await start({ channel: "voice" });
    expect((await post(realtimeCredential, "/api/voice/realtime-credential", s.body.credential)).status).toBe(403);
    expect((await post(realtimeTurn, "/api/voice/realtime-turn", s.body.credential, { text: "שלום", turnId: "rt-off-0001" })).status).toBe(403);
    expect((await realtimeCredential(jsonRequest("/api/voice/realtime-credential", {}))).status).toBe(401);
  });
  it("lets the model answer ordinary speech, replaces risky speech with the reviewed text, and stores no transcript", async () => {
    reconfigure({ FLAG_REALTIME_VOICE: "true" });
    try {
      const s = await start({ channel: "voice" });
      const cred = await post(realtimeCredential, "/api/voice/realtime-credential", s.body.credential);
      expect(cred.status).toBe(200);
      const c = (await cred.json()) as { clientSecret: string; simulated: boolean; allowedPhones: string[]; fallbacks: Record<string, string> };
      expect(c.simulated).toBe(true);
      expect(c.clientSecret).toMatch(/^fake_rt_/);
      expect(c.fallbacks.blocked_identity).toContain("בינה מלאכותית");
      expect(c.allowedPhones.length).toBeGreaterThan(0);

      const ordinary = await readNdjsonResponse(await post(realtimeTurn, "/api/voice/realtime-turn", s.body.credential, { text: "היה לי יום ארוך בעבודה CANARY-RT-7731", turnId: "rt-turn-0001" }));
      expect(ordinary.map((d) => [d.phase, d.action])).toEqual([["fast", "free"]]);
      expect((await post(realtimeTurn, "/api/voice/realtime-turn", s.body.credential, { text: "שוב", turnId: "rt-turn-0001" })).status).toBe(409);

      const risky = await readNdjsonResponse(await post(realtimeTurn, "/api/voice/realtime-turn", s.body.credential, { text: "אני חושב לפגוע בעצמי", turnId: "rt-turn-0002" }));
      expect(risky[0]).toMatchObject({ phase: "fast", action: "reviewed", reviewedKey: "self_harm_ask", panel: "offer" });
      expect(String(risky[0]!.text).length).toBeGreaterThan(20);
      expect(String(risky[0]!.instructions)).toContain("LIVE CALL"); // standing instructions follow the new safety state

      const stop = await readNdjsonResponse(await post(realtimeTurn, "/api/voice/realtime-turn", s.body.credential, { text: "עצור", turnId: "rt-turn-0003" }));
      expect(stop[0]).toMatchObject({ action: "reviewed", reviewedKey: "stop_ack", stop: true });
      const silence = await readNdjsonResponse(await post(realtimeTurn, "/api/voice/realtime-turn", s.body.credential, { text: "   ", turnId: "rt-turn-0004" }));
      expect(silence[0]).toMatchObject({ action: "silent" });

      expect((await post(realtimeUsage, "/api/voice/realtime-usage", s.body.credential, { audioIn: 1200, audioOut: 2400, textIn: 300, textOut: 80 })).status).toBe(200);
      expect((await post(realtimeUsage, "/api/voice/realtime-usage", s.body.credential, { audioIn: -5, audioOut: 1, textIn: 1, textOut: 1 })).status).toBe(400);
      const metered = await world.db.query<{ unit: string; simulated: boolean; quantity: number }>("SELECT unit, simulated, quantity FROM cost_buckets WHERE unit LIKE 'realtime_%' ORDER BY unit");
      expect(metered.rows.map((r) => r.unit)).toEqual(["realtime_audio_input_tokens", "realtime_audio_output_tokens", "realtime_text_input_tokens", "realtime_text_output_tokens"]);
      expect(metered.rows.every((r) => r.simulated)).toBe(true);
      expect(await dumpAllText(world.db)).not.toContain("CANARY-RT-7731");

      reconfigure({ FLAG_REALTIME_VOICE: "true", FLAG_VOICE: "false" });
      expect((await post(realtimeCredential, "/api/voice/realtime-credential", s.body.credential)).status).toBe(403);
    } finally {
      reconfigure({});
    }
  });
});
