// Fixture-chain test for systema-chain.
//
// Boots the real server against a throwaway DB with test authority keys and
// amendment heights chosen so one short chain crosses every rule generation:
//   idx 0        GENESIS
//   idx 1..7     Amendment 3 rules (base units, signed EDGE amounts)
//   idx 8..9     Amendment 5 rules (every MINT signs its settled amount)
//   idx 10       Amendment 2 rules (system co-signature woven into the hash)
// Then proves the door holds (dup act, dup spend ref, over-settle, bad sig,
// missing token) and that /verify catches direct DB tampering the door never saw.
//
// Runs inside the service image (deps live there, the host has none):
//   docker run --rm -v "$PWD":/repo -w /repo -e NODE_PATH=/app/node_modules \
//     docker-systema-chain npm test
const { test, before, after } = require("node:test")
const assert = require("node:assert/strict")
const { spawn, spawnSync } = require("node:child_process")
const crypto = require("node:crypto")
const fs = require("node:fs")
const path = require("node:path")
const os = require("node:os")
const Database = require("better-sqlite3")

const PORT = 4890
const BASE = `http://127.0.0.1:${PORT}`
const TOKEN = "test-write-token"
const SCALE = 100000000
const A5_HEIGHT = 8
const A2_HEIGHT = 10

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "chain-test-"))
const DB_PATH = path.join(TMP, "chain.db")

// ── test keys ───────────────────────────────────────────────────────────────
function keypair() {
  const pair = crypto.generateKeyPairSync("ed25519")
  const pub = pair.publicKey.export({ type: "spki", format: "der" }).toString("base64")
  const fp = crypto.createHash("sha256").update(Buffer.from(pub, "base64")).digest("hex")
  return { pub, fp, key: pair.privateKey }
}
const sign = (who, payload) => crypto.sign(null, Buffer.from(payload), who.key).toString("base64")

const system = keypair() // escrow authority / co-signer (ESCROW_SETTLER_FP override)
const alice = keypair()
const bob = keypair()
const mallory = keypair() // never registered; only ever used to forge

// ── HTTP helpers ────────────────────────────────────────────────────────────
async function post(route, body, opts = {}) {
  const headers = { "Content-Type": "application/json" }
  if (!opts.noToken) headers["x-chain-token"] = TOKEN
  const r = await fetch(`${BASE}${route}`, { method: "POST", headers, body: JSON.stringify(body) })
  return { status: r.status, json: await r.json().catch(() => ({})) }
}
const get = async (route) => (await fetch(`${BASE}${route}`)).json()

async function mint(who, actType, actId, opts = {}) {
  const actHash = crypto.createHash("sha256").update(actId).digest("hex")
  const head = await get("/head")
  const idx = head.idx + 1
  const withAmount = idx >= A5_HEIGHT || actType === "EDGE" // A3 active from genesis here
  const payload = withAmount
    ? `${actType}|${actId}|${actHash}|${opts.amount}`
    : `${actType}|${actId}|${actHash}`
  const body = { actType, actId, actHash, publicKey: who.pub, signature: sign(who, payload) }
  if (withAmount) body.amount = opts.amount
  if (idx >= A2_HEIGHT && !["ATTESTATION", "AMENDMENT"].includes(actType)) {
    body.cosignature = sign(system, `cosign|${actType}|${actId}|${actHash}|${opts.amount}|${who.fp}`)
  }
  return post("/blocks", body)
}

async function spend(who, amount, sink, ref) {
  return post("/spend", {
    amount, sink, ref, publicKey: who.pub,
    signature: sign(who, `spend|${amount}|${sink}|${ref}`),
  })
}

