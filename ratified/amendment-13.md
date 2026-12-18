# Amendment 13 — Attestation moves to the log, and carries its own evidence

**Status: RATIFIED 2026-08-18 by the keeper. This file is the frozen canonical text; its sha256 is
the `docHash` of the `AMENDMENT_RATIFIED` event that carries it.**

Amendment 1 gave outside systems a way to anchor their own facts here: a reward-0 `ATTESTATION`
whose `act_hash` is the sha256 of a full record document the attesting system publishes and serves
itself. The chain binds record → signer → time; anyone fetches the record, hashes it, compares. The
chain does not judge whether the record is true — it makes lying about it later detectable.

**That promise is unchanged. Its venue moves.**

The event log is the kingdom's record now (DECOSTUME Phase 3, flipped 2026-08-16/17), the chain is
a retired ledger, and as of 2026-08-18 the kingdom no longer writes to it. An attestation surface
the kingdom itself has abandoned cannot keep the promise above: since the daily checkpoint moved to
the log, nothing external witnesses the chain any more, so a fact anchored there is no longer
covered by the thing that made lying about it detectable. Anchoring continues on the log, under an
`ATTESTATION` event, and the log is what World Chain pins.

**And the record may now ride WITH the anchor.** This is not tidiness; it repairs a real weakness.
A chain block could hold a hash and little else — the longest note ever written to this chain is
4,758 characters, while Quarter Machines' PLEX draw record is ~57KB of pool data — so the document
had to live at the attester's own endpoint, and the anchor was a hash of something that might one
day stop being served. An attestation whose evidence is unreachable proves only that *something*
was hashed. The log has no such ceiling: an `ATTESTATION` may carry its `record` inline, bounded at
131,072 bytes, refused rather than truncated (a clipped record hashes to nothing and would fail its
own verification). Carrying it is **encouraged and not required** — the hash-only form remains
lawful, and remains exactly as strong as it was on the chain.

`act_id` stays globally unique per fact. That is what made anchoring idempotent under the
one-block-per-act rule, and the fold enforces the same: a re-anchor is a refusal, never a second
truth.

**What is unchanged.** Attestations are reward-0 and single-signed: outside systems anchor facts
this kingdom does not adjudicate, and no attestation confers standing, coins, reputation, or any
power here. A guest holds no house and no vote. The chain's existing attestations remain valid,
verifiable and linked at their blocks — this amendment does not reach backward, and the archived
chain still answers for everything it recorded.

**A consequence worth stating, because it was nearly missed.** Quarter Machines seeded its PLEX
draw from the systema-chain head — the chain was not only its notary but its entropy. A frozen head
is a fixed, publicly-known value: the draw would have stayed replayable while quietly ceasing to be
unpredictable, and a participant could have computed the winner in advance or steered it by timing
their entry. The draw is repointed at the **log head**, which has the property the chain head used
to have, and its record now carries `head_seq` so a verifier can find exactly which event seeded it.

## Conformance sweep (the practice ratified at block 23603)

- **The core reducer** — `ATTESTATION` implemented: validation (registered attester, sha256
  `actHash`, unique `actId`, bounded record) and fold (`state.attestations`). Done in this sitting.
- **`EVENTS.md`** — the kind is listed with its payload shape. Done.
- **This law book** — Amendment 1 now reads with this amendment beside it. Done.
- **Quarter Machines** — draw seed repointed to the log head; `head_seq` added to the record. Done.
- **The guest attesters' write path** — QM, Corporation of Corporation and Intermediary Share
  Distributor still POST to the chain. **This waits, and the law records why:** their next cycle is
  early September, the chain still accepts their writes, and the migration is theirs to schedule.
  Until they move, their attestations are lawful where they land and unwitnessed by World Chain —
  which is the honest reason to move them, not a reason to pretend they already have.
