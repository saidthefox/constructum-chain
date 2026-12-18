# Second erratum to Amendment 11 — a ref does not always name one burn

**Status: ERRATUM, recorded 2026-08-12, governance-signed. This file is the frozen erratum text; its sha256 is the on-chain act_hash. It corrects a statement of fact in the canonical text of Amendment 11 (block 22230) and records the incident that exposed it. The mirror rule is unchanged.**

## What Amendment 11 says, and what is wrong with it

Amendment 11 justifies naming a burn by its ref alone with this:

> **The sink component was always redundant.** `/spend` has required a ref since it was written and refuses a duplicate across every SPEND block, so a ref is globally unique by construction.

**Refs are not globally unique.** Uniqueness binds only from `AMENDMENT_2_HEIGHT` (9397) — `SPEC.md` lists spend-ref uniqueness among the rules the verifier holds *"from Amendment 2's height"*, and the door's own guard reads `b.idx >= AMENDMENT_2_HEIGHT`. Before that height, and before the UUID suffix was added to make a staker's top-ups distinguishable, one ref names many burns: **24 SPEND blocks share the ref `ATTEST:cmr784ql70004s126xidclkdv`**, carrying three different amounts.

The claim was checkable in one query and was asserted from a reading of the code instead.

## What it cost

Lookup by ref alone is well defined only where refs are unique. Where they are not, the door and the verifier resolved *different* burns for the same refund — the door took whichever row its query returned, the verifier kept the last one its replay had indexed. Both were arbitrary, and they disagreed.

On 2026-08-12, seven REFUND blocks (22232–22238) were minted to pay escrow that settlement could no longer release. Two of them — **22233 and 22234** — named refs with candidates of differing values. The door admitted them; the replay rejected them. **`/verify` reported invalid at height 22238** until the resolver was corrected. No block was lost: the chain's data was intact throughout, and the failure was one of interpretation, not of record.

## The correction

The resolver — one function, read by the door and by `/verify` — now resolves a refund to **the candidate burn whose value equals the refund's own amount**. The amount is what makes the answer single where the ref does not.

This is strictly narrower than what the door did before: it requires a burn of exactly this value to exist under that ref, rather than accepting whichever row a query happened to return. And it is the *same* answer in both callers, which an arbitrary pick can never be. Verified against the whole chain before deployment — all seven blocks resolve, the 67 pre-Amendment-2 refunds remain outside the verifier's scope as they always were, and `/verify` passes at height 22238.

## What stands, and what is now known to be bounded

The mirror rule is untouched in substance: **a refund still mirrors one recorded burn, at that burn's exact value, and `act_id` uniqueness still means one refund per ref.**

What this erratum makes explicit is the *limit* of "once ever" where refs are ambiguous. It is enforced **per act_id, not per burn**: several burns sharing one ref can be compensated at most once through that ref. That direction is safe — it under-compensates, never over — and it is the reason the incident cost nothing but validity. Of 9.5 coins stranded, 6.5 were paid; the remaining 3 sit behind refs already spent on an earlier refund, and are recorded as owed rather than quietly written off.

## Why an erratum, again

Amendment 11 is anchored at block 22230 and cannot be edited without contradicting its own hash; the first erratum stands at 22231. The record is corrected by adding to it. A rule was not misstated here either — a fact about the archive was, and now a fact about ref uniqueness — so Amendment 11 remains in force exactly as anchored, with both errata read beside it.

## Anchoring

Governance-signed `ATTESTATION`, act_id `amendment-11-erratum-2-2026-08-12`, act_hash = sha256 of this file. Blocks 22230 and 22231 stand; `SPEC.md` cites all three.