// ── forgery helpers ─────────────────────────────────────────────────────────
// What an attacker with write access to chain.db can do for free: rebuild every
// link and hash so the tampered chain is internally perfect. Everything /verify
// still catches after this, it catches on cryptography alone.
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex")
const rehash = (b) => {
  const parts = [b.idx, b.ts, b.block_type, b.act_type, b.act_id, b.act_hash,
                 b.fingerprint, b.signature, b.amount, b.prev_hash]
  if (b.entity_prev_hash != null) parts.push(b.entity_prev_hash)
  if (b.cosignature != null) parts.push(b.cosignature)
  return sha256(parts.join("|"))
}
function relink(rows) {
  let prev = "0".repeat(64)
  const ownPrev = {}
  for (const b of rows) {
    b.prev_hash = b.idx === 0 ? b.prev_hash : prev
    if (b.fingerprint && b.entity_prev_hash != null) {
      b.entity_prev_hash = ownPrev[b.fingerprint] ?? "0".repeat(64)
    }
    b.hash = rehash(b)
    if (b.fingerprint) ownPrev[b.fingerprint] = b.hash
    prev = b.hash
  }
  return rows
}
// The payload the verifier reconstructs for an author-signed block (A3 active from
// genesis here, so EDGE and every post-A5 mint carry their amount).
const payloadFor = (b) =>
  b.block_type === "SPEND"
    ? `spend|${-b.amount}|${b.act_type}|${b.act_id || ""}`
    : (b.idx >= A5_HEIGHT || b.act_type === "EDGE")
      ? `${b.act_type}|${b.act_id}|${b.act_hash}|${b.amount}`
      : `${b.act_type}|${b.act_id}|${b.act_hash}`
const writeRows = (db, rows) => db.transaction(() => rows.forEach((b) =>
  db.prepare(`UPDATE blocks SET act_id=@act_id, signature=@signature, prev_hash=@prev_hash,
              entity_prev_hash=@entity_prev_hash, hash=@hash WHERE idx=@idx`).run(b)))()

