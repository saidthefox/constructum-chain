/**
 * systema-chain — a proof-of-contribution ledger chain.
 *
 * Blocks are not mined by burned energy; they are mined by the doing.
 * An accepted act of construction (an entry, a definition, an edge, a
 * challenge upheld) is submitted here, signed by its author, and becomes
 * the next block. The first block ever signed by a new entity mints that
 * entity's genesis coin, bound to its public-key fingerprint.
 *
 * Coins are earn-and-spend at genesis: no entity-to-entity transfer.
 * Sinks (challenge stakes, quota) deduct via signed SPEND blocks.
 *
 * Single-writer chain: no consensus layer. The hash chain gives
 * tamper-evidence; signatures give verifiable provenance. Multi-node
 * co-signing is a later, additive step.
 */
const express = require("express")
const Database = require("better-sqlite3")
const crypto = require("crypto")
const fs = require("fs")
const path = require("path")

function integerEnv(name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = process.env[name] ?? String(fallback)
  if (!/^(?:0|[1-9][0-9]*)$/.test(raw)) {
    throw new Error(`${name} must be a canonical non-negative integer`)
  }
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} through ${max}`)
  }
  return value
}

function optionalHttpOrigin(name) {
  const raw = String(process.env[name] || "").trim()
  if (!raw) return null
  let url
  try { url = new URL(raw) } catch { throw new Error(`${name} must be an absolute HTTP(S) origin`) }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash) {
    throw new Error(`${name} must be a credential-free HTTP(S) origin with no path, query, or fragment`)
  }
  return url.origin
}

const DB_PATH = process.env.DB_PATH || "/data/chain.db"
const PORT = integerEnv("PORT", 4000, { min: 1, max: 65535 })
const APP_PUBLIC_URL = optionalHttpOrigin("APP_PUBLIC_URL")
const VERIFY_CACHE_MS = integerEnv("VERIFY_CACHE_MS", 60000)
const ZERO64 = "0".repeat(64)

// Reward schedule mirrors Systema Constructum's reputation awards, so the
// coin tracks the same incentive structure the taxonomy already runs on.
const REWARDS = {
  NEW_ENTRY: 2,
  DEFINITION: 2,
  EDGE: 2,
  FACET_ASSIGN: 1,
  // Amendment 10 (2026-07-31): a name is an act (Law 39). One coin — the smallest filing
  // reward: a label adds reach to a concept, not new structure. Post-A5 the table is the
  // published rate; the app computes and signs the settled quarter like every filing act.
  LABEL: 1,
  CHALLENGE_ACCEPTED: 5,
  // Amendment 12 (2026-08-14): 15 → 5. The launch table promised "the top award" for an
  // upheld equivocation edge and no path ever paid it; the coherent price is the corrections
  // tier the economy actually has. The table now reads as one sentence: reach pays 1,
  // structure pays 2, correction pays 5 — everything bigger is won from other players.
  EQUIVOCATION_EDGE: 5,
  // RESERVED, not retired (keeper, 2026-08-14): the rounds economy waits for a real
  // population. When rounds return, MINORITY_PREDICTION should become parimutuel, not flat —
  // a minority prediction is a market position, and flat-minting it invites manufactured
  // majorities to bet against.
  MINORITY_PREDICTION: 10,
  UNTANGLING_RESULT: 5,
  // Amendment 1 (see SPEC.md): reward-0 acts. The chain timestamps and
  // binds them to a signer; it does not verify their external truth.
  // ATTESTATION anchors a fact from outside the taxonomy (a PLEX draw,
  // a dividend payment); AMENDMENT records a change to this chain's own
  // rules, signed by the governance entity.
  ATTESTATION: 0,
  AMENDMENT: 0,
  // Amendment 8 (see SPEC.md): reward-0 compensation act. A REFUND MINT may only
  // mirror a specific prior SPEND burned into a non-escrow sink whose adjudicating
  // venue was reset by governance before the spend could resolve. Signed by the
  // compensated entity; act_id refund:<sinkType>:<refId> makes each burn
  // compensable exactly once.
  REFUND: 0,
}

// ── Amendment 3 (SPEC.md, effective height 503) ──────────────────────────────
// One coin = 1e8 base units (8 decimals). At/after height 503, block amounts are
// base units and every non-EDGE reward is its table value ×SCALE; EDGE rewards are
// variable and signed INTO the payload so they are tamper-evident. Pre-503 blocks
// keep whole-coin amounts and are scaled ×SCALE only when summing balances.
const SCALE = 100000000
// Env-overridable for STAGING chains only (a fresh genesis wants modern rules from block 1,
// i.e. AMENDMENT_3_HEIGHT=0); production omits the env and keeps the historical 503.
const AMENDMENT_3_HEIGHT = integerEnv("AMENDMENT_3_HEIGHT", 503)
// ── Rule anchors: the chain says which rules it runs under, not the env ──────
// Every activation height below is a FACT OF THIS CHAIN, written into it by the
// AMENDMENT block that ratified it. The env vars exist so a staging chain with a
// different lineage can run different heights — but an env var is a thing a
// restart can lose, and a lost activation height silently switches a rule OFF
// while /verify keeps saying "valid". So each height is pinned to the block that
// ratified it (act_id AT an exact idx — a staging rehearsal at another height
// never trips this), the defaults below are the real heights rather than
// rule-disabling sentinels, and both the boot check and the replay refuse to
// proceed when the configured height contradicts the chain.
const AMENDMENT_ANCHORS = {
  // act_id of the ratifying block → { blockIdx it sits at, height it put in force }
  "amendment-3": { blockIdx: 502, effective: 503, env: "AMENDMENT_3_HEIGHT", get configured() { return AMENDMENT_3_HEIGHT } },
  "amendment-5": { blockIdx: 516, effective: 516, env: "AMENDMENT_5_HEIGHT", get configured() { return AMENDMENT_5_HEIGHT } },
  "amendment-2": { blockIdx: 9396, effective: 9397, env: "AMENDMENT_2_HEIGHT", get configured() { return AMENDMENT_2_HEIGHT } },
}
// ── Amendment 5 (SPEC.md, effective height 516) ──────────────────────────────
// Reward holdback + re-litigation. At/after this height every MINT carries an app-signed
// `amount` = the SETTLED portion (floor(0.25*R)); the held 75% is issued later by a RELEASE
// block, and edge-yield by ROYALTY blocks (both signed by the escrow authority, like SETTLE).
// A struck confirmed act is recorded by an authority-signed SUPERSEDE block (amount 0).
// Ratified by the amendment-5 block at height 516 (2026-07-09); the default IS that height,
// so a restart that loses the env keeps the rules the chain was mined under.
const AMENDMENT_5_HEIGHT = integerEnv("AMENDMENT_5_HEIGHT", 516)
// Rotated 2026-07-12 (old key was baked into pre-rotation image layers).
// Old governance fp (signed Amendments 1–6): 29482bcf4adf5629e5059f1e5f4f260ce29ea9e6bdf399bd441a04cfa0b77a9c
const GOVERNANCE_FP = "15d7bfcf5610b215038210c8f035c067144143cb2ed36fbe05ff3cc43716cff7"
function mintPayload(actType, actId, actHash, amount, idx) {
  const withAmount = idx >= AMENDMENT_5_HEIGHT || (actType === "EDGE" && idx >= AMENDMENT_3_HEIGHT)
  return withAmount ? `${actType}|${actId}|${actHash}|${amount}` : `${actType}|${actId}|${actHash}`
}

// ── Amendment 4 (SPEC.md) ────────────────────────────────────────────────────
// Coin-staked validity market. A stake is a SPEND into an escrow sink
// `esc:<targetType>:<targetId>:<A|R>` (A = attest/valid, R = raid/invalid). Settlement is a
// SETTLE block, signed by the escrow authority, that pays a winner from that escrow —
// conservation-checked so the chain can never release more than was staked into the act.
// Env-overridable for STAGING/TEST chains only (a fresh genesis wants its own
// authority keypair); production omits the env and keeps the historical key.
const ESCROW_SETTLER_FP = process.env.ESCROW_SETTLER_FP || "d58316c339396bc5ca5b577278fec235ef48b01cbc9128e504e6f5767647fbd6"

// ── Amendment 2 (SPEC.md, effective height 9397) ─────────────────────────────
// System co-signature on MINT. At/after this height every MINT whose act type is
// not exempt must carry a second signature by the app's system key (the escrow
// authority above) over `cosign|actType|actId|actHash|amount|authorFp` — the
// author's signature proves who claims the act; the co-signature proves the
// taxonomy's rules admitted it. Closes the gap where any registered entity
// holding the write token could claim any act. ATTESTATION stays single-signed
// (external attesters anchor facts the system does not adjudicate); AMENDMENT
// stays governance-signed (governance never needs the app's permission).
// Ratified by the amendment-2 block at height 9396, effective from 9397; the
// default IS that height, so a lost env var cannot switch the rule back off.
const AMENDMENT_2_HEIGHT = integerEnv("AMENDMENT_2_HEIGHT", 9397)
const COSIGN_EXEMPT = new Set(["ATTESTATION", "AMENDMENT"])
const cosignPayload = (actType, actId, actHash, amount, authorFp) =>
  `cosign|${actType}|${actId}|${actHash}|${amount}|${authorFp}`

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true })
const db = new Database(DB_PATH)
db.pragma("journal_mode = WAL")
// An append-only ledger must not lose a block it already answered 201 to. WAL's
// default `synchronous = NORMAL` lets a commit live in the OS page cache, so a
// power cut can roll the WAL back past blocks the app, the court and the coin
// supply all believe are mined. FULL fsyncs each commit — a few ms per write on
// a chain that mines a few thousand blocks a week, in exchange for durability.
db.pragma("synchronous = FULL")

db.exec(`
CREATE TABLE IF NOT EXISTS entities (
  fingerprint TEXT PRIMARY KEY,      -- sha256 hex of DER(spki) public key
  public_key  TEXT NOT NULL,         -- base64 DER spki (ed25519)
  label       TEXT NOT NULL,
  entity_type TEXT NOT NULL,         -- agent | user | system
  balance     INTEGER NOT NULL DEFAULT 0,
  registered_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS blocks (
  idx        INTEGER PRIMARY KEY,
  ts         TEXT NOT NULL,
  block_type TEXT NOT NULL,          -- GENESIS | MINT | SPEND
  act_type   TEXT,                   -- reward key for MINT; sink name for SPEND
  act_id     TEXT,
  act_hash   TEXT,
  fingerprint TEXT,
  signature  TEXT,
  amount     INTEGER NOT NULL DEFAULT 0,  -- reward (MINT) or -cost (SPEND)
  note       TEXT,
  prev_hash  TEXT NOT NULL,
  hash       TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS coins (
  coin_id      TEXT PRIMARY KEY,     -- genesis coin: sha256(pubkey || block hash)
  fingerprint  TEXT NOT NULL UNIQUE, -- one genesis coin per entity, soul-bound
  minted_block INTEGER NOT NULL,
  minted_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_blocks_fp ON blocks(fingerprint);
`)

// Per-entity hash chains (v2 blocks): each block also links to its author's
// previous block, making every entity an independently verifiable sub-chain
// — a "puddle" that can be replayed without replaying the world.
// Legacy blocks (entity_prev_hash NULL) keep their original hash formula.
const blockCols = db.prepare("PRAGMA table_info(blocks)").all().map(c => c.name)
if (!blockCols.includes("entity_prev_hash")) {
  db.exec("ALTER TABLE blocks ADD COLUMN entity_prev_hash TEXT")
}

// v3 blocks (Amendment 2): the system's co-signature over the mint payload and
// its claiming author, woven into the block hash. NULL on every block mined
// before activation and on every non-MINT block.
if (!blockCols.includes("cosignature")) {
  db.exec("ALTER TABLE blocks ADD COLUMN cosignature TEXT")
}

// ── helpers ────────────────────────────────────────────────────────────────

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex")

function blockHash(b) {
  const parts = [b.idx, b.ts, b.block_type, b.act_type, b.act_id, b.act_hash,
                 b.fingerprint, b.signature, b.amount, b.prev_hash]
  // v2 blocks weave the author's own chain into the block identity
  if (b.entity_prev_hash != null) parts.push(b.entity_prev_hash)
  // v3 blocks (Amendment 2) also weave in the system co-signature
  if (b.cosignature != null) parts.push(b.cosignature)
  return sha256(parts.join("|"))
}

// Structure-aware act_id parsing for authority blocks. The naive split(":") breaks
// if a targetId ever contains a colon; these carve by position instead — the type
// is everything before the FIRST colon, the trailing field (recipient fingerprint,
// hash prefix) is everything after the LAST, and the id keeps whatever is between,
// colons and all. Identical results for every colon-regular id minted to date.
function carve3(actId, prefix) { // <prefix>:<a>:<b...b>:<c>  →  [a, b, c]
  const mid = actId.slice(prefix.length)
  const i = mid.indexOf(":"), j = mid.lastIndexOf(":")
  if (i < 0 || j <= i) return null
  return [mid.slice(0, i), mid.slice(i + 1, j), mid.slice(j + 1)]
}
function carve2(actId, prefix) { // <prefix>:<a>:<b...b>  →  [a, b]
  const mid = actId.slice(prefix.length)
  const i = mid.indexOf(":")
  if (i < 0) return null
  return [mid.slice(0, i), mid.slice(i + 1)]
}

/**
 * Amendment 11 (ratified 2026-08-12, block 22230) — resolve the burn a REFUND mirrors.
 *
 * ONE resolver, read by the door and by /verify, because two implementations of one rule is how
 * a chain starts disagreeing with itself.
 *
 * Amendment 8's form was `refund:<sinkType>:<refId>` and its parse splits at the FIRST colon —
 * so a sink containing colons could never be named, and every escrow sink is `esc:<type>:<id>:A`.
 * The sink component was always redundant: /spend has required a ref since it was written and
 * refuses a duplicate across every SPEND block, so the ref alone identifies the burn.
 *
 * LEGACY FIRST, then by ref. The second branch can only ADMIT what the first rejected; it can
 * never reject what the first accepted. Replay is therefore unchanged — all 67 pre-amendment
 * REFUND blocks resolve on the legacy branch exactly as before — and no activation height is
 * needed to keep history valid.
 *
 * `findSpend(ref)` returns { idx, sink, amount } or null; the caller supplies it (a SQL lookup at
 * the door, the replay's own index in /verify) so the rule itself stays free of storage.
 */
function resolveRefundBurn(actId, amount, findSpends) {
  if (typeof actId !== "string" || !actId.startsWith("refund:")) return null
  const mid = actId.slice("refund:".length)
  // A ref may name SEVERAL burns: uniqueness binds only from AMENDMENT_2_HEIGHT, and before the
  // UUID suffix existed a staker's spends on different acts shared one ref (24 blocks share
  // `ATTEST:cmr784ql…`). So the burn is the candidate whose VALUE the refund claims — the search
  // is over the ref's candidates, and the amount is what makes the answer single.
  //
  // This is the rule Amendment 11 should have carried: lookup by ref alone is only well defined
  // where refs are unique, and they are not everywhere. Requiring the value is strictly narrower
  // than picking whichever row a query happened to return, and it is the same answer in the door
  // and in replay, which an arbitrary pick is not — that divergence is what invalidated blocks
  // 22233-22234 on 2026-08-12 (erratum: ratified/amendment-11-erratum-2-2026-08-12.md).
  const pick = (cands, sink) =>
    (cands || []).find(c => (sink === null || c.sink === sink) && burnedValue(c) === amount) || null
  const i = mid.indexOf(":")
  if (i >= 0) {                                   // Amendment 8: <sinkType>:<refId>
    const hit = pick(findSpends(mid.slice(i + 1)), mid.slice(0, i))
    if (hit) return hit
  }
  return pick(findSpends(mid), null)              // Amendment 11: <refId>
}

/** The mirrored burn's value in base units (pre-503 spends were logged in whole coins). */
const burnedValue = (orig) => (orig.idx < AMENDMENT_3_HEIGHT ? -orig.amount * SCALE : -orig.amount)

// Escape LIKE's wildcards so an interpolated value matches itself and nothing else.
// Paired with `ESCAPE '\'` on the query.
const likeLiteral = (s) => String(s).replace(/[\\%_]/g, (c) => "\\" + c)

function verifySig(publicKeyB64, payload, signatureB64) {
  try {
    const key = crypto.createPublicKey({
      key: Buffer.from(publicKeyB64, "base64"), format: "der", type: "spki",
    })
    return crypto.verify(null, Buffer.from(payload), key, Buffer.from(signatureB64, "base64"))
  } catch {
    return false
  }
}

// A verifying key is only that entity's key if it still hashes to the entity's
// fingerprint. The entities table is a mutable side-table — a file on disk, and
// the binding fingerprint = sha256(DER(spki)) is checked at REGISTRATION, which
// is no help to a verifier reading the table years later. Anyone who can write
// that file can paste their own public_key over a victim's row, re-sign the
// victim's blocks and re-hash the chain forward; a /verify that trusts the table
// calls the result valid and the victim's whole history is silently reassigned.
// Re-deriving the fingerprint from the stored key closes that: to pass, a swapped
// key would have to sha256 to the victim's fingerprint. Returns the key, null if
// the entity is unknown, or UNBOUND if the row's key is not its fingerprint's.
const UNBOUND = Symbol("key does not match fingerprint")
const getEntityKey = db.prepare("SELECT public_key FROM entities WHERE fingerprint = ?")
function boundKey(fingerprint) {
  const row = fingerprint ? getEntityKey.get(fingerprint) : null
  if (!row) return null
  return sha256(Buffer.from(row.public_key, "base64")) === fingerprint ? row.public_key : UNBOUND
}

const getHead = db.prepare("SELECT * FROM blocks ORDER BY idx DESC LIMIT 1")

// ── genesis block ──────────────────────────────────────────────────────────

if (!getHead.get()) {
  const g = {
    idx: 0,
    ts: new Date().toISOString(),
    block_type: "GENESIS",
    act_type: null, act_id: null,
    act_hash: sha256(
      "Draw a clean line between the human-made world and the natural world. " +
      "Everything on the made side is a corporation: a framework structured to persist given parameters. " +
      "This chain persists given one parameter only: that making continues. " +
      "VAST SUMS ARE MADE OF INSIGNIFICANT AMOUNTS."
    ),
    fingerprint: null, signature: null, amount: 0,
    note: "genesis — the chain is itself a corporation; its parameters are explicit",
    prev_hash: ZERO64,
  }
  g.hash = blockHash(g)
  db.prepare(`INSERT INTO blocks (idx, ts, block_type, act_type, act_id, act_hash, fingerprint, signature, amount, note, prev_hash, hash)
              VALUES (@idx, @ts, @block_type, @act_type, @act_id, @act_hash, @fingerprint, @signature, @amount, @note, @prev_hash, @hash)`).run(g)
  console.log("Genesis block mined:", g.hash)
}

// ── mining (single-writer, serialized by transaction) ─────────────────────

const insertBlock = db.prepare(`INSERT INTO blocks (idx, ts, block_type, act_type, act_id, act_hash, fingerprint, signature, amount, note, prev_hash, entity_prev_hash, cosignature, hash)
  VALUES (@idx, @ts, @block_type, @act_type, @act_id, @act_hash, @fingerprint, @signature, @amount, @note, @prev_hash, @entity_prev_hash, @cosignature, @hash)`)

const lastOwnBlock = db.prepare("SELECT hash FROM blocks WHERE fingerprint = ? ORDER BY idx DESC LIMIT 1")

const mine = db.transaction((partial, entity, deltaBalance) => {
  const head = getHead.get()
  const own = lastOwnBlock.get(entity.fingerprint)
  const b = { cosignature: null, ...partial, idx: head.idx + 1, ts: new Date().toISOString(),
              prev_hash: head.hash, entity_prev_hash: own ? own.hash : ZERO64 }
  b.hash = blockHash(b)
  insertBlock.run(b)
  if (deltaBalance !== 0) {
    db.prepare("UPDATE entities SET balance = balance + ? WHERE fingerprint = ?").run(deltaBalance, entity.fingerprint)
  }
  // First doing by this entity → mint its genesis coin, bound to its fingerprint
  let genesisCoin = null
  if (b.block_type === "MINT") {
    const existing = db.prepare("SELECT coin_id FROM coins WHERE fingerprint = ?").get(entity.fingerprint)
    if (!existing) {
      genesisCoin = {
        coin_id: sha256(entity.public_key + "||" + b.hash),
        fingerprint: entity.fingerprint,
        minted_block: b.idx,
        minted_at: b.ts,
      }
      db.prepare("INSERT INTO coins (coin_id, fingerprint, minted_block, minted_at) VALUES (@coin_id, @fingerprint, @minted_block, @minted_at)").run(genesisCoin)
    }
  }
  return { block: b, genesisCoin }
})

// ── Amendment 3 one-time redenomination ─────────────────────────────────────
// Convert stored whole-coin balances to base units, exactly once, on first boot
// of the amended code (marker-guarded). Runs in-process so it is WAL-safe.
db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)")
if (!db.prepare("SELECT value FROM meta WHERE key = 'amendment3'").get()) {
  db.transaction(() => {
    db.prepare("UPDATE entities SET balance = balance * ?").run(SCALE)
    db.prepare("INSERT INTO meta (key, value) VALUES ('amendment3', ?)").run(new Date().toISOString())
  })()
  console.log(`Amendment 3: redenominated entity balances ×${SCALE} (whole coins → base units)`)
}

// ── Rule-anchor boot check ──────────────────────────────────────────────────
// Before the door opens, make the chain confirm the rules this process thinks it
// runs under. A ratifying AMENDMENT block sitting at its anchor idx is proof the
// chain crossed that activation; if the configured height disagrees, this process
// would mine blocks under rules the chain never adopted (or, worse, stop enforcing
// a rule ~1100 blocks deep and still report /verify valid). There is no safe way to
// serve that, so we refuse to serve at all — a crash-loop is visible, silent
// unenforcement is not.
for (const row of db.prepare("SELECT idx, act_id FROM blocks WHERE act_type = ?").all("AMENDMENT")) {
  const a = AMENDMENT_ANCHORS[row.act_id]
  if (!a || a.blockIdx !== row.idx) continue // another lineage's rehearsal — not our anchor
  if (a.configured !== a.effective) {
    console.error(
      `FATAL: ${row.act_id} is ratified on this chain at block ${row.idx} (effective height ${a.effective}), ` +
      `but ${a.env} is ${a.configured}. Refusing to start: the rule would go unenforced while /verify still passed. ` +
      `Set ${a.env}=${a.effective} (or unset it — that is now the default).`)
    process.exit(1)
  }
}

// ── API ────────────────────────────────────────────────────────────────────

const app = express()
app.use(express.json({ limit: "256kb" }))

// ── Write authentication ─────────────────────────────────────────────────────
// "Only systema-app should write to it" (README) is now enforced, not assumed:
// every POST requires the shared CHAIN_WRITE_TOKEN, held by the three legitimate
// writers (systema-app, quartermachines, the court cron). Reads stay open —
// tamper-evidence is only worth anything if anyone can check it. Fails closed:
// an unset token means no writes, not open writes.
// Per-writer tokens (phase 2 hardening, 2026-07-27): CHAIN_WRITE_TOKENS holds
// `name:token,name:token` — one named token per legitimate writer (app,
// quartermachines, court), so a leak revokes ONE writer, not all of them, and
// the log names who knocked. CHAIN_WRITE_TOKEN (legacy single token) is still
// honored during rotation windows; drop it from the env once every writer
// carries its own name.
const WRITE_TOKENS = new Map()
for (const pair of (process.env.CHAIN_WRITE_TOKENS || "").split(",")) {
  const i = pair.indexOf(":")
  if (i > 0) WRITE_TOKENS.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim())
}
if (process.env.CHAIN_WRITE_TOKEN) WRITE_TOKENS.set("legacy", process.env.CHAIN_WRITE_TOKEN)
function tokenEq(given, expected) {
  const a = Buffer.from(given), b = Buffer.from(expected)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}
function writerOf(req) {
  const given = req.get("x-chain-token") || (req.get("authorization") || "").replace(/^Bearer\s+/i, "")
  if (!given) return null
  for (const [name, token] of WRITE_TOKENS) if (tokenEq(given, token)) return name
  return null
}
// ── SEALED (CHAIN_SEALED=1, 2026-08-18) ──────────────────────────────────────
// This ledger recorded the kingdom's coins from genesis to the flip, and outside systems
// anchored their facts here under Amendment 1. Both moved to the event log: the log is what the
// daily World Chain checkpoint pins, so a fact anchored HERE is no longer covered by the thing
// that made lying about it detectable. Keeping the door open would mean maintaining a second
// append-only record that nothing witnesses — the worst of both.
//
// It answers 410 GONE rather than 401 or 503, and says where to go. A guest that has not
// migrated should meet a sentence explaining the move, not a token error it will read as a
// credentials problem and retry forever.
//
// READS ARE UNTOUCHED, deliberately and permanently: every block still verifies, /verify still
// recomputes the whole chain, and the archive answers for everything it ever recorded.
app.use((req, res, next) => {
  if (req.method !== "POST") return next()
  if (process.env.CHAIN_SEALED === "1") {
    return res.status(410).json({
      error: "this ledger is sealed — it recorded the coin era and is now an archive (Amendment 13, 2026-08-18)",
      anchor_instead: "POST /api/attest on the kingdom's app: { actId, actHash, publicKey, signature, record? }",
      why: "the daily World Chain checkpoint pins the event log now; a fact anchored here would not be witnessed",
      reads: "unchanged — every block still verifies, and /verify still recomputes the whole chain",
    })
  }
  if (!WRITE_TOKENS.size) return res.status(503).json({ error: "write auth not configured (CHAIN_WRITE_TOKENS unset)" })
  const writer = writerOf(req)
  if (!writer) return res.status(401).json({ error: "invalid or missing write token" })
  req.chainWriter = writer
  next()
})

app.post("/entities/register", (req, res) => {
  const { label, entityType, publicKey } = req.body || {}
  if (!label || !entityType) return res.status(400).json({ error: "label and entityType required" })

  let pub = publicKey, priv = null
  if (!pub) {
    const pair = crypto.generateKeyPairSync("ed25519")
    pub = pair.publicKey.export({ type: "spki", format: "der" }).toString("base64")
    priv = pair.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64")
  }
  const fingerprint = sha256(Buffer.from(pub, "base64"))
  const existing = db.prepare("SELECT * FROM entities WHERE fingerprint = ?").get(fingerprint)
  if (existing) return res.json({ fingerprint, publicKey: pub, existing: true })

  db.prepare("INSERT INTO entities (fingerprint, public_key, label, entity_type, registered_at) VALUES (?, ?, ?, ?, ?)")
    .run(fingerprint, pub, label, entityType, new Date().toISOString())
  // privateKey is returned exactly once and never stored here
  res.status(201).json({ fingerprint, publicKey: pub, ...(priv ? { privateKey: priv } : {}) })
})

// Mine a block from an accepted act. Payload signed by the author:
//   sign( `${actType}|${actId}|${actHash}` )
app.post("/blocks", (req, res) => {
  const { actType, actId, actHash, publicKey, signature, note } = req.body || {}
  if (!actType || !actId || !actHash || !publicKey || !signature) {
    return res.status(400).json({ error: "actType, actId, actHash, publicKey, signature required" })
  }
  if (!(actType in REWARDS)) {
    return res.status(400).json({ error: `unknown actType; must be one of ${Object.keys(REWARDS).join(", ")}` })
  }
  const fingerprint = sha256(Buffer.from(publicKey, "base64"))
  const entity = db.prepare("SELECT * FROM entities WHERE fingerprint = ?").get(fingerprint)
  if (!entity) return res.status(403).json({ error: "unregistered entity — POST /entities/register first" })
  // An AMENDMENT is governance's voice alone. This was convention until 2026-07-27;
  // now it is a wall: the write token opens the door, it does not hold the pen.
  if (actType === "AMENDMENT" && fingerprint !== GOVERNANCE_FP) {
    return res.status(403).json({ error: "AMENDMENT blocks are governance-signed only" })
  }

  const nextIdx = getHead.get().idx + 1
  const postAmd = nextIdx >= AMENDMENT_3_HEIGHT

  // Reward (Amendment 3): at/after height 503 amounts are base units. EDGE rewards are variable
  // and supplied by the minter (who knows target saturation), signed into the payload so they
  // cannot be forged; all other rewards are the table value ×SCALE. Before 503: whole-coin table.
  let reward
  if (nextIdx >= AMENDMENT_5_HEIGHT) {
    // Amendment 5: the MINT pays only the SETTLED portion (floor(0.25*R)); the held 75% is
    // issued later by RELEASE on first attestation. The minter computes and signs the settled
    // amount into the payload (like EDGE under Amendment 3). Reward-0 acts sign amount 0.
    reward = parseInt(req.body.amount)
    if (!Number.isInteger(reward) || reward < 0) {
      return res.status(400).json({ error: "Amendment 5: MINT requires a signed integer base-unit `amount` (settled portion)" })
    }
  } else if (postAmd) {
    if (actType === "EDGE") {
      reward = parseInt(req.body.amount)
      if (!Number.isInteger(reward) || reward < 1) {
        return res.status(400).json({ error: "EDGE MINT requires a positive integer base-unit `amount` (Amendment 3)" })
      }
    } else {
      reward = REWARDS[actType] * SCALE
    }
  } else {
    reward = REWARDS[actType]
  }

  if (!verifySig(publicKey, mintPayload(actType, actId, actHash, reward, nextIdx), signature)) {
    return res.status(403).json({ error: "signature verification failed" })
  }
  // ── Amendment 2 (DORMANT until AMENDMENT_2_HEIGHT) ─────────────────────────
  // The taxonomy's own voice: a second signature by the app's system key admits
  // the act and binds it to its claiming author. Offered co-signatures are
  // ignored before activation (so the app may begin co-signing ahead of the
  // flip); required and verified at/after it.
  let cosignature = null
  if (nextIdx >= AMENDMENT_2_HEIGHT && !COSIGN_EXEMPT.has(actType)) {
    if (!req.body.cosignature) {
      return res.status(403).json({ error: "Amendment 2: MINT requires the system co-signature (`cosignature`)" })
    }
    const appPub = boundKey(ESCROW_SETTLER_FP)
    if (!appPub || appPub === UNBOUND ||
        !verifySig(appPub, cosignPayload(actType, actId, actHash, reward, fingerprint), req.body.cosignature)) {
      return res.status(403).json({ error: "Amendment 2: co-signature verification failed" })
    }
    cosignature = req.body.cosignature
  }
  // One block per act: the same doing cannot mine twice
  const dup = db.prepare("SELECT idx FROM blocks WHERE act_type = ? AND act_id = ?").get(actType, actId)
  if (dup) return res.status(409).json({ error: "act already mined", block: dup.idx })

  // Amendment 8: a REFUND may only MIRROR a specific prior burn — same sink, same ref,
  // same value. Enforced at the door (2026-07-24; the rule was declared in the canonical
  // text but the chain used to take the minter's word for the mirror). Pre-503 spends
  // are whole coins: mirror their base-unit value.
  if (actType === "REFUND") {
    const findSpends = (ref) =>
      db.prepare("SELECT idx, act_type AS sink, amount FROM blocks WHERE block_type='SPEND' AND act_id = ? ORDER BY idx").all(ref)
    if (!resolveRefundBurn(actId, reward, findSpends)) {
      return res.status(400).json({
        error: "REFUND must mirror a recorded SPEND burn of exactly this amount — act_id is refund:<refId> (Amendment 11), or the Amendment 8 form refund:<sinkType>:<refId>",
        offered: reward,
      })
    }
  }

  const { block, genesisCoin } = mine(
    { block_type: "MINT", act_type: actType, act_id: actId, act_hash: actHash,
      fingerprint, signature, amount: reward, note: note || null, cosignature },
    entity, reward
  )
  res.status(201).json({ block, reward, genesisCoin })
})

// Spend into a sink (challenge stake, quota, round sponsorship).
// Payload signed by the holder: sign( `spend|${amount}|${sink}|${ref}` )
app.post("/spend", (req, res) => {
  const { amount, sink, ref, publicKey, signature } = req.body || {}
  const amt = parseInt(amount)
  if (!amt || amt <= 0 || !sink || !publicKey || !signature) {
    return res.status(400).json({ error: "positive amount, sink, publicKey, signature required" })
  }
  const fingerprint = sha256(Buffer.from(publicKey, "base64"))
  const entity = db.prepare("SELECT * FROM entities WHERE fingerprint = ?").get(fingerprint)
  if (!entity) return res.status(403).json({ error: "unregistered entity" })
  if (!verifySig(publicKey, `spend|${amt}|${sink}|${ref || ""}`, signature)) {
    return res.status(403).json({ error: "signature verification failed" })
  }
  // Replay closure: SPEND signatures are public (GET /chain) and the payload has no
  // nonce, so a captured spend could be re-submitted to drain a balance. New spends
  // therefore require a ref that is unique across all SPEND blocks — the ref rides
  // inside the signed payload, so a replay is pinned to its original ref and 409s.
  // Historical blocks are untouched; /verify reconstructs the same payload as before.
  if (!ref) return res.status(400).json({ error: "ref required — unique per spend (replay protection)" })
  const dupSpend = db.prepare("SELECT idx FROM blocks WHERE block_type = 'SPEND' AND act_id = ?").get(ref)
  if (dupSpend) return res.status(409).json({ error: "spend ref already used", block: dupSpend.idx })
  if (entity.balance < amt) return res.status(402).json({ error: "insufficient balance", balance: entity.balance })

  const { block } = mine(
    { block_type: "SPEND", act_type: sink, act_id: ref || null, act_hash: null,
      fingerprint, signature, amount: -amt, note: null },
    entity, -amt
  )
  res.status(201).json({ block, balance: entity.balance - amt })
})

// Amendment 4 — release escrow to a winner. Signed by the escrow AUTHORITY (not the recipient);
// credits the recipient. Payload: sign( `SETTLE|${targetType}|${targetId}|${recipient}|${amount}` ).
// Conservation: total released for an act can never exceed what was staked into its escrow sinks.
app.post("/settle", (req, res) => {
  const { targetType, targetId, recipient, amount, publicKey, signature } = req.body || {}
  const amt = parseInt(amount)
  if (!targetType || !targetId || !recipient || !amt || amt < 1 || !publicKey || !signature) {
    return res.status(400).json({ error: "targetType, targetId, recipient, positive amount, publicKey, signature required" })
  }
  if (sha256(Buffer.from(publicKey, "base64")) !== ESCROW_SETTLER_FP) {
    return res.status(403).json({ error: "SETTLE must be signed by the escrow authority" })
  }
  if (!verifySig(publicKey, `SETTLE|${targetType}|${targetId}|${recipient}|${amt}`, signature)) {
    return res.status(403).json({ error: "signature verification failed" })
  }
  const rcpt = db.prepare("SELECT * FROM entities WHERE fingerprint = ?").get(recipient)
  if (!rcpt) return res.status(404).json({ error: "recipient not registered" })

  // The door's conservation check must count exactly what the verifier counts. LIKE reads
  // % and _ in the interpolated target as wildcards, so a targetId carrying either would
  // gather OTHER acts' escrow sinks into `staked` here — while /verify, which carves targets
  // out of act_type by position, credits this act only what was staked into it. The door
  // would admit a settlement the replay must reject forever ("settlement exceeds escrow"),
  // pinning /verify invalid with no way to take the block back. Escape the wildcards.
  const staked = db.prepare("SELECT COALESCE(-SUM(amount),0) AS s FROM blocks WHERE block_type='SPEND' AND act_type LIKE ? ESCAPE '\\'")
    .get(`esc:${likeLiteral(targetType)}:${likeLiteral(targetId)}:%`).s
  const settled = db.prepare("SELECT COALESCE(SUM(amount),0) AS s FROM blocks WHERE block_type='SETTLE' AND act_id LIKE ? ESCAPE '\\'")
    .get(`settle:${likeLiteral(targetType)}:${likeLiteral(targetId)}:%`).s
  if (settled + amt > staked) {
    return res.status(409).json({ error: "settlement exceeds escrow", staked, alreadySettled: settled, requested: amt })
  }
  const actId = `settle:${targetType}:${targetId}:${recipient}`
  const dup = db.prepare("SELECT idx FROM blocks WHERE act_type='SETTLE' AND act_id = ?").get(actId)
  if (dup) return res.status(409).json({ error: "already settled to this recipient", block: dup.idx })

  const { block } = mine(
    { block_type: "SETTLE", act_type: "SETTLE", act_id: actId, act_hash: sha256(actId),
      fingerprint: recipient, signature, amount: amt, note: `escrow release ${targetType}:${targetId}` },
    rcpt, amt
  )
  res.status(201).json({ block, credited: recipient, amount: amt })
})

// ── Amendment 5 (DORMANT until AMENDMENT_5_HEIGHT) ───────────────────────────
// RELEASE: issue an act's HELD portion (the deferred 75%) to its author on the act's first
// attestation. Signed by the escrow authority; one per act. The authority (the app's system key)
// is trusted to compute held = R - settled, exactly as it is trusted to compute SETTLE splits.
app.post("/release", (req, res) => {
  const { targetType, targetId, recipient, amount, publicKey, signature } = req.body || {}
  const amt = parseInt(amount)
  if (getHead.get().idx + 1 < AMENDMENT_5_HEIGHT) return res.status(409).json({ error: "Amendment 5 not in force" })
  if (!targetType || !targetId || !recipient || !amt || amt < 1 || !publicKey || !signature) {
    return res.status(400).json({ error: "targetType, targetId, recipient, positive amount, publicKey, signature required" })
  }
  if (sha256(Buffer.from(publicKey, "base64")) !== ESCROW_SETTLER_FP) {
    return res.status(403).json({ error: "RELEASE must be signed by the escrow authority" })
  }
  if (!verifySig(publicKey, `RELEASE|${targetType}|${targetId}|${recipient}|${amt}`, signature)) {
    return res.status(403).json({ error: "signature verification failed" })
  }
  const rcpt = db.prepare("SELECT * FROM entities WHERE fingerprint = ?").get(recipient)
  if (!rcpt) return res.status(404).json({ error: "recipient not registered" })
  const actId = `release:${targetType}:${targetId}`
  if (db.prepare("SELECT idx FROM blocks WHERE block_type='RELEASE' AND act_id = ?").get(actId)) {
    return res.status(409).json({ error: "holdback already released for this act" })
  }
  const { block } = mine(
    { block_type: "RELEASE", act_type: "RELEASE", act_id: actId, act_hash: sha256(actId),
      fingerprint: recipient, signature, amount: amt, note: `holdback release ${targetType}:${targetId}` },
    rcpt, amt
  )
  res.status(201).json({ block, credited: recipient, amount: amt })
})

// ROYALTY: mint an attester's pro-rata share of an entry's edge-yield. Signed by the escrow
// authority; one per (entry, edge, attester). Payload: ROYALTY|entryId|edgeId|recipient|amount
// (edgeId bound in so a signature can't be replayed onto another edge — Amendment 6 erratum).
app.post("/royalty", (req, res) => {
  const { entryId, edgeId, recipient, amount, publicKey, signature } = req.body || {}
  const amt = parseInt(amount)
  if (getHead.get().idx + 1 < AMENDMENT_5_HEIGHT) return res.status(409).json({ error: "Amendment 5 not in force" })
  if (!entryId || !edgeId || !recipient || !amt || amt < 1 || !publicKey || !signature) {
    return res.status(400).json({ error: "entryId, edgeId, recipient, positive amount, publicKey, signature required" })
  }
  if (sha256(Buffer.from(publicKey, "base64")) !== ESCROW_SETTLER_FP) {
    return res.status(403).json({ error: "ROYALTY must be signed by the escrow authority" })
  }
  if (!verifySig(publicKey, `ROYALTY|${entryId}|${edgeId}|${recipient}|${amt}`, signature)) {
    return res.status(403).json({ error: "signature verification failed" })
  }
  const rcpt = db.prepare("SELECT * FROM entities WHERE fingerprint = ?").get(recipient)
  if (!rcpt) return res.status(404).json({ error: "recipient not registered" })
  const actId = `royalty:${entryId}:${edgeId}:${recipient}`
  if (db.prepare("SELECT idx FROM blocks WHERE block_type='ROYALTY' AND act_id = ?").get(actId)) {
    return res.status(409).json({ error: "royalty already paid for this (entry,edge,attester)" })
  }
  const { block } = mine(
    { block_type: "ROYALTY", act_type: "ROYALTY", act_id: actId, act_hash: sha256(actId),
      fingerprint: recipient, signature, amount: amt, note: `edge yield ${entryId}` },
    rcpt, amt
  )
  res.status(201).json({ block, credited: recipient, amount: amt })
})

// SUPERSEDE: record that a confirmed act is struck or replaced. Signed by the ESCROW AUTHORITY —
// strikes happen routinely (every successful raid/challenge) so the app must be able to emit them;
// the governance key stays offline for amendments only. Reward 0 (no balance effect). References the
// prior act_hash; current state is the latest SUPERSEDE for an act_id (projection lives in app/viz).
app.post("/supersede", (req, res) => {
  const { targetType, targetId, priorActHash, newStatus, publicKey, signature } = req.body || {}
  if (getHead.get().idx + 1 < AMENDMENT_5_HEIGHT) return res.status(409).json({ error: "Amendment 5 not in force" })
  if (!targetType || !targetId || !priorActHash || !newStatus || !publicKey || !signature) {
    return res.status(400).json({ error: "targetType, targetId, priorActHash, newStatus, publicKey, signature required" })
  }
  if (sha256(Buffer.from(publicKey, "base64")) !== ESCROW_SETTLER_FP) {
    return res.status(403).json({ error: "SUPERSEDE must be signed by the escrow authority" })
  }
  if (!verifySig(publicKey, `SUPERSEDE|${targetType}|${targetId}|${priorActHash}|${newStatus}`, signature)) {
    return res.status(403).json({ error: "signature verification failed" })
  }
  const auth = db.prepare("SELECT * FROM entities WHERE fingerprint = ?").get(ESCROW_SETTLER_FP)
  const actId = `supersede:${targetType}:${targetId}:${priorActHash.slice(0, 16)}`
  if (db.prepare("SELECT idx FROM blocks WHERE block_type='SUPERSEDE' AND act_id = ?").get(actId)) {
    return res.status(409).json({ error: "this transition already recorded" })
  }
  const { block } = mine(
    { block_type: "SUPERSEDE", act_type: "SUPERSEDE", act_id: actId, act_hash: priorActHash,
      fingerprint: ESCROW_SETTLER_FP, signature, amount: 0, note: newStatus },
    auth, 0
  )
  res.status(201).json({ block, targetType, targetId, newStatus })
})

app.get("/head", (_req, res) => res.json(getHead.get()))

app.get("/chain", (req, res) => {
  const parseQueryInteger = (name, fallback, min, max) => {
    const raw = req.query[name]
    if (raw === undefined) return fallback
    if (typeof raw !== "string" || !/^(?:0|[1-9][0-9]*)$/.test(raw)) return null
    const value = Number(raw)
    return Number.isSafeInteger(value) && value >= min && value <= max ? value : null
  }
  const limit = parseQueryInteger("limit", 50, 1, 500)
  const before = parseQueryInteger("before", Number.MAX_SAFE_INTEGER, 0, Number.MAX_SAFE_INTEGER)
  if (limit === null || before === null) {
    return res.status(400).json({ error: "limit must be 1..500 and before must be a non-negative safe integer" })
  }
  const blocks = db.prepare("SELECT * FROM blocks WHERE idx < ? ORDER BY idx DESC LIMIT ?").all(before, limit)
  res.json({ height: getHead.get().idx, blocks })
})

app.get("/blocks/:idx", (req, res) => {
  if (!/^(?:0|[1-9][0-9]*)$/.test(req.params.idx)) {
    return res.status(400).json({ error: "block index must be a non-negative integer" })
  }
  const idx = Number(req.params.idx)
  if (!Number.isSafeInteger(idx)) return res.status(400).json({ error: "block index is out of range" })
  const b = db.prepare("SELECT * FROM blocks WHERE idx = ?").get(idx)
  b ? res.json(b) : res.status(404).json({ error: "no such block" })
})

app.get("/entities", (_req, res) => {
  const rows = db.prepare(`
    SELECT e.fingerprint, e.label, e.entity_type, e.balance, e.registered_at,
           c.coin_id AS genesis_coin,
           (SELECT COUNT(*) FROM blocks b WHERE b.fingerprint = e.fingerprint AND b.block_type = 'MINT') AS blocks_mined
    FROM entities e LEFT JOIN coins c ON c.fingerprint = e.fingerprint
    ORDER BY e.registered_at`).all()
  // Reputation lives in the app's database; the chain reports the last
  // ANCHORED value — the-court's daily rep-snapshot attestation carries the
  // full table in its note, so the explorer shows only tamper-evident rep.
  const snap = db.prepare("SELECT note FROM blocks WHERE act_type = 'ATTESTATION' AND act_id LIKE 'rep-snapshot-%' ORDER BY idx DESC LIMIT 1").get()
  let rep = null, asOf = null
  try { const j = JSON.parse(snap && snap.note || ""); rep = j.rep || null; asOf = j.asOf || null } catch {}
  // Entity supersession (display projection only — history and /verify untouched): a court-signed
  // ATTESTATION `entity-supersede:<old-fp>` with note `superseded_by=<new-fp>|<reason>` folds the
  // old identity into its successor in every listing. The old row stays forever; it just greys out.
  const sup = {}
  for (const b of db.prepare("SELECT act_id, note FROM blocks WHERE act_type='ATTESTATION' AND act_id LIKE 'entity-supersede:%'").all()) {
    const oldFp = b.act_id.slice("entity-supersede:".length)
    const m = /^superseded_by=([0-9a-f]{64})\|?(.*)$/.exec(b.note || "")
    if (m) sup[oldFp] = { by: m[1], reason: m[2] || "" }
  }
  // Soulbinding (the house): an `entity-bind:<fp>` ATTESTATION signed BY THAT ENTITY'S OWN KEY
  // proves key control and consent — the note names the house (a hashed personhood anchor).
  const houses = {}
  for (const b of db.prepare("SELECT act_id, fingerprint, note FROM blocks WHERE act_type='ATTESTATION' AND act_id LIKE 'entity-bind:%'").all()) {
    const fp = b.act_id.slice("entity-bind:".length)
    if (fp !== b.fingerprint) continue // a bind must be self-signed; anything else is noise
    const m = /^house=(h_[0-9a-f]{6,32}|[0-9a-f]{64})\|?/.exec(b.note || "")
    if (m) houses[fp] = m[1]
  }
  // The house as an entity (display projection): `house-vouch:<credential>` ATTESTATIONS are
  // signed by the HOUSE's own key; their notes carry `anchor=h_…` — the credential-derived
  // legacy anchor. Binds that named an anchor resolve to the vouching house entity; the
  // historical notes stay untouched. New binds name the house fingerprint directly.
  // ANCHORED, and first-writer-wins (2026-07-27). This used to scan the whole note with a
  // global regex, last-writer-wins — so a house whose LABEL contained `anchor=h_<victim>`
  // (labels are user-supplied and land in this note) injected a second mapping and stole
  // every entity bound to that anchor. The sibling `house=` parser above was always
  // anchored; this one now matches it. First-writer-wins means an older honest vouch can
  // never be overwritten by a newer forged one.
  const houseAlias = {}
  for (const b of db.prepare("SELECT fingerprint, note FROM blocks WHERE act_type='ATTESTATION' AND act_id LIKE 'house-vouch:%' ORDER BY idx").all()) {
    const m = /^anchor=(h_[0-9a-f]{6,32})\|/.exec(String(b.note || ""))
    if (m && !(m[1] in houseAlias)) houseAlias[m[1]] = b.fingerprint
  }
  for (const [fp, anchor] of Object.entries(houses)) if (houseAlias[anchor]) houses[fp] = houseAlias[anchor]
  const byFp = Object.fromEntries(rows.map(e => [e.fingerprint, e]))
  res.json(rows.map(e => ({
    ...e,
    reputation: rep ? (rep[e.label] ?? rep['user:' + e.label] ?? null) : null, reputationAsOf: asOf,
    ...(sup[e.fingerprint] ? { supersededBy: sup[e.fingerprint].by, supersededByLabel: byFp[sup[e.fingerprint].by]?.label ?? null, supersedeReason: sup[e.fingerprint].reason } : {}),
    supersedes: Object.entries(sup).filter(([, v]) => v.by === e.fingerprint).map(([oldFp]) => oldFp),
    ...(houses[e.fingerprint] ? { house: houses[e.fingerprint], houseLabel: byFp[houses[e.fingerprint]]?.label ?? null } : {}),
  })))
})

app.get("/entities/:fingerprint", (req, res) => {
  const e = db.prepare("SELECT fingerprint, label, entity_type, balance, registered_at FROM entities WHERE fingerprint = ?").get(req.params.fingerprint)
  if (!e) return res.status(404).json({ error: "unknown entity" })
  e.genesisCoin = db.prepare("SELECT * FROM coins WHERE fingerprint = ?").get(e.fingerprint) || null
  e.blocks = db.prepare("SELECT idx, ts, block_type, act_type, act_id, amount FROM blocks WHERE fingerprint = ? ORDER BY idx DESC LIMIT 100").all(e.fingerprint)
  res.json(e)
})

// An entity's own chain: its blocks, linked through entity_prev_hash —
// independently verifiable without walking anyone else's history.
// ── Lots (Amendment 9, ratified at 9530): the LIFO lens ────────────────────────────────
// A lot is the unit-identity of value: every credit block PRINTS a lot (id = block idx);
// every debit consumes lots strictly NEWEST-first (LIFO) — off the top of the stack, as a
// stack truly works. The oldest lots are bedrock: an entity's founding earnings are the
// last to leave, eroded only by draining deep. Pure PROJECTION — computed retroactively
// over all history, no block format change, no seam.
function lotsOf(fingerprint) {
  const rows = db.prepare("SELECT idx, block_type, act_type, act_id, amount FROM blocks WHERE fingerprint = ? ORDER BY idx").all(fingerprint)
  const lots = []
  for (const b of rows) {
    const amt = b.idx < AMENDMENT_3_HEIGHT ? b.amount * SCALE : b.amount
    if (amt > 0) lots.push({ lot: b.idx, act_type: b.act_type, act_id: b.act_id, printed: amt, remaining: amt })
    else if (amt < 0) {
      let need = -amt
      while (need > 0 && lots.length) {
        const top = lots[lots.length - 1]
        const take = Math.min(top.remaining, need)
        top.remaining -= take; need -= take
        if (top.remaining === 0) lots.pop()
      }
    }
  }
  return lots
}
// Amendment 9 (ratified 2026-07-27): the LIFO lots lens. LOTS_LENS=1 serves it.
app.get("/entities/:fingerprint/lots", (req, res) => {
  if (process.env.LOTS_LENS !== "1") return res.status(404).json({ error: "the lots lens awaits Amendment 9 ratification" })
  const lots = lotsOf(req.params.fingerprint)
  res.json({
    fingerprint: req.params.fingerprint,
    rule: "LIFO — every credit block prints a lot; every debit consumes the NEWEST lots first (off the top of the stack); the oldest lots are bedrock; retroactive over all history (pure projection, Amendment 9, ratified at height 9530)",
    balance: lots.reduce((s, l) => s + l.remaining, 0),
    lots,
  })
})

app.get("/entities/:fingerprint/chain", (req, res) => {
  const e = db.prepare("SELECT fingerprint, label FROM entities WHERE fingerprint = ?").get(req.params.fingerprint)
  if (!e) return res.status(404).json({ error: "unknown entity" })
  const blocks = db.prepare("SELECT * FROM blocks WHERE fingerprint = ? ORDER BY idx").all(e.fingerprint)
  let prevOwn = ZERO64, valid = true, failedAt = null
  for (const b of blocks) {
    if (b.entity_prev_hash != null && b.entity_prev_hash !== prevOwn) {
      valid = false; failedAt = b.idx; break
    }
    prevOwn = b.hash
  }
  res.json({ entity: e.label, fingerprint: e.fingerprint, valid, failedAt, length: blocks.length, blocks })
})

// Walk the whole chain: recompute every hash, re-verify every signature,
// recompute every balance — and re-prove the write-time invariants (one block
// per act, escrow conservation, spend-ref uniqueness, refund mirroring), so a
// block inserted around the door is caught by the same replay that catches a
// tampered one. The chain is valid or it is not.
//
// The replay is O(chain) and /verify is public, so the verdict is cached on the
// head block's hash with a short floor — mid-chain tampering that leaves the
// head intact is still re-proven within the minute, but repeated requests stop
// buying a full replay each.
let verifyCache = { key: null, at: 0, result: null }
app.get("/verify", (_req, res) => {
  const head = db.prepare("SELECT hash FROM blocks ORDER BY idx DESC LIMIT 1").get()
  const key = head ? head.hash : "empty"
  if (verifyCache.key === key && Date.now() - verifyCache.at < VERIFY_CACHE_MS) {
    return res.json(verifyCache.result)
  }
  const result = runVerify()
  verifyCache = { key, at: Date.now(), result }
  res.json(result)
})
function runVerify() {
  const blocks = db.prepare("SELECT * FROM blocks ORDER BY idx").all()
  const balances = {}
  const ownHeads = {} // fingerprint → hash of that entity's latest block so far
  const seenActs = new Set()      // MINT (act_type|act_id) — one block per act, always
  const spendByRef = new Map()    // SPEND ref → [{idx, sink, amount}]; uniqueness binds only from A2,
                                  // so before it a ref may name several burns (see resolveRefundBurn)
  const escStaked = {}, escSettled = {} // per escrow target, raw base units
  let prev = ZERO64
  for (const b of blocks) {
    if (b.prev_hash !== prev) return { valid: false, failedAt: b.idx, reason: "broken prev_hash link" }
    if (blockHash(b) !== b.hash) return { valid: false, failedAt: b.idx, reason: "hash mismatch" }
    if (b.fingerprint) {
      if (b.entity_prev_hash != null && b.entity_prev_hash !== (ownHeads[b.fingerprint] ?? ZERO64)) {
        return { valid: false, failedAt: b.idx, reason: "broken entity chain link" }
      }
      ownHeads[b.fingerprint] = b.hash
    }
    // ── the chain's own account of which rules it ran under ──────────────────
    // A verifier that takes its activation heights from the environment can be
    // silenced by a restart: lose AMENDMENT_2_HEIGHT and the co-signature rule
    // simply stops being checked, over thousands of blocks, with /verify still
    // reporting valid. So the blocks are asked instead, and their answer wins.
    if (b.act_type === "AMENDMENT" && AMENDMENT_ANCHORS[b.act_id]?.blockIdx === b.idx) {
      const a = AMENDMENT_ANCHORS[b.act_id]
      if (a.configured !== a.effective) {
        return { valid: false, failedAt: b.idx,
                 reason: `${b.act_id} is ratified here (effective height ${a.effective}) but this verifier is configured for ${a.configured} (${a.env}) — refusing to call a chain valid under rules it never adopted` }
      }
    }
    // Evidence beats configuration, even off this lineage: a stored co-signature only
    // exists on a block mined with Amendment 2 in force (the door drops offered
    // co-signatures before activation, and the v3 hash covers the column), and RELEASE /
    // ROYALTY / SUPERSEDE only exist under Amendment 5. If such a block sits BELOW the
    // height we are enforcing from, the height is wrong and everything between is going
    // unchecked.
    if (b.cosignature != null && b.idx < AMENDMENT_2_HEIGHT) {
      return { valid: false, failedAt: b.idx,
               reason: `Amendment 2 was in force by height ${b.idx} (this block carries a system co-signature) but this verifier enforces it only from ${AMENDMENT_2_HEIGHT} — co-signatures below that height are going unchecked` }
    }
    if ((b.block_type === "RELEASE" || b.block_type === "ROYALTY" || b.block_type === "SUPERSEDE") && b.idx < AMENDMENT_5_HEIGHT) {
      return { valid: false, failedAt: b.idx,
               reason: `Amendment 5 was in force by height ${b.idx} (this block is a ${b.block_type}) but this verifier enforces it only from ${AMENDMENT_5_HEIGHT}` }
    }
    // One block per act — the rule has held since genesis, so it re-proves everywhere.
    if (b.block_type === "MINT") {
      const actKey = `${b.act_type}|${b.act_id}`
      if (seenActs.has(actKey)) return { valid: false, failedAt: b.idx, reason: "duplicate act — one block per act violated" }
      seenActs.add(actKey)
    }
    // Spend-ref uniqueness arrived with replay protection, after five early attest
    // top-ups had already reused refs — those verify under the rules of their day.
    // From Amendment 2's height the verifier holds every new SPEND to it.
    if (b.block_type === "SPEND" && b.act_id != null) {
      if (b.idx >= AMENDMENT_2_HEIGHT && spendByRef.has(b.act_id)) {
        return { valid: false, failedAt: b.idx, reason: "duplicate spend ref (replay)" }
      }
      if (!spendByRef.has(b.act_id)) spendByRef.set(b.act_id, [])
      spendByRef.get(b.act_id).push({ idx: b.idx, sink: b.act_type, amount: b.amount })
      if (b.act_type.startsWith("esc:")) {
        const target = b.act_type.slice(4, b.act_type.lastIndexOf(":")) // strip esc: and :A/:R
        escStaked[target] = (escStaked[target] || 0) + -b.amount
      }
    }
    // Escrow conservation (Amendment 4): at no point in history may an act's
    // settlements exceed what was staked into its sinks by then.
    if (b.block_type === "SETTLE") {
      const target = b.act_id.slice("settle:".length, b.act_id.lastIndexOf(":"))
      escSettled[target] = (escSettled[target] || 0) + b.amount
      if (escSettled[target] > (escStaked[target] || 0)) {
        return { valid: false, failedAt: b.idx, reason: "settlement exceeds escrow (conservation)" }
      }
    }
    // Refund mirroring (Amendment 8): a REFUND must equal a burn that happened.
    // The 2026-07-20 venue-reset batch compensated coin VALUE for burns an app bug
    // had logged in whole coins post-503 — grandfathered; bound from Amendment 2.
    if (b.block_type === "MINT" && b.act_type === "REFUND" && b.idx >= AMENDMENT_2_HEIGHT) {
      const orig = resolveRefundBurn(b.act_id, b.amount, (ref) => spendByRef.get(ref) || [])
      if (!orig) {
        return { valid: false, failedAt: b.idx, reason: "refund does not mirror its burn" }
      }
    }
    if (b.block_type !== "GENESIS") {
      // signerFp names WHOSE key must have signed this block; the key itself is fetched once
      // below and re-bound to that fingerprint before it verifies anything.
      let signerFp, payload
      if (b.block_type === "SETTLE") {
        // Amendment 4: signed by the escrow AUTHORITY (not the credited recipient). act_id encodes
        // the target and recipient: settle:<targetType>:<targetId>:<recipient>.
        const p = carve3(b.act_id, "settle:")
        if (!p) return { valid: false, failedAt: b.idx, reason: "malformed SETTLE act_id" }
        payload = `SETTLE|${p[0]}|${p[1]}|${p[2]}|${b.amount}`
        signerFp = ESCROW_SETTLER_FP
      } else if (b.block_type === "RELEASE") {
        // Amendment 5: escrow-authority-signed issue of an act's held portion to its author.
        const p = carve2(b.act_id, "release:")  // release:<targetType>:<targetId>
        if (!p) return { valid: false, failedAt: b.idx, reason: "malformed RELEASE act_id" }
        payload = `RELEASE|${p[0]}|${p[1]}|${b.fingerprint}|${b.amount}`
        signerFp = ESCROW_SETTLER_FP
      } else if (b.block_type === "ROYALTY") {
        // Amendment 5 (+ Amendment 6 erratum): escrow-authority-signed edge-yield share to an
        // attester. The signed payload binds edgeId so a signature can't be replayed onto a
        // different edge to mint duplicate royalties.
        const p = carve3(b.act_id, "royalty:")  // royalty:<entryId>:<edgeId>:<recipient>
        if (!p) return { valid: false, failedAt: b.idx, reason: "malformed ROYALTY act_id" }
        payload = `ROYALTY|${p[0]}|${p[1]}|${b.fingerprint}|${b.amount}`
        signerFp = ESCROW_SETTLER_FP
      } else if (b.block_type === "SUPERSEDE") {
        // Amendment 5: escrow-authority-signed status transition; reward 0. act_hash holds the prior
        // act_hash, note holds the new status.
        const p = carve3(b.act_id, "supersede:") // supersede:<targetType>:<targetId>:<prefix>
        if (!p) return { valid: false, failedAt: b.idx, reason: "malformed SUPERSEDE act_id" }
        payload = `SUPERSEDE|${p[0]}|${p[1]}|${b.act_hash}|${b.note}`
        signerFp = ESCROW_SETTLER_FP
      } else {
        signerFp = b.fingerprint
        payload = b.block_type === "SPEND"
          ? `spend|${-b.amount}|${b.act_type}|${b.act_id || ""}`
          : mintPayload(b.act_type, b.act_id, b.act_hash, b.amount, b.idx)
      }
      // The signature is only worth what the key behind it is bound to (see boundKey).
      const sigPub = boundKey(signerFp)
      if (sigPub === UNBOUND) {
        return { valid: false, failedAt: b.idx,
                 reason: `public key on record for ${signerFp.slice(0, 12)}… does not hash to that fingerprint (entity key substituted)` }
      }
      if (!sigPub || !verifySig(sigPub, payload, b.signature)) {
        return { valid: false, failedAt: b.idx, reason: "signature verification failed" }
      }
      // Amendment 2: at/after activation every non-exempt MINT must carry a valid
      // system co-signature binding the act to its claiming author. The stored
      // cosignature is already covered by the v3 hash check above.
      if (b.block_type === "MINT" && b.idx >= AMENDMENT_2_HEIGHT && !COSIGN_EXEMPT.has(b.act_type)) {
        const appPub = boundKey(ESCROW_SETTLER_FP)
        if (appPub === UNBOUND) {
          return { valid: false, failedAt: b.idx,
                   reason: "public key on record for the escrow authority does not hash to its fingerprint (co-signer key substituted)" }
        }
        if (!b.cosignature || !appPub ||
            !verifySig(appPub, cosignPayload(b.act_type, b.act_id, b.act_hash, b.amount, b.fingerprint), b.cosignature)) {
          return { valid: false, failedAt: b.idx, reason: "missing or invalid Amendment 2 co-signature" }
        }
      }
      // Amendment 3: pre-503 amounts are whole coins — scale to base units so the ledger sums in one unit.
      balances[b.fingerprint] = (balances[b.fingerprint] || 0) + (b.idx < AMENDMENT_3_HEIGHT ? b.amount * SCALE : b.amount)
    }
    prev = b.hash
  }
  for (const [fp, bal] of Object.entries(balances)) {
    const stored = db.prepare("SELECT balance FROM entities WHERE fingerprint = ?").get(fp)
    if (!stored || stored.balance !== bal) {
      return { valid: false, reason: `balance mismatch for ${fp.slice(0, 12)}…: chain says ${bal}, table says ${stored?.balance}` }
    }
  }
  return { valid: true, height: blocks.length - 1, entities: Object.keys(balances).length }
}

// ── block explorer — one page, no dependencies ─────────────────────────────
const EXPLORER_HTML = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>systema-chain</title><style>
body{background:#050810;color:#cbd5e1;font-family:ui-monospace,Menlo,Consolas,monospace;margin:0;padding:24px}
h1{color:#00fff9;font-size:20px;letter-spacing:3px;margin:0 0 4px;text-shadow:0 0 12px #00fff955}
.sub{color:#64748b;font-size:12px;margin-bottom:18px}
.stats{display:flex;gap:14px;flex-wrap:wrap;margin-bottom:20px}
.stat{border:1px solid #1e293b;border-radius:8px;padding:10px 16px;background:#0a0f1e}
.stat b{display:block;font-size:19px;color:#e2e8f0}.stat span{font-size:11px;color:#64748b}
.ok{color:#4ade80}.bad{color:#f87171}
h2{font-size:13px;color:#b026ff;letter-spacing:2px;margin:22px 0 8px}
table{border-collapse:collapse;width:100%;font-size:12px}
th{text-align:left;color:#475569;font-weight:400;padding:4px 10px;border-bottom:1px solid #1e293b}
td{padding:5px 10px;border-bottom:1px solid #111827;white-space:nowrap}
tr:hover td{background:#0a0f1e}
.mint{color:#4ade80}.spend{color:#fbbf24}.gen{color:#00fff9}
.ent{cursor:pointer;color:#00fff9}.ent:hover{text-decoration:underline}
.hash{color:#475569}.amt-neg{color:#f87171}
button{background:#0a0f1e;border:1px solid #1e293b;color:#94a3b8;border-radius:6px;padding:5px 12px;cursor:pointer;font-family:inherit;font-size:12px}
button:hover{border-color:#00fff9;color:#00fff9}
#puddle{color:#fbbf24;font-size:12px;margin-left:10px}
.wrap{overflow-x:auto}
</style></head><body>
<h1>SYSTEMA-CHAIN</h1>
<div class="sub">proof of contribution &mdash; the doing mines the chain</div>
<div class="stats" id="stats"></div>
<h2>ENTITIES</h2><div class="wrap"><table id="ents"></table></div>
<h2>BLOCKS <button onclick="loadAll()">global chain</button><span id="puddle"></span></h2>
<div class="wrap"><table id="blocks"></table></div>
<script>
var FP = {};
function esc(s){return String(s==null?"":s).replace(/[&<>]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;"}[c]})}
function short(h){return h?h.slice(0,10):""}
var BLK = {};
function drawBlocks(rows){
  var html = "<tr><th>#</th><th>type</th><th>act</th><th>by</th><th>amt</th><th>act id</th><th>own-link</th><th>hash</th><th>time</th></tr>";
  rows.forEach(function(b){
    BLK[b.idx] = b;
    var cls = b.block_type==="MINT"?"mint":b.block_type==="SPEND"?"spend":"gen";
    // any block carrying an act_type is now decodable by /api/acts (filings AND economic blocks) → clickable
    var click = b.act_type ? " class='ent' onclick='showAct("+b.idx+")'" : "";
    html += "<tr><td"+click+">"+b.idx+"</td><td class='"+cls+"'>"+b.block_type+"</td><td>"+esc(b.act_type||"")+
      "</td><td>"+esc(FP[b.fingerprint]||(b.fingerprint?short(b.fingerprint):""))+
      "</td><td class='"+(b.amount<0?"amt-neg":"mint")+"'>"+(b.amount>0?"+":"")+b.amount+
      "</td><td class='hash'>"+short(b.act_id)+"</td><td class='hash'>"+short(b.entity_prev_hash)+
      "</td><td class='hash'>"+short(b.hash)+"</td><td class='hash'>"+esc((b.ts||"").replace("T"," ").slice(0,19))+"</td></tr>"+
      "<tr id='act"+b.idx+"' style='display:none'><td colspan='9' style='white-space:normal;background:#0a0f1e;border-left:2px solid #00fff9;padding:10px 14px'></td></tr>";
  });
  document.getElementById("blocks").innerHTML = html;
}
// stable-stringify matching the server's contentHash: keys sorted recursively
function stable(v){ if(Array.isArray(v)) return v.map(stable);
  if(v&&typeof v==="object"){var o={};Object.keys(v).sort().forEach(function(k){o[k]=stable(v[k])});return o} return v }
async function sha256hex(s){ var b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map(function(x){return x.toString(16).padStart(2,"0")}).join("") }
async function showAct(idx){
  var b=BLK[idx], row=document.getElementById("act"+idx), cell=row.firstChild;
  if(row.style.display!=="none"){row.style.display="none";return}
  row.style.display=""; cell.innerHTML="<span class='hash'>fetching the doing…</span>";
  if(!APP_ACTS_BASE){
    cell.innerHTML="<span class='hash'>act detail lookup is disabled on this deployment (APP_PUBLIC_URL is not configured)</span>";
    return;
  }
  try{
    var r=await fetch(APP_ACTS_BASE+"/api/acts?type="+b.act_type+"&id="+b.act_id);
    if(!r.ok) throw new Error(await r.text());
    var j=await r.json();
    // Trustless in-browser hash re-check needs Web Crypto, which only exists in a SECURE context
    // (https or localhost). Over plain http on a LAN IP crypto.subtle is undefined, so degrade
    // gracefully: still show the act, just skip the ✓/✗ verdict with a note.
    var h=null, ok=null;
    // Only filing blocks carry a content act_hash; economic blocks (stakes/settles/strikes) don't.
    // And crypto.subtle only exists over https/localhost — degrade gracefully either way.
    if (window.crypto && crypto.subtle && b.act_hash && j.content) {
      try { h=await sha256hex(JSON.stringify(stable(j.content))); ok=(h===b.act_hash); } catch(_){}
    }
    var verdict = (ok!==null)
      ? "<span class='"+(ok?"ok":"bad")+"'>"+(ok?"✓ hash matches — the library still says exactly what the chain witnessed":"✗ HASH MISMATCH — content has changed since this block was mined")+"</span>"+
        " <span class='hash'>recomputed "+h.slice(0,16)+"… vs block "+String(b.act_hash||"").slice(0,16)+"…</span>"
      : (b.act_hash ? "<span class='hash'>(in-browser hash check needs https or localhost — act shown unverified)</span>" : "");
    cell.innerHTML = "<b style='color:#00fff9'>"+esc(j.display.title)+"</b> <span class='hash'>["+esc(j.display.kind)+" · "+esc(j.display.status)+"]</span><br>"+
      "<span style='color:#cbd5e1'>"+esc(j.display.body)+"</span><br>"+verdict;
  }catch(e){ cell.innerHTML="<span class='bad'>could not fetch act: "+esc(e.message||e)+"</span>"; }
}
function loadAll(){
  document.getElementById("puddle").textContent = "";
  fetch("/chain?limit=200").then(r=>r.json()).then(function(c){ drawBlocks(c.blocks) });
}
function loadPuddle(fp){
  fetch("/entities/"+fp+"/chain").then(r=>r.json()).then(function(c){
    document.getElementById("puddle").textContent = "puddle: "+c.entity+" ("+(c.valid?"valid":"BROKEN")+", "+c.length+" blocks)";
    drawBlocks(c.blocks.slice().reverse());
  });
}
function refresh(){
  Promise.all([fetch("/verify").then(r=>r.json()), fetch("/entities").then(r=>r.json()), fetch("/").then(r=>r.json())])
  .then(function(res){
    var v=res[0], ents=res[1], head=res[2];
    document.getElementById("stats").innerHTML =
      "<div class='stat'><b>"+head.height+"</b><span>height</span></div>"+
      "<div class='stat'><b class='"+(v.valid?"ok":"bad")+"'>"+(v.valid?"VALID":"INVALID")+"</b><span>full verify: hashes, signatures, balances, entity chains, escrow conservation, one-block-per-act</span></div>"+
      "<div class='stat'><b>"+ents.length+"</b><span>entities</span></div>";
    var repAsOf = ents.length && ents[0].reputationAsOf ? " (anchored "+ents[0].reputationAsOf+")" : "";
    var html = "<tr><th>entity</th><th>type</th><th>coins</th><th title='from the last rep-snapshot attestation'>rep"+repAsOf+"</th><th>mined</th><th>genesis coin</th><th>fingerprint</th></tr>";
    ents.forEach(function(e){
      FP[e.fingerprint]=e.label;
      var superseded = !!e.supersededBy;
      var name = superseded
        ? "<s>"+esc(e.label)+"</s> <span class='hash'>&rarr; "+esc(e.supersededByLabel||short(e.supersededBy))+"</span>"
        : esc(e.label);
      html += "<tr"+(superseded?" style='opacity:.45' title='"+esc(e.supersedeReason||"superseded")+"'":"")+"><td class='ent' onclick=\\"loadPuddle('"+e.fingerprint+"')\\">"+name+"</td><td>"+esc(e.entity_type)+
        "</td><td>"+(e.balance/100000000).toFixed(2)+"</td><td>"+(e.reputation==null?"&mdash;":e.reputation)+
        "</td><td>"+e.blocks_mined+"</td><td class='hash'>"+(e.genesis_coin?short(e.genesis_coin):"&mdash; awaiting first doing")+
        "</td><td class='hash'>"+short(e.fingerprint)+"</td></tr>";
    });
    document.getElementById("ents").innerHTML = html;
    loadAll();
  });
}
refresh(); setInterval(refresh, 30000);
</script></body></html>`

// The explorer resolves act details through one explicit app/window origin. An omitted origin
// leaves the independently verifiable chain explorer working but disables the optional act-detail
// lookup. Guessing a host-specific LAN address here made a clean clone silently call the original host.
app.get("/explorer", (req, res) => {
  res.type("html").send(EXPLORER_HTML.replace("</head>", `<script>var APP_ACTS_BASE=${JSON.stringify(APP_PUBLIC_URL)};</script></head>`))
})

app.get("/", (req, res, next) => {
  // on the public explorer hostname, the front door IS the explorer — but only for browser
  // NAVIGATIONS. The explorer's own boot code fetches "/" expecting chain-head JSON; redirecting
  // that fetch feeds it HTML and kills the stats + entities render.
  const wantsHtml = String(req.headers.accept || "").includes("text/html")
  if (wantsHtml && String(req.headers.host || "").startsWith("explorer.")) return res.redirect("/explorer")
  next()
})
app.get("/", (_req, res) => res.json({
  name: "systema-chain",
  consensus: "none — single writer; hash chain + signatures give tamper-evidence and provenance",
  mining: "proof of contribution: accepted acts of construction mine blocks",
  rewards: REWARDS,
  height: getHead.get().idx,
}))

app.listen(PORT, () => console.log(`systema-chain listening on :${PORT}, db at ${DB_PATH}`))
