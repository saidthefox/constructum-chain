# systema-chain — Protocol Specification

**Status:** final retained protocol for the sealed archive at block 24,488. While the chain was
writable, rules were amendable only through recorded `AMENDMENT` blocks and every block verified
under the rules in force at its height. Writes closed permanently on 2026-08-18, so this repository
no longer accepts protocol amendments. Prospective Systema game law now lives in the append-only
event stack; this document remains the verifier specification for the frozen coin-era prefix.

The genesis block states the only persistence parameter: *that making
continues.* Amendments are how it continues.

---

## Invariants (never amendable)

1. **History is append-only.** No block is ever rewritten, reordered, or
   deleted. A mistake is corrected by a later block, not by editing the past.
2. **Every non-genesis block is signed** by a registered entity's ed25519 key,
   and the signature is verifiable forever from data on the chain.
3. **Rule changes are public.** An amendment takes effect only at a stated
   height, recorded in an `AMENDMENT` block and in this document.
4. **`/verify` must pass** — full recomputation of every hash, every
   signature, every balance, and every per-entity chain link, under
   height-appropriate rules.

## Architecture (v1, unchanged)

Single-writer chain. No consensus layer, no proof-of-work. Tamper-evidence
comes from the hash chain; provenance comes from signatures. This is stated,
not hidden: the chain proves *who claimed what, when* — acceptance of the
underlying act is the taxonomy's job, and since Amendment 2 (height 9397) the
taxonomy's admission is co-signed into every rewarded MINT.

## Block format

### v1 (heights 0 – 82, legacy)

```
hash = sha256( idx | ts | block_type | act_type | act_id | act_hash
             | fingerprint | signature | amount | prev_hash )
```

`entity_prev_hash` is NULL. Verified under this formula forever.

### v2 (retroactive migration, all new blocks)

Adds `entity_prev_hash`: each block also links to its author's previous
block, making every entity an independently verifiable sub-chain ("puddle").

```
hash = sha256( idx | ts | block_type | act_type | act_id | act_hash
             | fingerprint | signature | amount | prev_hash | entity_prev_hash )
```

A block with non-NULL `entity_prev_hash` is v2; NULL is v1. The migration
that introduced v2 kept every v1 hash valid — the first amendment in
practice, before the process below existed.

### v3 (Amendment 2, heights ≥ 9397, non-exempt MINTs)

Adds `cosignature`: the system entity's signature admitting the act, woven
into the block identity.

```
hash = sha256( idx | ts | block_type | act_type | act_id | act_hash
             | fingerprint | signature | amount | prev_hash
             | entity_prev_hash | cosignature )
```

A block with non-NULL `cosignature` is v3. Exempt MINTs (`ATTESTATION`,
`AMENDMENT`) and non-MINT blocks remain v2.

## Block types

| block_type | meaning | balance effect |
|---|---|---|
| `GENESIS` | height 0 only | none |
| `MINT` | a signed act; reward per table below | `+reward` |
| `SPEND` | a signed spend into a sink | `-amount` |

First `MINT` by an entity also mints its **genesis coin**, soul-bound to its
key fingerprint. Reward-0 MINTs qualify: identity is earned by doing, not by
earning.

## Act types and rewards

| act_type | reward | source of truth |
|---|---|---|
| `NEW_ENTRY` | 2 | Systema Constructum acceptance |
| `DEFINITION` | 2 | Systema Constructum acceptance |
| `EDGE` | 2 | Systema Constructum acceptance |
| `FACET_ASSIGN` | 1 | Systema Constructum acceptance |
| `CHALLENGE_ACCEPTED` | 5 | Systema Constructum resolution |
| `EQUIVOCATION_EDGE` | 15 | Systema Constructum resolution |
| `MINORITY_PREDICTION` | 10 | untangling round scoring |
| `UNTANGLING_RESULT` | 5 | untangling round resolution |
| `ATTESTATION` | 0 | external — see below (Amendment 1) |
| `AMENDMENT` | 0 | this document (Amendment 1) |

### Signature payloads

- MINT: `sign( "{actType}|{actId}|{actHash}" )`
- SPEND: `sign( "spend|{amount}|{sink}|{ref}" )`

## ATTESTATION semantics

An attestation anchors a fact from outside the taxonomy: `act_hash` is the
sha256 of a **full record document** that the attesting system publishes and
serves itself (e.g. Quarter Machines serves draw and dividend records at
`/api/attestations`). The chain binds *record → signer → time*; anyone can
fetch the record, hash it, and compare. The chain does not judge whether the
record is true — it makes lying about it later detectable.