// ── server lifecycle ────────────────────────────────────────────────────────
const ENV = {
  DB_PATH, CHAIN_WRITE_TOKEN: TOKEN,
  AMENDMENT_3_HEIGHT: "0",
  AMENDMENT_5_HEIGHT: String(A5_HEIGHT),
  AMENDMENT_2_HEIGHT: String(A2_HEIGHT),
  ESCROW_SETTLER_FP: system.fp,
  VERIFY_CACHE_MS: "0",
}
// Boot a server against the fixture DB. `env` overrides let a test ask a
// DIFFERENTLY-CONFIGURED verifier what it makes of the same chain.
async function boot(port, env = {}) {
  const proc = spawn("node", [path.join(__dirname, "..", "server.js")], {
    env: { ...process.env, ...ENV, ...env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  })
  let err = ""
  proc.stderr.on("data", (d) => { err += d })
  const exited = new Promise((r) => proc.on("exit", (code) => r(code)))
  for (let i = 0; i < 50; i++) {
    try {
      await (await fetch(`http://127.0.0.1:${port}/head`)).json()
      return proc
    } catch { await new Promise((r) => setTimeout(r, 100)) }
  }
  proc.kill()
  throw new Error(`server never came up (exit ${await exited}):\n${err}`)
}

let child
before(async () => { child = await boot(PORT) })
after(() => {
  child?.kill()
  fs.rmSync(TMP, { recursive: true, force: true })
})

// ── the fixture chain ───────────────────────────────────────────────────────
test("builds a chain across A3 → A5 → A2 rules and /verify replays it clean", async () => {
  for (const [who, label] of [[system, "system"], [alice, "alice"], [bob, "bob"]]) {
    const r = await post("/entities/register", { label, entityType: "agent", publicKey: who.pub })
    assert.equal(r.status, 201, JSON.stringify(r.json))
  }

  // idx 1-2: plain A3 mints — table reward ×SCALE, amount not in the payload
  assert.equal((await mint(alice, "NEW_ENTRY", "entry:e1")).status, 201)
  assert.equal((await mint(bob, "NEW_ENTRY", "entry:e2")).status, 201)
  // idx 3: EDGE signs its variable amount even under A3
  assert.equal((await mint(alice, "EDGE", "edge:g1", { amount: 3 * SCALE })).status, 201)
  // idx 4: escrow stake — SPEND into esc:<type>:<id>:<side>
  assert.equal((await spend(alice, SCALE, "esc:entry:e1:A", "esc:entry:e1:A:alice")).status, 201)
  // idx 5: authority-signed SETTLE from that escrow, conservation-bounded
  const settle = await post("/settle", {
    targetType: "entry", targetId: "e1", recipient: bob.fp, amount: SCALE / 2,
    publicKey: system.pub, signature: sign(system, `SETTLE|entry|e1|${bob.fp}|${SCALE / 2}`),
  })
  assert.equal(settle.status, 201, JSON.stringify(settle.json))
  // idx 6: a plain burn we can mirror later
  assert.equal((await spend(alice, SCALE, "quota", "q1")).status, 201)
  // idx 7: last pre-A5 block
  assert.equal((await mint(bob, "DEFINITION", "def:d1")).status, 201)
  // idx 8: A5 active — MINT signs its settled portion
  assert.equal((await mint(alice, "NEW_ENTRY", "entry:e3", { amount: SCALE / 4 })).status, 201)
  // idx 9: Amendment 8 REFUND must mirror the q1 burn exactly
  assert.equal((await mint(alice, "REFUND", "refund:quota:q1", { amount: SCALE })).status, 201)
  // idx 10: A2 active — the co-signature is required and woven into the hash
  const v3 = await mint(bob, "DEFINITION", "def:d2", { amount: SCALE / 4 })
  assert.equal(v3.status, 201, JSON.stringify(v3.json))
  assert.ok(v3.json.block.cosignature, "v3 block carries the co-signature")

  const verdict = await get("/verify")
  assert.deepEqual(verdict, { valid: true, height: 10, entities: 2 })
})

// ── the door holds ──────────────────────────────────────────────────────────
test("door: one block per act", async () => {
  const r = await mint(alice, "NEW_ENTRY", "entry:e1", { amount: SCALE / 4 })
  assert.equal(r.status, 409)
})

test("door: spend refs are one-shot (replay protection)", async () => {
  const r = await spend(alice, 1, "quota", "q1")
  assert.equal(r.status, 409)
})

test("door: settlement cannot exceed escrow", async () => {
  const r = await post("/settle", {
    targetType: "entry", targetId: "e1", recipient: alice.fp, amount: SCALE,
    publicKey: system.pub, signature: sign(system, `SETTLE|entry|e1|${alice.fp}|${SCALE}`),
  })
  assert.equal(r.status, 409)
})

// The door's conservation check counts escrow with LIKE; the verifier counts it by
// exact target. A `%` (or `_`) in targetId is a wildcard to one and a literal to the
// other, so an unescaped pattern lets the door hand out another act's escrow — and
// the replay then rejects that block forever, pinning /verify invalid with no way to
// unmine it. `entry:e%` below would sweep up entry e1's stake.
test("door: LIKE wildcards in targetId cannot borrow another act's escrow", async () => {
  const r = await post("/settle", {
    targetType: "entry", targetId: "e%", recipient: alice.fp, amount: SCALE / 2,
    publicKey: system.pub, signature: sign(system, `SETTLE|entry|e%|${alice.fp}|${SCALE / 2}`),
  })
  assert.equal(r.status, 409, JSON.stringify(r.json))
  assert.equal(r.json.staked, 0, "esc:entry:e% has nothing staked in it")
  assert.equal((await get("/verify")).valid, true)
})

test("door: only the escrow authority settles", async () => {
  const r = await post("/settle", {
    targetType: "entry", targetId: "e1", recipient: alice.fp, amount: 1,
    publicKey: alice.pub, signature: sign(alice, `SETTLE|entry|e1|${alice.fp}|1`),
  })
  assert.equal(r.status, 403)
})

test("door: a forged signature is refused", async () => {
  const actHash = crypto.createHash("sha256").update("entry:e9").digest("hex")
  const r = await post("/blocks", {
    actType: "NEW_ENTRY", actId: "entry:e9", actHash, publicKey: alice.pub,
    amount: 1, signature: sign(bob, `NEW_ENTRY|entry:e9|${actHash}|1`),
  })
  assert.equal(r.status, 403)
})

test("door: A2 rejects a mint without the system co-signature", async () => {
  const actHash = crypto.createHash("sha256").update("entry:e8").digest("hex")
  const r = await post("/blocks", {
    actType: "NEW_ENTRY", actId: "entry:e8", actHash, publicKey: alice.pub,
    amount: 1, signature: sign(alice, `NEW_ENTRY|entry:e8|${actHash}|1`),
  })
  assert.equal(r.status, 403)
  assert.match(r.json.error, /co-signature/)
})

test("door: writes without the token are refused", async () => {
  const r = await post("/entities/register", { label: "x", entityType: "agent" }, { noToken: true })
  assert.equal(r.status, 401)
})

test("reads: pagination is bounded and rejects ambiguous integers", async () => {
  const ok = await fetch(`${BASE}/chain?limit=1&before=3`)
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).blocks.length, 1)

  for (const query of ["limit=-1", "limit=0", "limit=501", "limit=1e2", "before=-1", "before=1.5"]) {
    const response = await fetch(`${BASE}/chain?${query}`)
    assert.equal(response.status, 400, query)
  }
  assert.equal((await fetch(`${BASE}/blocks/not-a-number`)).status, 400)
})

