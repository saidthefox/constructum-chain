# Amendment 12 — The corrections tier is the top of the table

**Status: RATIFIED 2026-08-14 by the keeper. This file is the frozen canonical text; its sha256 is the on-chain act_hash.**

`EQUIVOCATION_EDGE` is repriced **15 → 5**.

The launch table promised "the top award" for an upheld equivocation edge, and no path in the
application has ever paid it: as of this amendment the chain holds zero `EQUIVOCATION_EDGE`
mints. The rate was a relic of pre-launch guessing, and a published rate nobody can earn is a
standing falsehood on an append-only ledger.

The coherent price is the tier the economy actually has. The table reads as one sentence:
**reach pays 1** (a name), **structure pays 2** (an act), **correction pays 5** (an upheld
contest, an untangling, an equivocation edge) — and everything larger is won from other
players through the parimutuel markets, never minted. Five divides exactly under Amendment 5's
holdback (5 coins = 500,000,000 base; the settled quarter is 125,000,000, and
settled + held ≡ R by construction — no rounding path exists in the coin economy).

`MINORITY_PREDICTION` (10) and `UNTANGLING_RESULT` (5) are **reserved, not retired** — the
keeper holds the rounds economy for a real population. Recorded intent for that day: a
minority prediction is a market position and should settle parimutuel, not flat; flat-minting
it would invite manufactured majorities to bet against.

No historical block is affected: the repriced rate has never been paid, so `/verify` is
untouched at every height.