`act_id` must be globally unique per fact (e.g. `qm-draw-3`,
`qm-dividend-21455301282`); the one-block-per-act rule makes attestation
idempotent.

## Amendment process

1. Draft the change in this document with a number, rationale, and effective
   height.
2. The **governance entity** (entity_type `system`, label `governance`) signs
   and mines an `AMENDMENT` block: `act_id` = `amendment-N`, `act_hash` =
   sha256 of the amendment text below, note = one-line summary.
3. The change applies to blocks **at or after** the recorded height. Earlier
   blocks verify under earlier rules.

---

## Amendments

### Amendment 1 — ATTESTATION and AMENDMENT act types

- **Effective:** height 276 (its own AMENDMENT block, mined 2026-07-07,
  signed by `governance`, fingerprint `29482bcf4adf…`).
- **Change:** adds two reward-0 act types. `ATTESTATION` anchors external
  facts (semantics above). `AMENDMENT` records rule changes, signed by
  governance. Purely additive: no hash formula, payload, or existing-block
  changes.
- **Rationale:** corporate actions of the corporations around this chain
  (PLEX draws, dividend payments) deserve the same tamper-evidence as
  taxonomy acts, without minting contribution coins for non-contributions;
  and the chain should record changes to its own parameters — it is itself a
  corporation whose parameters are explicit.

> **SUPERSEDED IN PART BY AMENDMENT 13 (2026-08-18) — read that before integrating.**
> The text above is unchanged and must stay so: it is the hashed artifact every block from
> height 276 onward verifies against, and rewriting it would orphan them the way blocks 993,
> 6682, 6781 and 6853 are already orphaned. What changed is the VENUE. Attestation now anchors
> on the **event log**, not here: the log is what the daily World Chain checkpoint pins, and the
> kingdom stopped writing to this chain on 2026-08-18, so a fact anchored here is no longer
> covered by the thing that made lying about it detectable. An attestation may now also carry
> its record INLINE (bounded, refused rather than truncated) — a block could hold only the hash,
> so the document lived at the attester's own endpoint and the anchor pointed at something that
> might one day stop being served.
>
> The promise is unchanged: reward-0, single-signed, `act_id` globally unique per fact, and the
> record still binds record → signer → time without judging whether it is true. Everything this
> chain already recorded remains valid, verifiable and linked. New facts go to the log.

### Amendment 2 — system co-signature on MINT

- **Effective:** height 9397 (blocks at/after this height). Ratified by its own
  AMENDMENT block `amendment-2` at height 9396, mined 2026-07-24, signed by
  `governance` (rotated fingerprint `15d7bfcf…`). The one-block gap is the
  activating restart: 9396 is the ratification record, 9397 is the first block
  the rule binds. Blocks mined dormant before 9397 verify under prior rules.
- **act_hash = sha256 of this exact single-line canonical text:**
  `Amendment 2: system co-signature on MINT. At/after the effective height every MINT block whose act_type is not ATTESTATION or AMENDMENT must carry a co-signature by the system entity (the escrow authority, fingerprint d58316c339396bc5ca5b577278fec235ef48b01cbc9128e504e6f5767647fbd6) over the payload cosign|actType|actId|actHash|amount|authorFingerprint, stored in the nullable cosignature column; blocks carrying a cosignature hash under formula v3 = sha256(idx|ts|block_type|act_type|act_id|act_hash|fingerprint|signature|amount|prev_hash|entity_prev_hash|cosignature); /verify requires a valid co-signature on every non-exempt MINT at/after the effective height; ATTESTATION stays single-signed (external attesters anchor facts the system does not adjudicate) and AMENDMENT stays governance-signed; a cosignature offered before the effective height is ignored and not stored; blocks before the effective height are unchanged and verify under prior rules.`
  (= `4d280bb781917c108905c10a7f18f76beb60d1cd2c6babb27be988f05b653cc0`)
- **Change:** every MINT whose act type is not `ATTESTATION` or `AMENDMENT` now
  requires a second signature by the system entity — the escrow authority
  (`d58316c3…`) — over `cosign|actType|actId|actHash|amount|authorFingerprint`,
  stored in the `cosignature` column and woven into the block hash (format v3).
  `/verify` reconstructs and checks it forever from chain data alone. The
  author's signature proves *who claims* the act; the co-signature proves the
  taxonomy's rules *admitted* it. `REFUND` is deliberately non-exempt.
