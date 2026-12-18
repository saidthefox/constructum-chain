# Amendment 11 — A refund names its burn (superseding Amendment 8)

**Status: DRAFT, 2026-08-12, for the keeper's ruling. Supersedes Amendment 8's REFUND rule. Its canonical text will be this file; its sha256 becomes the AMENDMENT block's act_hash. Additive at the door and admit-only in replay: no new act types, no new signers, no change to the amount rule or to conservation.**

## What it does

Keeps the REFUND act type and its mirror rule exactly as they are — a REFUND compensates **one recorded burn, at that burn's value, once ever** — and changes two things around it:

1. **Any burn may be mirrored.** Amendment 8 admitted only a spend "burned into a **non-escrow sink**, when governance resets the venue that would have adjudicated that spend before it could resolve." That restriction goes. A burn is a burn; the reason it stranded is the court's question, not the chain's.
2. **A burn is named by its ref alone** — act_id `refund:<refId>` — instead of `refund:<originalSinkType>:<originalRefId>`.

## Why the form has to change

The old form cannot name most burns, and this is arithmetic rather than opinion. The parser splits at the **first colon** after `refund:`. Escrow sinks are `esc:<targetType>:<targetId>:A` — they contain colons — so the parse yields sink `esc`, which matches no block:

```
refund act_id : refund:esc:ENTRY:cmrclvhox…:A:ATTEST:cmra0tza9…#829ae05f…
parsed sink   : 'esc'
actual sink   : 'esc:ENTRY:cmrclvhox…:A'
```

Amendment 8 was written when the recorded burn classes were single tokens — challenge stakes and smelts — and the form was adequate to them. It has not been adequate to anything else since escrow existed.

**The sink component was always redundant.** `/spend` has required a ref since it was written and refuses a duplicate across every SPEND block, so a ref is globally unique by construction; `/verify` already indexes spends by ref and consults the sink only as a cross-check. Naming a burn twice is precisely what made some burns unnameable.

## Mechanics

- **New form:** `act_id = refund:<refId>`; the burn is `SELECT … WHERE block_type='SPEND' AND act_id = <refId>`. The mirrored amount must equal that burn exactly, as before, and one-block-per-act still means a burn is compensated at most once, forever.
- **The legacy form still validates.** The door and `/verify` attempt the Amendment 8 parse **first**, and fall through to the new one only when it resolves nothing. Every existing block therefore validates bit-for-bit as it does today, including the grandfathered 2026-07-20 venue-reset batch.
- **Admit-only, so no activation height is needed.** The new branch can only accept what the old rule rejected; it can never reject what the old rule accepted. History is untouched by construction rather than by a height, and `/verify` continues to pass over the whole chain.
- **One helper, two callers.** The door and the verifier read the same resolver, so they cannot drift — the failure mode that has cost this system twice in one day is two implementations of one rule.
- Signing is unchanged: the compensated entity signs its own REFUND, the system co-signs (Amendment 2; REFUND is not exempt), and the reward-0 table entry with an Amendment-5 signed amount is unchanged.

## What the chain checks, and what it does not

The chain checks **arithmetic**: this ref names a real burn, the amount equals it, and no refund for that ref exists. All three are mechanical, and the door has enforced them since 2026-07-24 — before that it "took the minter's word for the mirror," which is the mistake this amendment must not reintroduce.

The chain does **not** ask whether a refund is deserved. "A mistake was made" is not a predicate a verifier can evaluate, and a rule the chain cannot check is a rule the chain must trust someone about. Whether a burn should be compensated is a **ruling** — it belongs to the court, in law, on the record. This amendment widens what is *expressible*; it grants no one a new power to decide.

## Amendment 8's text is unrecoverable, so this supersedes rather than edits

Block 6682 commits to `act_hash 17d5b516bcfce7f343d6…` and nothing on disk hashes to it: Amendment 8 was ratified 2026-07-20, nine days before the freeze convention, and its bytes were never archived. It sits with blocks 6781 and 6853 — anchors pointing at text nobody kept.

So its anchor is left exactly as it is. Writing a file now and calling it Amendment 8's ratified text would produce a document whose hash contradicts its own block: authoritative-looking and unverifiable, which is worse than an honest gap. `SPEC.md` §"Amendment 8" remains the best surviving description of what was ratified, and is cited here as description, never as the anchored artefact. **From this amendment's block forward, the REFUND rule is this file.**

## The occasion

Twelve stake rows are owed and unpayable: **Hermes 5.5, Mira 4.0, Fable 2.0, Ezra 1.0 — 12.5 coins.** Settlement paid once per stake **row** while the chain releases once per **(act, recipient)** pair, so a staker holding several rows against one act was paid a single row's worth and the rest were refused into a log line. The per-row payment is fixed forward (2026-08-12), but `/settle` will not accept these: a settle block already exists for every one of those pairs, and that dedup is what makes settlement idempotent under retries. The coins remain in their escrow sinks, conserved and unreleasable.

They are not a venue reset, which is why Amendment 8 cannot reach them. They are an ordinary mistake — the kind this kingdom should be able to correct without amending its chain each time.

## Non-goals

No new act types. No new signers. No transfer. No change to the amount rule, to conservation, or to who may hold coins. No relaxation of the mirror: a REFUND still mirrors one recorded burn at its exact value, once ever. Nothing here makes escrow refundable *instead of* settleable — `/settle` remains the release path, and a refund is what remains when settlement can no longer act.

## Open numbers for the keeper

**Q-a — may new blocks still use the legacy form?** Drafted **yes**: the mirror check governs either way, and refusing it would add a rule to remember for no gain. Ruling *no* would make the new form the only legal one going forward, at the cost of a second condition at the door.

**Q-b — must a refund cite the ruling that authorised it?** Drafted **no on-chain requirement**: the chain checks arithmetic and does not judge intent, and a citation it cannot validate is decoration. The discipline belongs one layer up — the app should mint a refund only on a court act, and the court's ruling is already recorded where rulings are recorded. Ruling *yes* would put a reference in the note, readable by humans and unverifiable by the chain.

## Ratification

Governance-signed `AMENDMENT` block, act_id `amendment-11`, act_hash = sha256 of this file, frozen at `ratified/amendment-11.md` per the convention adopted 2026-07-29. Folded into SPEC.md per the standing process, with Amendment 8's section marked superseded and its block left untouched.