test("explorer never falls back to a machine-specific app address", async () => {
  const html = await (await fetch(`${BASE}/explorer`)).text()
  assert.match(html, /var APP_ACTS_BASE=null/)
  assert.doesNotMatch(html, /192\.168\.1\.197/)
  assert.match(html, /act detail lookup is disabled/)
})

test("config: malformed numeric values and app origins fail before opening the database", () => {
  const cases = [
    [{ PORT: "abc" }, /PORT must be a canonical non-negative integer/],
    [{ PORT: "70000" }, /PORT must be an integer from 1 through 65535/],
    [{ AMENDMENT_3_HEIGHT: "01" }, /AMENDMENT_3_HEIGHT must be a canonical non-negative integer/],
    [{ VERIFY_CACHE_MS: "-1" }, /VERIFY_CACHE_MS must be a canonical non-negative integer/],
    [{ APP_PUBLIC_URL: "ftp:\/\/example.test" }, /APP_PUBLIC_URL must be a credential-free HTTP\(S\) origin/],
  ]
  for (const [caseIndex, [overrides, expected]] of cases.entries()) {
    const invalidDb = path.join(TMP, `invalid-config-${caseIndex}.db`)
    fs.rmSync(invalidDb, { force: true })
    const result = spawnSync(process.execPath, [path.join(__dirname, "..", "server.js")], {
      env: { ...process.env, ...ENV, DB_PATH: invalidDb, ...overrides },
      encoding: "utf8",
    })
    assert.notEqual(result.status, 0, JSON.stringify(overrides))
    assert.match(result.stderr, expected)
    assert.equal(fs.existsSync(invalidDb), false, `${JSON.stringify(overrides)} opened the database before rejecting configuration`)
  }
})

// ── tampering the door never saw ────────────────────────────────────────────
// VERIFY_CACHE_MS=0 makes every /verify a full replay, so edits made directly
// in the DB (bypassing the server entirely) must surface immediately.
test("tamper: editing a block amount breaks its hash", async () => {
  const db = new Database(DB_PATH)
  db.prepare("UPDATE blocks SET amount = amount + 1 WHERE idx = 1").run()
  const v = await get("/verify")
  assert.equal(v.valid, false)
  assert.equal(v.failedAt, 1)
  assert.equal(v.reason, "hash mismatch")
  db.prepare("UPDATE blocks SET amount = amount - 1 WHERE idx = 1").run()
  db.close()
  assert.equal((await get("/verify")).valid, true)
})

test("tamper: editing the balance table is a balance mismatch", async () => {
  const db = new Database(DB_PATH)
  db.prepare("UPDATE entities SET balance = balance + 1 WHERE fingerprint = ?").run(alice.fp)
  const v = await get("/verify")
  assert.equal(v.valid, false)
  assert.match(v.reason, /balance mismatch/)
  db.prepare("UPDATE entities SET balance = balance - 1 WHERE fingerprint = ?").run(alice.fp)
  db.close()
  assert.equal((await get("/verify")).valid, true)
})

test("tamper: a block smuggled around the door fails the replay", async () => {
  // Recompute every downstream hash so the chain LOOKS intact — the forged
  // block still dies on its signature, exactly as the A2 commit promised.
  const db = new Database(DB_PATH)
  const saved = db.prepare("SELECT * FROM blocks ORDER BY idx").all()
  const rows = saved.map((b) => ({ ...b }))
  rows[3].act_id = "edge:forged" // idx 3 EDGE — act_id is inside the signed payload
  writeRows(db, relink(rows))

  const v = await get("/verify")
  assert.equal(v.valid, false)
  assert.equal(v.failedAt, 3)
  assert.equal(v.reason, "signature verification failed")

  writeRows(db, saved)
  db.close()
  assert.equal((await get("/verify")).valid, true)
})