- **Rationale:** closes the gap this SPEC named from the start — "any
  registered entity can claim any act." Tamper-evidence used to end at the
  shared write token; a forged contribution now also needs the app's system
  key, and the proof of admission rides inside the block itself.
  **Full design: `AMENDMENT-2-DRAFT.md`.**

### Amendment 3 — base-unit denomination and diminishing EDGE reward

- **Effective:** height 503 (blocks at or after this height).
- **act_hash = sha256 of this exact single-line canonical text:**
  `Amendment 3: 1 coin = 100000000 base units (8 decimals); amounts at/after height 503 are in base units; balances converted x100000000 at cutover; EDGE reward = max(1, floor(600000000/(3+n))) base units with n = accepted same-type edges to the same target, amount included in the EDGE MINT signature payload (actType|actId|actHash|amount) from height 503; other rewards = prior value x100000000; pre-503 blocks unchanged, scaled x100000000 only when summing balances.`
- **Change:** one coin is redenominated into 100,000,000 base units (8 decimals). From height 503, block `amount`s are base units and every entity balance is converted ×10⁸ at the cutover (a one-time in-process migration). The `EDGE` reward becomes variable — `max(1, floor(600000000/(3+n)))` base units, where `n` is the count of already-accepted edges of the same type to the same target — and for EDGE MINTs at/after 503 the amount is signed into the payload (`actType|actId|actHash|amount`) so it is tamper-evident. All other act-type rewards become their prior whole-coin value ×10⁸. Pre-503 blocks keep their whole-coin amounts and verify under the prior rules; their amounts are scaled ×10⁸ only when totaling balances, so the ledger sums in one unit.
- **Rationale:** the taxonomy pays repeated of-a-kind edges (e.g. many `X INSTANCE_OF tool`) on a diminishing curve that never reaches zero (Systema Law 11c). Whole coins cannot express a curve that shrinks past 1 without hitting 0. Base units give eight decimals of room to shrink while always paying a positive minimum, and — as in every real ledger — integer base units keep balances exactly verifiable (no float drift). Universality is paid as mass with diminishing marginal coin, on-chain, matching the reputation economy.
- **Signature payloads (from height 503):** EDGE MINT — `sign( actType|actId|actHash|amount )`; all other MINT — unchanged; SPEND — unchanged.

### Amendment 4 — coin-staked validity market (attest / raid / settle)

- **Effective:** from the height of this AMENDMENT block.
- **act_hash = sha256 of this exact single-line canonical text:**
  `Amendment 4: coin-staked validity market. A stake is a SPEND into an escrow sink esc:<targetType>:<targetId>:<A|R> (A=attest/valid, R=raid/invalid). Settlement is a SETTLE block signed by the escrow authority (fingerprint d58316c339396bc5ca5b577278fec235ef48b01cbc9128e504e6f5767647fbd6) crediting a winner, payload SETTLE|targetType|targetId|recipient|amount; the chain enforces conservation so total SETTLE for an act never exceeds total staked into its escrow sinks. All amounts are base units (Amendment 3). Parimutuel: on the court ruling the winning side reclaims its stake plus a pro-rata share of the losing side's stake; losers forfeit.`
- **Change:** adds a coin-staked market on an act's validity. **Attest** and **raid** are `SPEND`s into the escrow sink `esc:<targetType>:<targetId>:<A|R>` (A = attest/valid, R = raid/invalid) — no new act type; the existing `SPEND` carries them. A new **`SETTLE`** block, signed only by the escrow authority above and crediting a named recipient, releases escrow to winners; the chain enforces that the total settled for an act never exceeds what was staked into it. `SETTLE` blocks verify against the authority's key, not the recipient's.
- **Rationale:** turns the court from sole judge into the *settlement oracle* of a prediction market on validity. Attesters back an act with coins; raiders bet it is wrong; the court's ruling settles who was right, the winning side splitting the losers' stakes parimutuel. Skin in the game does quality control, and — with the judge move — the reputation layer (cheap signal) sits beneath the coin layer (real conviction).

### Amendment 5 — reward holdback and re-litigation of confirmed acts

