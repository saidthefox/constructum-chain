# Amendment 9 — Lots: the LIFO lens

**Status: RATIFIED — AMENDMENT block at height 9530 (2026-07-27), governance-signed. act_hash `a7e73ac9740de177b987917935590273a03193c460f62b94bbbd030f8efc2d53` = sha256 of the frozen ratified text at `ratified/amendment-9.md` — the hash is verifiable against bytes on disk, not an opaque commitment (the Amendment 7 lesson).**

## The rule

1. Every credit block **prints a lot**: unit-identity for its amount, named by the block
   index that printed it. A lot's origin is the act that printed it — a reward, a release,
   a royalty, a settlement, a refund. Upstream history (whose burned stakes funded a
   settlement, which spend a refund mirrors) is lineage, reachable through the origin block.
2. Every debit **consumes lots strictly newest-first (LIFO)** — off the top of the stack,
   in the order the stack was made.
3. This rule is **retroactive over all history and purely a projection**: the chain's
   ordered record already determines every lot uniquely. No block format changes; no
   migration; no seam. The amendment declares the lens, it does not alter the ledger.
4. `GET /entities/:fingerprint/lots` serves the current lot-set. Smelts (Law 35 draft)
   name their consumed lots in the ingot manifest — nugget-level provenance as ledger
   fact.
5. Deliberately deferred: **declared lot selection** (a spend choosing specific lots out
   of order) would require recording the choice inside the signed spend payload — a real
   format change. LIFO-only keeps determinism and zero migration; selection may come as a
   future amendment if the forge's stories demand it.

## Why

Balances have perfect inflow attribution (every mint is a block) but no unit identity —
the bathtub problem. LIFO is the consumption order that is deterministic, requires no
new consensus data, and matches the truth of a stack: daily churn spends daily income, and an entity's founding earnings are bedrock — the last to leave. Under
this lens, "value that remembers its doing" is not a metaphor: every base unit in every
balance has a computable biography, and always did.
