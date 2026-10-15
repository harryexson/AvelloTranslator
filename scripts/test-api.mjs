import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import assert from "node:assert/strict";
const env = parseEnv(readFileSync(new URL("../.env", import.meta.url), "utf8"));
const base = process.env.AVELLO_TEST_API_URL || "http://127.0.0.1:8787";
async function call(path, body, token, method = "POST") {
  const r = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  return { status: r.status, data: await r.json() };
}
assert.equal((await call("/turn", {})).status, 401);
assert.equal((await call("/session", { accessCode: "invalid" })).status, 401);
const {
  data: { token },
} = await call("/session", { accessCode: env.AVELLO_TEST_ACCESS_CODE });
assert.ok(token);
assert.equal((await call("/turn", { pair: ["en", "en"] }, token)).status, 400);
const expandedLanguages = ["rw", "ny", "ig", "yo", "zu", "so", "am", "tum"];
for (const code of expandedLanguages) {
  const result = await call("/turn", {
    id: `language-check-${code}-${Date.now()}`,
    pair: ["en", code],
    source: "en",
    mode: "Everyday",
    text: "",
  }, token);
  assert.equal(result.status, 400);
  assert.equal(result.data.error, "Send a short message or supported recording.");
}
console.log(`PASS: API recognizes ${expandedLanguages.length} added languages`);
console.log("PASS: authorization and validation");
if (process.argv.includes("--live")) {
  const id = "integration-" + Date.now();
  const result = await call(
    "/turn",
    {
      id,
      pair: ["en", "es"],
      source: "en",
      mode: "Everyday",
      text: "Hello. The train leaves at three thirty.",
    },
    token,
  );
  if (result.status !== 200) {
    console.log("Live service result:", result.status, result.data.error);
    process.exitCode = 1;
  } else {
    assert.ok(result.data.translation);
    assert.ok(result.data.audio, "Speech synthesis did not return audio");
    const duplicate = await call(
      "/turn",
      {
        id,
        pair: ["en", "es"],
        source: "en",
        mode: "Everyday",
        text: "Hello. The train leaves at three thirty.",
      },
      token,
    );
    assert.deepEqual(duplicate.data, result.data);
    console.log(
      "PASS: real translation, generated speech, replay cache and idempotent retry",
    );
    console.log("Measured stage durations (ms):", result.data.timings);
    const heard = await call(
      "/turn",
      {
        id: id + "-audio",
        pair: ["en", "es"],
        source: "auto",
        mode: "Everyday",
        audio: result.data.audio,
        mime: "audio/mpeg",
      },
      token,
    );
    assert.equal(heard.status, 200, heard.data.error);
    assert.ok(heard.data.original);
    assert.ok(heard.data.audio);
    console.log(
      "PASS: real speech transcription → reverse translation → generated speech",
    );
    console.log("Audio round-trip durations (ms):", heard.data.timings);
  }
}
assert.equal((await call("/session", undefined, token, "DELETE")).status, 200);
assert.equal((await call("/turn", {}, token)).status, 401);
console.log("PASS: session deletion revokes access");