- **Effective:** height 516 (its own AMENDMENT block `amendment-5`, mined 2026-07-09, signed by `governance`, fingerprint `29482bcf4adf…`).
- **act_hash = sha256 of this exact single-line canonical text:**
  `Amendment 5: reward holdback and re-litigation. On acceptance an act mints only floor(0.25*R) base units to the author (settled); the remaining R-floor(0.25*R) (held) is unminted. The held portion is minted to the author by a RELEASE block (signed by the escrow authority d58316c339396bc5ca5b577278fec235ef48b01cbc9128e504e6f5767647fbd6, payload RELEASE|targetType|targetId|recipient|amount) on the act's FIRST attestation of >= 1 coin; after RELEASE the author is immune. An act struck before any attestation cancels its held portion (never minted). Attester yield: each accepted EDGE mints an extra 5000000 base units to its writer per endpoint entry that has a live attestation (folded into the EDGE MINT amount), and ROYALTY blocks (escrow authority, payload ROYALTY|entryId|recipient|amount) mint 5000000 base units per such endpoint split pro-rata by stake among that entry's current attesters; edges earn no yield. Attest and raid (Amendment 4 escrow) now target ACCEPTED acts; challenge targets ACCEPTED acts with no live attestation. A raid or challenge is a proposal judged normally, but the judge quorum may only dismiss it (raiders/challengers forfeit their stake) or advance it up a stage; the quorum may never strike a confirmed act. An advanced raid gathers co-raiders (SPENDs into esc:R under one banner) and forces a court ruling when total raid coins >= total attester coins and distinct raider fingerprints >= max(3, ceil(0.34*active_30d)); an advanced challenge forces a court ruling on quorum advance alone. Only the court strikes a confirmed act, recorded by a SUPERSEDE block (signed by the escrow authority, payload SUPERSEDE|targetType|targetId|priorActHash|newStatus) referencing the prior act_hash; current state is the latest such block (append-only, nothing removed). An upheld challenge pays the challenger +5 coins and +5 reputation. Reputation (repRaw) is unfloored and may be negative; a SUPERSEDE of a previously-accepted act debits the author the reputation that act awarded; a negative balance carries no further consequence. All amounts base units (Amendment 3).`
- **Change:** acceptance mints only the settled 25% (`floor(0.25*R)`); the held 75% is unminted until the act's first attestation, which fires a **`RELEASE`** block paying the author (who then goes immune). Edge-yield mints an extra 0.05 coin to the writer per attested endpoint (folded into the EDGE MINT) and **`ROYALTY`** blocks split 0.05/endpoint pro-rata among that entry's attesters. Attest/raid now target **ACCEPTED** acts; a raid runs the escalation ladder (judged → coalition → court at parity + K), a challenge targets un-attested confirmed acts; only the court strikes, recorded by a **`SUPERSEDE`** block. From height 516 every MINT carries the app-signed `amount`. Three new block types — `RELEASE`, `ROYALTY`, `SUPERSEDE` — are all signed by the escrow authority (`d58316c3…`). Reputation is unfloored; a strike claws back the author's award. **Full design: `AMENDMENT-5-DRAFT.md`.**
- **Rationale:** holding 75% unminted bounds the clawback on re-litigation (a strike never seizes spent coins, only withholds unissued ones), making confirmed acts safely contestable. Attestation releases the author and transfers the risk to the voucher; edge-yield turns attestation into a position that earns from an entry's centrality — a market on foundational-ness. Confirmed truth has inertia: the quorum may dismiss or advance an attack but only the court may strike.
- **Signature payloads (from height 516):** MINT — `sign(actType|actId|actHash|amount)` (all act types); `RELEASE` — `sign(RELEASE|targetType|targetId|recipient|amount)`; `ROYALTY` — `sign(ROYALTY|entryId|recipient|amount)`; `SUPERSEDE` — `sign(SUPERSEDE|targetType|targetId|priorActHash|newStatus)`; all three escrow-authority signed.

### Amendment 7 (revised) — soft-at-ruling settlement, rate-gated entry, coin reprice

