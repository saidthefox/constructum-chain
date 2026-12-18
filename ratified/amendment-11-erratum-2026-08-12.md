# Erratum to Amendment 11 — Amendment 8's text was recoverable

**Status: ERRATUM, recorded 2026-08-12, governance-signed. This file is the frozen erratum text; its sha256 is the on-chain act_hash. It corrects a statement of fact in the canonical text of Amendment 11 (block 22230). It changes no rule.**

## What Amendment 11 says, and what is wrong with it

Amendment 11 carries a section headed *"Amendment 8's text is unrecoverable, so this supersedes rather than edits"*, which states:

> Block 6682 commits to `act_hash 17d5b516bcfce7f343d6…` and nothing on disk hashes to it: Amendment 8 was ratified 2026-07-20, nine days before the freeze convention, and its bytes were never archived. It sits with blocks 6781 and 6853 — anchors pointing at text nobody kept.

and, of `SPEC.md`:

> …remains the best surviving description of what was ratified, and is cited here as description, never as the anchored artefact.

**Both are false.** Amendment 8's canonical text was archived from the beginning, inline in `SPEC.md` rather than as a file in `ratified/`, and `SPEC.md` says so in the line immediately above it: *"act_hash = sha256 of this exact single-line canonical text."* That single line, byte-exact and without a trailing newline, hashes to `17d5b516bcfce7f343d637ec93e5702c8557ef756a448e08811fc3911a83b92e` — block 6682's `act_hash`.

The error was made by searching `ratified/` and the repository root for a *file*, finding none, and concluding the bytes were lost without testing the one claim that would have settled it in a single line. Amendment 8 does **not** belong with blocks 6781 and 6853; those anchors are genuinely unrecoverable, and this one never was.

## The correction

- `SPEC.md` §"Amendment 8 — REFUND act type" **is** that amendment's anchored artefact, not a description of it.
- Those bytes are now also frozen at `ratified/amendment-8.md`, verified byte-identical to the anchor, so the text no longer depends on one paragraph of a larger document surviving intact.
- Amendment 8's own block, 6682, is untouched and resolves correctly.

## What this does not change

Every operative rule of Amendment 11 stands, and none of it rested on the false paragraph: a REFUND still mirrors one recorded burn at its exact value, once ever; a burn is named by `refund:<refId>`; the legacy `refund:<sinkType>:<refId>` form is still resolved first, which is what keeps replay admit-only and needs no activation height; and the rulings on Q-a and Q-b are unaffected.

**The decision to supersede rather than edit also stands**, on the ground that always applied and that the erroneous paragraph obscured: an anchored text is never edited, whether or not its bytes survive. Recoverability was the wrong reason for a right act.

## Why an erratum and not a new amendment

Amendment 11's text is anchored at block 22230 and cannot be altered without contradicting its own hash. The precedent is Law 26, ratified 2026-07-29 as an erratum at block 10759: the record is corrected by adding to it, never by rewriting it. A rule was not misstated here — a fact about the archive was — so no rule needs re-ratifying, and Amendment 11 remains in force exactly as anchored.

## Anchoring

Governance-signed `ATTESTATION`, act_id `amendment-11-erratum-2026-08-12`, act_hash = sha256 of this file. Amendment 11's block 22230 stands; this erratum is read beside it, and `SPEC.md` cites both.