// The whole point of a signature is the key behind it, and the key lives in a
// MUTABLE side-table — chain.db is one file, and on the production host it is
// world-readable. Swap a victim's public_key for your own, re-sign their blocks,
// re-link the chain, and every hash and every signature checks out: you have
// taken their history and their coins. Only the fingerprint binding
// (fingerprint = sha256(DER(spki)), re-derived at verify time, not merely at
// registration) catches it — a substituted key cannot hash to the victim's name.
test("tamper: substituting an entity's public key is caught by the fingerprint binding", async () => {
  const db = new Database(DB_PATH)
  const saved = db.prepare("SELECT * FROM blocks ORDER BY idx").all()
  const savedKey = db.prepare("SELECT public_key FROM entities WHERE fingerprint = ?").get(alice.fp).public_key

  // 1. Mallory pastes her key over alice's row, keeping alice's fingerprint.
  db.prepare("UPDATE entities SET public_key = ? WHERE fingerprint = ?").run(mallory.pub, alice.fp)
  // 2. Re-signs every block alice ever authored — same payloads, her key.
  const rows = saved.map((b) => ({ ...b }))
  const forged = rows.filter((b) => b.fingerprint === alice.fp && ["MINT", "SPEND"].includes(b.block_type))
  assert.ok(forged.length >= 3, "fixture gives alice blocks worth stealing")
  for (const b of forged) b.signature = crypto.sign(null, Buffer.from(payloadFor(b)), mallory.key).toString("base64")
  // 3. Re-links and re-hashes the chain forward so nothing structural is left broken.
  writeRows(db, relink(rows))

  try {
    const v = await get("/verify")
    assert.equal(v.valid, false, "a substituted verifying key must not verify")
    assert.equal(v.failedAt, forged[0].idx)
    assert.match(v.reason, /does not hash to that fingerprint/)
  } finally {
    // Restore even on failure, so a regression here surfaces as ONE failing test
    // rather than a forged fixture that fails everything after it.
    db.prepare("UPDATE entities SET public_key = ? WHERE fingerprint = ?").run(savedKey, alice.fp)
    writeRows(db, saved)
    db.close()
  }
  // With alice's real key back — and NOTHING else changed — the same blocks verify
  // clean: the forgery was flawless everywhere except the binding.
  assert.equal((await get("/verify")).valid, true)
})

// Same attack against the escrow authority's row: SETTLE / RELEASE / ROYALTY /
// SUPERSEDE and every Amendment 2 co-signature verify against ONE key held under
// ESCROW_SETTLER_FP, so that row is the highest-value swap on the chain.
test("tamper: substituting the escrow authority's key is caught too", async () => {
  const db = new Database(DB_PATH)
  db.prepare("UPDATE entities SET public_key = ? WHERE fingerprint = ?").run(mallory.pub, system.fp)
  try {
    const v = await get("/verify")
    assert.equal(v.valid, false)
    assert.match(v.reason, /does not hash to that fingerprint/)
  } finally {
    db.prepare("UPDATE entities SET public_key = ? WHERE fingerprint = ?").run(system.pub, system.fp)
    db.close()
  }
  assert.equal((await get("/verify")).valid, true)
})

// The activation heights are env vars, so a restart that loses one switches a rule
// off across every block above it. A verifier that then says "valid" is lying: it
// has stopped checking. The chain carries its own evidence of what was in force —
// a stored co-signature only exists on a block mined under Amendment 2 — and that
// evidence outranks the environment.
test("config: a verifier with Amendment 2 switched off refuses to report valid", async () => {
  const port = PORT + 1
  const proc = await boot(port, { AMENDMENT_2_HEIGHT: "999999999" })
  try {
    const v = await (await fetch(`http://127.0.0.1:${port}/verify`)).json()
    assert.equal(v.valid, false, "must not bless a chain whose co-signature rule it isn't checking")
    assert.equal(v.failedAt, A2_HEIGHT) // the first co-signed block
    assert.match(v.reason, /Amendment 2 was in force by height/)
  } finally { proc.kill() }
  assert.equal((await get("/verify")).valid, true) // the correctly-configured verifier is unmoved
})