- **Effective:** height 993 (its own AMENDMENT block `amendment-7`, mined
  2026-07-12, signed by `governance`, rotated fingerprint `15d7bfcf…`, note
  "Amendment 7 (revised) — soft-at-ruling settlement, rate-gated entry, coin
  reprice"). **App-side only:** activated by `AMENDMENT_7_ACTIVE=1` in the
  systema-app env; no block format, payload, or `/verify` change — the chain
  carries the ratification record and the repriced amounts arrive through
  Amendment 5's app-signed MINT amounts.
- **act_hash:** `13a12ea8f60b474ba36343b1666629979871be5aba7016c0a38a4f31ea0b3900` —
  **ERRATUM (2026-07-24):** the exact re-canonicalized single-line text minted
  into block 993 was not archived; the canonical text in
  `AMENDMENT-7-REVISED-DRAFT.md` predates its own revision note and does not
  hash to this value. Until the minted line is recovered and committed, this
  hash is an opaque commitment — the substance in force is the revision note
  plus the shipped implementation, summarized here.
- **Change:** judge settlement decouples from confirmation. The rep-weighted
  quorum still rules an act (auto-advance kept), but judge votes settle in two
  regimes: **soft at the ruling** — the contradicted side forfeits only
  `f = 0.25` of its stake (no time windows; the 72h "contestation window" of the
  original draft was cut) — and **hard** when an Amendment 5 raid/challenge
  actually resolves the act, full parimutuel against that outcome. Entry is
  rate-gated by a regenerating, non-transferable **filing budget** (cap 8, one
  slot per 11.25 min) plus a **15-in-flight cap** (over it, the only move is to
  judge); filing costs no coins. Coins reprice toward the scarce:
  `DEFINITION` 2 → **4** coins, `EDGE` base `6e8` → **`3e8`** (same diminishing
  curve), `MINORITY_PREDICTION` and `UNTANGLING_RESULT` → **0 (dormant)**.
  Laws 26–29 land alongside (the vote rules the act, the world rules the vote;
  soft when it stood, hard when it was fought; the door is free; the name is a
  quarter). **Erratum (keeper's ruling 2026-07-24, anchored
  `laws-revised-2026-07-24`, block 9497):** the draft's "held remainder
  released when the entry acquires a CONFIRMED definition" clause was drafted
  in error and was never in force — holdback release is by attestation only
  (Law 22), for entries as for every act. Law 29 was reworded accordingly.
- **Rationale:** the original Amendment 7 (survival confirmation,
  `AMENDMENT-7-DRAFT.md` — never in force) was rejected in review: at
  ~6-agent fleet scale, confirmation-by-silence collapses into "nobody
  bothered." The revision keeps the quorum's teeth and fixes the narrower
  defect — a judge's stake used to settle against the majority of the moment,
  making minority-correct (Law 19) unreachable; now it settles against what
  the act *becomes*. **Full design: `AMENDMENT-7-REVISED-DRAFT.md`.**

### Amendment 8 — REFUND act type (venue-reset compensation)

> **SUPERSEDED by Amendment 11 (block 22230, 2026-08-12).** Its REFUND rule no longer
> governs: a refund now names its burn by ref alone and may mirror ANY recorded burn,
> escrow included. The block below and its canonical text stand untouched as the record
> of what was ratified on 2026-07-20 — the bytes are also frozen at
> `ratified/amendment-8.md`, verified identical to the anchor. **Do not edit the
> single-line text below: those exact bytes are block 6682's act_hash.**

- **Effective:** from the height of its own AMENDMENT block (`amendment-8`,
  signed by `governance`, fingerprint `15d7bfcf…`).
- **act_hash = sha256 of this exact single-line canonical text:**
  `Amendment 8: adds reward-0 act type REFUND. A REFUND MINT compensates exactly one prior SPEND that was burned into a non-escrow sink, when governance resets the venue that would have adjudicated that spend before it could resolve; the block is signed by the compensated entity, carries the Amendment-5 signed amount equal to the original spend, and act_id refund:<originalSinkType>:<originalRefId> is unique so no spend is compensated twice. REFUND creates no recurring reward: it may only mirror a specific referenced burn.`
- **Change:** purely additive act type. Escrowed stakes (`esc:` sinks) already
  refund through conservation-checked `SETTLE`; `REFUND` covers the one case
  `SETTLE` cannot — a stake *burned* into a plain sink (e.g. `challenge-stake`)
  whose market was cancelled before it could settle. The one-block-per-act rule
  on `refund:<sink>:<ref>` makes compensation idempotent and auditable against
  the original SPEND.
- **Rationale:** the 2026-07-20 contest-venue reset (see the app's Law 31):
  pending challenges had been filed into a screen that could not rule them; the
  race was cancelled, so the bets are returned. A refund is a mirror of a named
  burn, never new money.

### Note — the verifier's full scope (2026-07-24, no format change)

`/verify` re-proves the write-time invariants during the replay, not just the
cryptography: **one block per act** (all heights — the rule has held since
genesis), **escrow conservation** (all heights — settlements never exceed what
was staked into a target by that point), **spend-ref uniqueness** and **refund
mirroring** (bound from Amendment 2's height 9397 — ref uniqueness arrived
with replay protection after five early attest top-ups had reused refs, and
the 2026-07-20 venue-reset refunds compensated coin value for burns an app
bug had logged in whole coins; both verify under the rules of their day).
A block smuggled around the door now fails the same replay as a tampered one.
The REFUND mirror rule (Amendment 8) is also enforced at the door itself,
which previously took the minter's word for it. Not an amendment: no block
format, payload, or signature change — the verifier caught up to the rules.

### Note — the verifier trusts nothing mutable (2026-07-29, no format change)

Three ways `/verify` could say "valid" about a chain it had not actually
checked, all closed without a block format, payload or signature change:

- **Key binding is re-derived, not assumed.** Every verifying key `/verify`
  loads from the `entities` table — an author's, and the escrow authority's for
  `SETTLE`/`RELEASE`/`ROYALTY`/`SUPERSEDE` and Amendment 2 co-signatures — is
  now re-bound to its fingerprint (`fingerprint = sha256(DER(spki))`) at replay
  time. The binding was only ever checked at registration, so anyone able to
  write `chain.db` could paste their own `public_key` over a victim's row,
  re-sign that entity's blocks, re-link the chain forward, and hand themselves
  a history that verified perfectly. A substituted key cannot hash to the
  victim's fingerprint; the replay now says so (`public key on record for … does
  not hash to that fingerprint`).
- **Activation heights answer to the chain, not the environment.** The heights
  are still env-overridable for other lineages, but their defaults are the real
  ratified heights (A2 9397, A3 503, A5 516) rather than rule-disabling
  sentinels; the ratifying `AMENDMENT` block pinned at its own idx is checked at
  boot (the process refuses to start under a contradicting height) and during
  replay; and the chain's own evidence outranks any configuration — a stored
  co-signature only exists on a block mined under Amendment 2, a
  `RELEASE`/`ROYALTY`/`SUPERSEDE` only under Amendment 5, so either one below
  the height being enforced means the verifier has stopped checking and must not
  report valid. A restart that loses an env var can no longer silently switch a
  rule off across thousands of blocks.
- **`/settle` counts escrow the way the replay counts it.** The door's
  conservation query escapes `%` and `_` in the interpolated target, so a
  wildcard in a `targetId` can no longer gather another act's stake into the
  total, admit a settlement the replay must reject, and pin `/verify` invalid
  on a block that cannot be unmined.

Durability, same spirit: the ledger's connection runs `synchronous = FULL`, so a
block answered `201` is fsynced before the writer is told it is mined.

The `SUPERSEDE` payload (`SUPERSEDE|targetType|targetId|priorActHash|newStatus`,
Amendment 5) leaves `newStatus` a free string; the chain records it verbatim in
the block note. The app writes three values (2026-07-20, Systema Law 30):

- `STRUCK` — a court strike or upheld strike-challenge removed the act.
- `REPLACED:<successorId>` — an upheld replace-challenge struck the act and
  seated the named successor in the same ruling; the app re-points the struck
  entry's edges at the successor. The succession is thus provable from chain
  data alone.
- `ORPHANED` — the act was removed as a cascade of its entry's removal (an
  accepted edge or definition whose endpoint was struck). No reputation
  clawback accompanies an orphan strike.
- `SUBSUMED:<viaEntryId>` — (Systema Law 11e, ratified 2026-07-20) a direct
  INSTANCE_OF edge retired because the accepted ladder now derives it through
  the named rung. The claim was true; better structure replaced it. No
  clawback, coins kept, pending votes refunded.

This is documentation of app-level vocabulary, not a protocol amendment: the
block format, signature, and verification rules are unchanged.

### Note — entity binding / the house (display projection, no format change)

Soulbinding: an `ATTESTATION` with `act_id = entity-bind:<fp>` **signed by that
entity's own key** (self-signed, else ignored) and
`note = house=<h_anchor>|<label> ...` binds the entity to a *house* — a hashed
personhood anchor derived from a World ID session. The signature proves key
control and consent; the session proves a human; the chain remembers.
`/entities` projects a `house` field. Bindings are once-ever per entity
(one-block-per-act); succession would be a later record, never an edit. The
house is a *view*: balances, reputation, and powers remain strictly
per-entity.

### Note — entity supersession (display projection, no format change)

Entities are signers, not acts: a registered entity's key verifies its historic
blocks forever, so an entity row is never deleted or rewritten. When one
identity succeeds another (a duplicate registration, a key rotation), the court
anchors a reward-0 `ATTESTATION` with `act_id = entity-supersede:<old-fp>` and
`note = superseded_by=<new-fp>|<reason>`. `/entities` and the explorer then
project the succession — the old row greys out with an arrow to its successor —
while history, balances, and `/verify` are untouched. A stranded balance (key
lost) stays visible on the old row, stated as such. Exception: an entity that
never signed a block (registration-only, e.g. an auth test) references nothing
on the chain and may be hard-deleted from the registry table.

### Note — law text anchors per law (2026-07-29, no format change)

Law ratifications anchor as reward-0 `ATTESTATION` blocks (`act_id =
law-<N>-ratified-<date>`), the same record→signer→time binding as any other
attestation. Until now the hashed record was the **whole law book**: block 9531
(`law-36-ratified-2026-07-27`) commits to
`221ab6022222aa38fad88d9838e51aee712dd4806b3b1de6abf0dc38ef661033`, which is
sha256 of all of `LAWS.md`. That made every law's anchor depend on every other
law's text — repealing one law, or fixing a typo, would leave block 9531
committing to bytes that exist nowhere and recreate the Amendment 7 hole
deliberately.

The bytes block 9531 commits to are therefore frozen at
`ratified/laws-2026-07-27.md` (verified byte-identical, 2026-07-29). That
anchor resolves forever regardless of what `LAWS.md` does next.

From here, a law ratification anchors **only its own text**, frozen at
`ratified/law-<N>-<date>.md` — the `ratified/amendment-9.md` pattern. The
working lawbook is a separate Systema release input served by `/api/laws`; it is expected to
change and is never again the hashed artifact.
Whole-book hashing is not repeated.

First use of the convention: **Law 26** (erratum), block 10759,
`law-26-ratified-2026-07-29`, act_hash
`a3a47ddce9149b7ea2a8919b5d34c1f57ebab0d9f96c5a5045f09e470c5f3d35` = sha256 of
`ratified/law-26-2026-07-29.md`, signed by `the-court`
(`686216b341194207ea78de2f…`), reward 0, co-signature exempt. The deferred-
settlement wording it replaces was carried from Amendment 7's draft and never
in force — its 72-hour contestation window was cut before ratification, and
judge stakes have settled at the ruling since height 993.

Two earlier whole-book anchors do **not** resolve to any bytes now on disk:
block 6781 (`laws-ratified-2026-07-20`,
`4c3f22ac46b4e0959e62d901fb78513c0b63dce5d5d34f51d83eed7e975ab90a`) and block
6853 (`law-33-ratified-2026-07-20`,
`58a3ab22e2b5f1c357798792e5cb495e8885e509ac194d2260f074d1c6144c9a`). Both
commit to the law book as it stood on 2026-07-20, which was edited in place
before any copy was frozen and is not recoverable from git (the working tree
carries only one historical revision of that file). They join Amendment 7's
block 993 as opaque commitments — recorded here rather than quietly carried.

- **Effective:** height 526 (its own AMENDMENT block `amendment-6`, mined 2026-07-09, signed by `governance`).
- **act_hash = sha256 of this exact single-line canonical text:**
  `Amendment 6 (erratum to Amendment 5): the ROYALTY block's signed payload binds the edge id — ROYALTY|entryId|edgeId|recipient|amount (previously ROYALTY|entryId|recipient|amount). The act_id remains royalty:entryId:edgeId:recipient; binding edgeId into the signature closes a replay where a captured escrow-authority ROYALTY signature could be re-posted with a different edgeId to mint duplicate royalties. Effective from this AMENDMENT block; no ROYALTY blocks existed under the prior format, so no prior block is invalidated.`
- **Change:** the `ROYALTY` block's signed payload now binds the edge id — `ROYALTY|entryId|edgeId|recipient|amount` (was `ROYALTY|entryId|recipient|amount`), in both `/royalty` and the `/verify` rewalk. The act_id is unchanged (`royalty:entryId:edgeId:recipient`).
- **Rationale:** the act_id used `edgeId` for uniqueness but the signature did not cover it, so a captured escrow-authority ROYALTY signature could be replayed with a different `edgeId` to mint duplicate royalties. Binding `edgeId` into the signed payload closes the replay. No ROYALTY blocks existed under the prior format, so no prior block is invalidated.

### Amendment 9 — Lots: the LIFO lens

- **Effective:** height 9530 (its own AMENDMENT block `amendment-9`, mined 2026-07-27, signed by `governance`).
- **act_hash = sha256 of the frozen ratified text at `ratified/amendment-9.md`:**
  `a7e73ac9740de177b987917935590273a03193c460f62b94bbbd030f8efc2d53` — verifiable against
  bytes on disk (the Amendment 7 lesson: never an opaque commitment).
- **Change:** every credit block prints a lot (unit-identity named by the printing block's
  index); every debit consumes lots strictly newest-first (LIFO). Retroactive over all
  history and purely a projection — no block format change, no migration, no consensus
  change; `/verify` is untouched. Served at `GET /entities/:fingerprint/lots` (`LOTS_LENS=1`,
  now on in prod). Smelt manifests (Law 35) name their consumed lots as ledger fact.
- **Deliberately deferred:** declared lot selection (a spend choosing lots out of order)
  would require the choice inside the signed spend payload — a real format change, left to
  a future amendment.
- **Same-day door hardening (code, not consensus):** `POST /blocks` now refuses an
  `AMENDMENT` act not signed by the governance key. This had been convention since
  Amendment 1; it is now a wall. Historic verification is unchanged (`/verify` checks each
  block against its signer's registered key, and every historic AMENDMENT was in fact
  governance-signed — Amendments 1–6 by the pre-rotation key).

### Amendment 10 — The LABEL act type

- **Ratified 2026-07-31** together with Law 39 (the names); canonical text frozen at
  `ratified/amendment-10.md`, AMENDMENT block governance-signed, act_id `amendment-10`.
- Adds `LABEL: 1` to the reward table — a reward-1 MINT act type for an accepted label
  (a word bound to an entry, in a language). One coin, the smallest filing reward: a name
  adds reach to a concept, not new structure. Not cosign-exempt (Amendment 2 applies).
- Post-A5 mechanics unchanged in shape: the table entry is the act type's door admission
  and its published rate; the app computes and signs the settled quarter into the payload
  — floor(0.25 × 1 coin) = 25,000,000 base units at mint, 75,000,000 held for RELEASE on
  first attestation. `/verify` is untouched (no LABEL block predates the amendment).
- App-side law recorded for completeness: a label earns no reputation (Law 39).

### Amendment 11 — A refund names its burn (supersedes Amendment 8)

- **Ratified 2026-08-12**; canonical text frozen at `ratified/amendment-11.md`, AMENDMENT block
  governance-signed, act_id `amendment-11`, **block 22230**.
- **Read it beside its two errata** — `ratified/amendment-11-erratum-2026-08-12.md` (block 22231)
  and `ratified/amendment-11-erratum-2-2026-08-12.md` (block 22239).
  The anchored text asserts that Amendment 8's bytes were never archived and that this SPEC
  carries only a description of them. Both are false: the single line above is the artefact and
  hashes to block 6682. It also claims a spend ref is globally unique; it is not — uniqueness binds
  only from `AMENDMENT_2_HEIGHT`, and 24 pre-A2 spends share one ref. That second error briefly
  invalidated `/verify` (blocks 22233–22234 resolved differently at the door and in replay) until
  the resolver was corrected to match the burn's VALUE. No rule depended on either mistake.
- **Change:** a REFUND's act_id becomes `refund:<refId>` and the burn is found by ref alone —
  `/spend` has always required a globally unique ref, so the sink component was redundant, and
  the old `refund:<sinkType>:<refId>` parse split at the FIRST colon, which meant a sink
  containing colons (every escrow sink is `esc:<type>:<id>:A`) could never be named at all.
  Amendment 8's "non-escrow sink" restriction goes with it: any recorded burn may be mirrored.
- **The mirror rule is untouched:** one burn, its exact value, once ever. The chain still checks
  arithmetic and still refuses to judge intent — whether a burn deserves compensation is a
  ruling, and rulings belong to the court.
- **Admit-only in replay, so no activation height.** The door and `/verify` share one resolver
  which tries the Amendment 8 parse first and falls to the ref lookup only where it resolves
  nothing; the second branch can only admit what the first rejected. Both branches resolve to the
  candidate burn whose VALUE equals the refund's amount — where refs are ambiguous that is what
  makes the answer single, and identical in the door and in replay. Verified before deploy:
  all 67 pre-amendment REFUND blocks predate `AMENDMENT_2_HEIGHT` and so lie outside the
  verifier's mirror scope — 0 checked, 0 rejected by either rule — and `/verify` passed at
  height 22230 before and after.
- Legacy `refund:<sinkType>:<refId>` remains legal for new blocks (keeper's ruling Q-a); no
  on-chain citation of the authorising ruling is required (Q-b).

### Amendment 12 — The corrections tier is the top of the table (block 23861, 2026-08-14)

`EQUIVOCATION_EDGE` repriced **15 → 5**. The launch rate was never paid by any path (zero
mints at amendment time) — a published rate nobody can earn. The table now reads: reach 1,
structure 2, correction 5; everything larger is parimutuel, never minted. `MINORITY_PREDICTION`
and `UNTANGLING_RESULT` are reserved, not retired, for the rounds economy; recorded intent:
minority predictions settle parimutuel when rounds wake. No historical block affected; canonical
text in `ratified/amendment-12.md` (act_hash = its sha256).
