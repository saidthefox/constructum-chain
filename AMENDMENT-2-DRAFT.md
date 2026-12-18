# Amendment 2 (DRAFT) — System co-signature on MINT

**Status: ADOPTED — IN FORCE from height 9397.** Ratified by its own AMENDMENT
block (`amendment-2`, height 9396, mined 2026-07-24, signed by `governance`,
rotated fingerprint `15d7bfcf…`, act_hash
`4d280bb781917c108905c10a7f18f76beb60d1cd2c6babb27be988f05b653cc0`); production
runs `AMENDMENT_2_HEIGHT=9397` — the first block after the activating restart.
Rehearsed on staging at height 7695 before ratification. Canonical text and the
normative summary live in `SPEC.md` under `## Amendments`; this file is the full
design rationale, kept as written at ratification.

## The gap

The chain records *who claimed what, when* — but nothing on the chain proves the
taxonomy actually **accepted** the claimed act. `POST /blocks` checks that the
writer holds the shared write token, that the author is a registered entity, and
that the author's signature verifies. The write token is held by three services;
a single leaked token is enough to mint a fabricated contribution history for
any registered entity. SPEC.md has named this gap since Amendment 2 was first
sketched: "any registered entity can claim any act."

## The rule

1. At/after the effective height, every `MINT` block whose `act_type` is **not**
   `ATTESTATION` or `AMENDMENT` must carry a **co-signature** by the system
   entity — the escrow authority
   (`d58316c339396bc5ca5b577278fec235ef48b01cbc9128e504e6f5767647fbd6`), the
   same key that already speaks for the app in SETTLE, RELEASE, ROYALTY, and
   SUPERSEDE. No new key, no new trust root.
2. The co-signed payload binds the act **and its claiming author**:
   `cosign|actType|actId|actHash|amount|authorFingerprint`. Binding the author
   fingerprint prevents a captured co-signature from being replayed to credit a
   different entity with the same act.
3. The co-signature is stored in a new nullable `cosignature` column and woven
   into the block hash (**format v3**, below), so it is as tamper-evident as
   everything else in the block.
4. `/verify` requires a valid co-signature on every non-exempt MINT at/after the
   effective height, reconstructing the payload from block data alone.
5. **Exemptions.** `ATTESTATION` stays single-signed: external attesters
   (Quarter Machines, the court cron) anchor facts the system does not
   adjudicate, and requiring the app's countersignature would make the app a
   gatekeeper of facts it knows nothing about. `AMENDMENT` stays
   governance-signed: governance outranks the app and must never need its
   permission. Everything else — including `REFUND`, which mints real coins from
   an author-signed amount — requires the co-signature; for REFUND this also
   closes the side-gap that the chain never checks the mirrored SPEND itself.
6. A `cosignature` offered **before** the effective height is ignored and not
   stored, so the app may begin co-signing ahead of the flip. Blocks before the
   effective height are unchanged and verify under their prior rules.

## Canonical text

**act_hash = sha256 of this exact single-line canonical text:**

`Amendment 2: system co-signature on MINT. At/after the effective height every MINT block whose act_type is not ATTESTATION or AMENDMENT must carry a co-signature by the system entity (the escrow authority, fingerprint d58316c339396bc5ca5b577278fec235ef48b01cbc9128e504e6f5767647fbd6) over the payload cosign|actType|actId|actHash|amount|authorFingerprint, stored in the nullable cosignature column; blocks carrying a cosignature hash under formula v3 = sha256(idx|ts|block_type|act_type|act_id|act_hash|fingerprint|signature|amount|prev_hash|entity_prev_hash|cosignature); /verify requires a valid co-signature on every non-exempt MINT at/after the effective height; ATTESTATION stays single-signed (external attesters anchor facts the system does not adjudicate) and AMENDMENT stays governance-signed; a cosignature offered before the effective height is ignored and not stored; blocks before the effective height are unchanged and verify under prior rules.`

## Block format v3

```
hash = sha256( idx | ts | block_type | act_type | act_id | act_hash
             | fingerprint | signature | amount | prev_hash
             | entity_prev_hash | cosignature )
```

A block with non-NULL `cosignature` is v3; non-NULL `entity_prev_hash` alone is
v2; both NULL is v1. Exactly the v1→v2 pattern: the column's presence selects
the formula, and every historic hash stays valid.

## What does not change

- SPEND, SETTLE, RELEASE, ROYALTY, SUPERSEDE: untouched (already
  single-authority or holder-signed with their own protections).
- The author's own MINT signature and payload (Amendments 3/5 forms): untouched.
  The co-signature is additive — author proves *who claims*, system proves *the
  rules admitted it*.
- Reads, the write token, one-block-per-act, escrow conservation: untouched. The
  write token demotes from the only wall to the outer wall.

## Rollout

1. Deploy the dormant chain code (this repo; sentinel default keeps behavior
   identical — the test suite in staging can exercise it with
   `AMENDMENT_2_HEIGHT=0` on a fresh chain).
2. App: `mintRewardAct` (and the REFUND path) additionally signs
   `cosign|actType|actId|actHash|amount|authorFp` with the system key and sends
   it as `cosignature`. Pre-flip the chain ignores it, so this ships first
   safely. Quarter Machines and the court cron mint only ATTESTATIONs — no
   change.
3. Governance (offline key) mines the AMENDMENT block: `act_id = amendment-2`,
   `act_hash` = sha256 of the canonical text above.
4. Set `AMENDMENT_2_HEIGHT=<that block's height>` on systema-chain in
   docker-compose (comment it like Amendment 5's), `up -d`. Update SPEC.md from
   this draft.

## Why

Tamper-evidence currently ends at a shared bearer token. After this amendment a
forged contribution needs the app's system key, not merely the write token —
and the proof that the taxonomy admitted each rewarded act rides inside the
block itself, verifiable forever from chain data alone. The chain keeps its
honest scope (it still does not judge truth); it just stops taking the
claimant's word for the acceptance.
