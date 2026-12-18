# Amendment 10 — The LABEL act type (DRAFT)

**Status: RATIFIED 2026-07-31 — canonical text frozen at `ratified/amendment-10.md` (with one clarification added at ratification: post-A5 the table is admission + published rate; the app signs the settled quarter). This draft is design history.**

## What it does

Adds `LABEL: 1` to the `REWARDS` table — a reward-1 MINT act type for an accepted label (a word bound to an entry, in a language, per Law 39). One coin: the smallest reward in the table, below the 2 of entries, definitions, and edges, because a name adds reach to a concept but no new structure.

## Mechanics

- A `LABEL` MINT is filed by the app on the label's acceptance, exactly as `NEW_ENTRY`/`DEFINITION`/`EDGE` mints are — author-signed, system co-signed (Amendment 2), act_hash = the label's content hash, one block per act (`actId` = the label id).
- Amendment 5 economics apply unchanged: 25% settled at mint, 75% held back, released by attestation. (In practice labels will rarely be attested; the holdback simply waits, as Law 29 already established for bare names.)
- No verification change: `/verify` already accepts any act type present in the reward table at replay; no `LABEL` block exists before this amendment's height, so history is untouched. The door's act-type check (`unknown actType`) admits `LABEL` from deploy.

## Non-goals

No transfer, no new signers, no new block types, no change to any existing reward. The backfilled canonical names of the existing record mint nothing — rewards flow only forward (Law 39).

## Ratification

Governance-signed `AMENDMENT` block, act_id `amendment-10`, act_hash = sha256 of the canonical text (this file, finalized), folded into SPEC.md on ratification per the standing process.
