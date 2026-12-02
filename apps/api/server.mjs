import { OpenAIProvider, interpret, ServiceError } from "./providers.mjs";
import { readFileSync, mkdirSync } from "node:fs";
import { parseEnv } from "node:util";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
const env = {
  ...parseEnv(readFileSync(new URL("../../.env", import.meta.url), "utf8")),
  ...process.env,
};
const key = env.OPENAI_API_KEY;
const access = env.AVELLO_TEST_ACCESS_CODE;
const configured = Boolean(key && !key.startsWith("sk-ant-") && access);
mkdirSync(new URL("./data/", import.meta.url), { recursive: true });
const db = new DatabaseSync(
  fileURLToPath(new URL("./data/usage.sqlite", import.meta.url)),
);
db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;");
db.exec(
  `CREATE TABLE IF NOT EXISTS usage (month TEXT PRIMARY KEY, turns INTEGER NOT NULL DEFAULT 0); CREATE TABLE IF NOT EXISTS usage_records (id TEXT PRIMARY KEY, created_at TEXT, state TEXT, recognition_seconds REAL, translation_tokens INTEGER, speech_characters INTEGER, transcription_ms INTEGER, translation_ms INTEGER, speech_ms INTEGER); CREATE TABLE IF NOT EXISTS organizations (id TEXT PRIMARY KEY, name TEXT NOT NULL); CREATE TABLE IF NOT EXISTS memberships (organization_id TEXT NOT NULL REFERENCES organizations(id), subject_id TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','admin','member')), PRIMARY KEY(organization_id,subject_id)); CREATE TABLE IF NOT EXISTS entitlements (subject_id TEXT NOT NULL, product_id TEXT NOT NULL, store TEXT NOT NULL CHECK(store IN ('apple','google')), transaction_id TEXT UNIQUE NOT NULL, expires_at TEXT, verified_at TEXT NOT NULL);`,
);
const sessions = new Map();
const hash = (v) => createHash("sha256").update(v).digest();
const equal = (a, b) => timingSafeEqual(hash(a), hash(b));
const codes = [
  "en",
  "es",
  "fr",
  "it",
  "de",
  "pt",
  "nl",
  "zh",
  "ja",
  "ko",
  "ar",
  "hi",
  "vi",
  "th",
  "tr",
  "el",
  "pl",
  "ru",
  "uk",
  "he",
  "id",
  "sv",
  "no",
  "da",
  "fi",
  "af", "hy", "az", "be", "bs", "bg", "ca", "hr", "cs", "et", "gl",
  "hu", "is", "kn", "kk", "lv", "lt", "mk", "ms", "mr", "mi", "ne",
  "fa", "ro", "rw", "sr", "sk", "sl", "so", "sw", "tl", "ta",
  "tum", "ur", "cy", "ig", "am", "ny", "yo", "zu",
];
const models = {
  stt: env.SPEECH_RECOGNITION_MODEL || "gpt-transcribe",
  translation: env.TRANSLATION_MODEL || "gpt-4.1-mini",
  tts: env.TEXT_TO_SPEECH_MODEL || "gpt-4o-mini-tts",
};
const send = (res, status, data) => {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
};
const adapter = new OpenAIProvider({ key, models });
const providers = {
  recognition: adapter,
  translation: adapter,
  speech: adapter,
  detection: adapter,
};
const attempts = new Map();
const normalizedIp = (value = "") => value.startsWith("::ffff:") ? value.slice(7) : value;
const isPrivateV4 = (value) => {
  const ip = normalizedIp(value);
  return /^10\.(?:\d{1,3}\.){2}\d{1,3}$/.test(ip) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(ip) ||
    /^172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(ip);
};
const sameDeviceTestSubnet = (remote, host) => {
  const client = normalizedIp(remote).split(".");
  const server = normalizedIp(host).split(".");
  return isPrivateV4(remote) && isPrivateV4(host) && client.length === 4 &&
    client.slice(0, 3).every((octet, index) => octet === server[index]);
};
const server = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  const allowedOrigin = env.AVELLO_WEB_ORIGIN || "http://127.0.0.1:8081";
  if (req.headers.origin === allowedOrigin) {
    res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
    res.setHeader("Vary", "Origin");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type",
    );
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }
  if (req.url === "/health")
    return send(res, 200, {
      ready: configured,
      service: "Speakira",
      purchasesEnabled: false,
    });
  try {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 6500000) {
        send(res, 413, { error: "Recording too large." });
        req.destroy();
        return;
      }
    }
    const body = raw ? JSON.parse(raw) : {};
    if (["/session", "/local-session", "/device-session"].includes(req.url) && req.method === "POST") {
      const localPreview=req.url==="/local-session";
      const deviceTest=req.url==="/device-session";
      if(localPreview && !(env.AVELLO_LOCAL_PREVIEW==="1" && ["127.0.0.1","::1","::ffff:127.0.0.1"].includes(req.socket.remoteAddress) && req.headers.origin===allowedOrigin && req.headers.host===`127.0.0.1:${env.PORT||8787}`))return send(res,403,{error:"Local preview connection is unavailable."});
      if(deviceTest && !(env.AVELLO_EXPO_GO_TEST==="1" && sameDeviceTestSubnet(req.socket.remoteAddress, env.API_HOST || "127.0.0.1")))return send(res,403,{error:"Automatic device sessions are available only in the local Expo Go test service."});
      if (!configured)
        return send(res, 503, {
          error: "Backend configuration is incomplete.",
        });
      const ip = req.socket.remoteAddress;
      const a = attempts.get(ip) || { count: 0, expires: Date.now() + 60000 };
      if (a.expires < Date.now()) {
        a.count = 0;
        a.expires = Date.now() + 60000;
      }
      a.count++;
      attempts.set(ip, a);
      if (a.count > 10)
        return send(res, 429, {
          error: "Too many connection attempts. Try again in a minute.",
        });
      if (
        !localPreview && !deviceTest && (typeof body.accessCode !== "string" ||
        !equal(body.accessCode, access))
      )
        return send(res, 401, { error: "Check your tester access code." });
      if(sessions.size>=100)return send(res,503,{error:'Test service is busy. Try again later.'});
      const token = randomBytes(32).toString("hex");
      sessions.set(hash(token).toString("hex"), {
        version: 0,
        contextAt: Date.now(),
        context: [],
        cache: new Map(),
        busy: false,
        deviceTest,
        turnCount: 0,
        expires: Date.now() + 86400000,
      });
      return send(res, 200, { token });
    }
    const id = hash(
      (req.headers.authorization || "").replace(/^Bearer /, ""),
    ).toString("hex");
    const session = sessions.get(id);
    if (!session || session.expires < Date.now())
      return send(res, 401, {
        error: "Reconnect to start a new secure session.",
      });
    if (req.method === "DELETE" && req.url === "/session") {
      session.operation?.abort();
      sessions.delete(id);
      return send(res, 200, { deleted: true });
    }
    if (req.method === "DELETE" && req.url === "/context") {
      session.operation?.abort();
      session.version++;
      session.context = [];
      session.cache.clear();
      return send(res, 200, { deleted: true });
    }
    if (req.method === "GET" && req.url === "/usage") {
      const used = db
        .prepare("SELECT turns FROM usage WHERE month=?")
        .get(new Date().toISOString().slice(0, 7));
      return send(res, 200, {
        used: used?.turns || 0,
        limit: Number(env.AVELLO_TEST_MONTHLY_TURNS || 300),
        unit: "attempted turns",
        scope: "shared private test allowance",
        purchasesEnabled: false,
      });
    }
    if (req.method === "POST" && req.url === "/turn") {
      if (
        !Array.isArray(body.pair) ||
        body.pair.length !== 2 ||
        body.pair[0] === body.pair[1] ||
        !body.pair.every((c) => codes.includes(c)) ||
        !["auto", ...body.pair].includes(body.source) ||
        typeof body.id !== "string" ||
        body.id.length > 100 ||
        typeof body.mode !== "string" ||
        body.mode.length > 40
      )
        return send(res, 400, { error: "Invalid conversation settings." });
      if (
        (typeof body.text !== "string" ||
          !body.text.trim() ||
          body.text.length > 4000) &&
        (!body.audio ||
          typeof body.audio !== "string" ||
          body.audio.length > 6000000 ||
          !["audio/mp4", "audio/webm", "audio/mpeg"].includes(body.mime))
      )
        return send(res, 400, {
          error: "Send a short message or supported recording.",
        });
      if (session.cache.has(body.id))
        return send(res, 200, session.cache.get(body.id));
      if (session.deviceTest && session.turnCount >= 50)
        return send(res, 429, { error: "This Expo Go test session has reached 50 turns. Reconnect to start a fresh test session." });
      if(db.prepare('SELECT id FROM usage_records WHERE id=?').get(id+':'+body.id))return send(res,409,{error:'This turn was already attempted. Start a new turn to retry.'});
      if (session.busy)
        return send(res, 409, {
          error: "Wait for the current turn to finish.",
        });
      const month = new Date().toISOString().slice(0, 7);
      db.prepare("INSERT OR IGNORE INTO usage(month) VALUES (?)").run(month);
      const debit = db
        .prepare("UPDATE usage SET turns=turns+1 WHERE month=? AND turns<?")
        .run(month, Number(env.AVELLO_TEST_MONTHLY_TURNS || 300));
      if (!debit.changes)
        return send(res, 429, {
          error:
            "The shared test allowance is used up. Ask the project owner to review usage.",
        });
      session.contextAt=Date.now();
      session.turnCount++;
      session.busy = true;
      const version = session.version;
      const operation = new AbortController();
      session.operation = operation;
      res.on("close", () => {
        if (!res.writableEnded) operation.abort();
      });
      const ledgerId = id + ":" + body.id;
      db.prepare(
        "INSERT OR IGNORE INTO usage_records(id,created_at,state) VALUES (?,?,?)",
      ).run(ledgerId, new Date().toISOString(), "attempted");
      try {
        const result = await interpret(
          body,
          session,
          providers,
          operation.signal,
        );
        if (sessions.has(id) && session.version === version) {
          session.cache.set(body.id, result);
          if (session.cache.size > 12)
            session.cache.delete(session.cache.keys().next().value);
        }
        db.prepare(
          "UPDATE usage_records SET state=?, recognition_seconds=?, translation_tokens=?, speech_characters=?, transcription_ms=?, translation_ms=?, speech_ms=? WHERE id=?",
        ).run(
          result.audio ? "completed" : "text_only",
          result.usage.recognitionSeconds,
          result.usage.translationTokens,
          result.usage.speechCharacters,
          result.timings.transcriptionMs,
          result.timings.translationMs,
          result.timings.speechMs,
          ledgerId,
        );
        console.log(
          JSON.stringify({
            event: "turn_completed",
            timings: result.timings,
            usage: result.usage,
          }),
        );
        send(res, 200, result);
      } finally {
        session.busy = false;
      }
      return;
    }
    send(res, 404, { error: "Not found." });
  } catch (e) {
    console.log(
      JSON.stringify({
        event: "request_failed",
        stage: e instanceof ServiceError ? e.stage : "request",
        status: e instanceof ServiceError ? e.status : 502,
      }),
    );
    send(res, e instanceof ServiceError ? e.status : 502, {
      error:
        e instanceof ServiceError
          ? e.message
          : "The request could not be completed. Please retry.",
    });
  }
});
setInterval(() => {
  for (const [k, v] of sessions) {if(v.expires<Date.now()){v.operation?.abort();sessions.delete(k);}else if(!v.busy&&v.contextAt<Date.now()-15*60*1000){v.context=[];v.cache.clear();}}
  try {db.prepare('DELETE FROM usage_records WHERE created_at<?').run(new Date(Date.now()-30*86400000).toISOString());}
  catch{console.log(JSON.stringify({event:'retention_cleanup_deferred',reason:'database_busy'}));}
  for (const [k, v] of attempts) if (v.expires < Date.now()) attempts.delete(k);
}, 60000).unref();
server.requestTimeout = 130000;
server.headersTimeout = 15000;
server.listen(Number(env.PORT || 8787), env.API_HOST || "127.0.0.1", () =>
  console.log(
    `Speakira API listening on port ${env.PORT || 8787}. Configured: ${configured}.`,
  ),
);
