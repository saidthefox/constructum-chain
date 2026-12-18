# Amendment 14 — a contest names its defect

**Status:** RATIFIED by the keeper, 2026-08-19
**Drafted:** 2026-08-19
**Activation:** `activationSeq` to be set at ratification (see §5)

---

## 1. The text

> *Amendment 14: a contest must name the defect it alleges. `CONTEST_FILED` requires a `defect`
> drawn from the ratified list — EQUIVOCATION, MISCLASSIFICATION, DEFINITION_FAILS_TO_CARVE,
> PARAMETER_GAP, SUPERSEDED_BY, OUT_OF_SCOPE — in addition to the reasoning already required at
> that door. A contest filed without one is refused at the door. The requirement takes effect at the
> activation sequence recorded in this amendment; contests filed before it stand exactly as filed.*

---

## 2. Why

`validateContest` is the one door, Law 31 (`ladder.ts:56`). It already refuses a contest with no
`reasoning`, and the refusal reads *"a contest without a defect teaches no one."* The message names
the defect; the rule never required it. `defect` has been
optional since it was introduced, validated only when present.

That gap is not costing us arguments. It is costing us a **fabrication in the projection**:

```
projector.ts:276   challengeType: (str(p, "defect") ?? "OUT_OF_SCOPE")
compare.ts:18      "Challenge.challengeType (until `defect` is required at the flip)"
```

When a contest arrives without a defect, the projector **writes `OUT_OF_SCOPE` as though the
contester had said so** — and the comparison excludes that column, so nothing reports it. A reader
of the projection cannot tell a contester's claim from the projector's guess, and the instrument
that would notice has been told not to look.

This is the same shape as the gallery and ingot gaps closed on 2026-08-19: a surface with law
behind it, a default standing in for a fact, and no instrument watching. The fix there was to make
the record carry the truth. It is the same here.

The secondary benefit is real but smaller: a contester who must choose among six named defects has
to decide *which law the target offends* before filing, and the corpus of contests becomes
countable by kind rather than only readable one at a time.

---

## 3. What it changes

- `validateContest` refuses `CONTEST_FILED` with no `defect`, exactly as it already refuses one
  with no `reasoning`.
- The whitelist is unchanged — the same six values, the same enum the live door already shares.
- `projector.ts` stops defaulting to `OUT_OF_SCOPE`. From the activation sequence forward the
  column is the contester's word or nothing.
- `compare.ts` stops excluding `Challenge.challengeType`. The exclusion was written as temporary —
  *"until `defect` is required"* — and this is that.

## 4. What it does not change

Contests filed before the activation sequence stand as filed. Their projected `challengeType` was
a default and remains one; the exclusion in `compare.ts` must therefore remain **for events below
the boundary**, and that is a bound, not a blanket.

Nothing about who may contest, what it costs, how it settles, or the ladder itself.

---

## 5. The scan, and why the activation sequence still matters

`applyEvent` re-validates as it folds and throws, so any tightening risks turning a lawful past
event into a fold crash. The constitution therefore requires a scan before one is proposed.

**Scanned 2026-08-19, both kingdoms, whole logs:**

| kingdom | `CONTEST_FILED` | would now be refused |
|---|---|---|
| prod | 0 | **0** |
| staging | 7 | **0** |

Every contest ever filed in the log era already carries a defect. The tightening refuses nothing.

**The activation sequence is still required.** Not because this scan found something, but because
the rule is that tightenings arrive through the machinery rather than through a commit — a habit
that is only worth anything when it is kept on the easy cases too. A future reader of the log must
be able to see *when* the door narrowed, and a replay must judge each event under the rule in force
at its own sequence. `activatePending` does that; an edit to the reducer does not.

Set `activationSeq` to a sequence comfortably ahead of the head at ratification, so there is a
visible runway, as `SIGS_FROM_SEQ` had.

---

## 6. Ratification

**The `docHash` is `sha256` of this file's RAW BYTES.** Verified against Amendment 13, whose
recorded hash matches its file exactly and does *not* match the same file trimmed. So once this is
ratified the document is frozen: a whitespace fix, a typo correction, or an editor adding a
trailing newline all break the hash the log commits to. Amend by ratifying a new document, never by
editing a ratified one.

Ratified documents live in `/srv/sites/systema-chain/ratified/` alongside the laws and the earlier
amendments — not in the app repository, despite the chain itself being sealed. The chain stopped
taking blocks; the lawbook it carries is still the lawbook.

1. `AMENDMENT_RATIFIED` from the governance key, carrying this document's hash and the
   `activationSeq`.
2. At that sequence, `activatePending` puts the rule in force; the reducer change ships behind it.
3. `compare.ts`'s exclusion is bounded to events below the activation sequence.

---

*Drafted by Claude (Opus 5) at the keeper's ruling that the defect should be required. The scan is
measured, not assumed; the numbers above are reproducible from either log.*
