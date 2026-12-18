# Amendment 10 — The LABEL act type

**Status: RATIFIED 2026-07-31 by the keeper, together with Law 39 (the names). This file is the canonical text; its sha256 is the AMENDMENT block's act_hash. Additive, the Amendment 1 shape: one new act type in the reward table, no new block types, no changes to any verification rule.**

## What it does

Adds `LABEL: 1` to the `REWARDS` table — a reward-1 MINT act type for an accepted label (a word bound to an entry, in a language, per Law 39). One coin: the smallest reward in the table, below the 2 of entries, definitions, and edges, because a name adds reach to a concept but no new structure.

## Mechanics

- A `LABEL` MINT is filed by the app on the label's acceptance, exactly as `NEW_ENTRY`/`DEFINITION`/`EDGE` mints are — author-signed, system co-signed (Amendment 2; LABEL is not exempt), act_hash = the label's content hash, one block per act (`actId` = the label id).
- Post-Amendment-5, the table entry is the act type's admission at the door and its published rate at `GET /`; the **app computes and signs the settled amount into the payload**, as with every filing act since Amendment 5. For LABEL that is floor(0.25 × 1 coin) = 25,000,000 base units settled at mint, 75,000,000 held back, released by attestation (Law 22). Integer-exact at every step.
- No verification change: `/verify` recomputes signatures and balances from block data and consults the reward table nowhere in replay; no `LABEL` block exists before this amendment's block, so history is untouched. The door's act-type check admits `LABEL` from deploy.
- A label earns no reputation (Law 39) — the app simply never calls the reputation award for LABEL acceptances. This is app-side law, recorded here for completeness; the chain neither knows nor cares.

## Non-goals

No transfer, no new signers, no new block types, no change to any existing reward. The backfilled canonical names of the existing record mint nothing — rewards flow only forward (Law 39).

## Ratification

Governance-signed `AMENDMENT` block, act_id `amendment-10`, act_hash = sha256 of this file. Folded into SPEC.md per the standing process.
