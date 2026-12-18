# constructum-chain

**Names.** This repository is `constructum-chain`, one of the `constructum-*` repositories of Systema Constructum (the
application is `constructum`). It was developed privately as `systema-chain` and started here afresh on 2026-12-14
with one commit; a commit id older than that day, where a document cites one, belongs to that private history
and cannot be looked up here. Running pieces keep their `systema-*` names: containers, images, services and
package names.

The sealed coin-era ledger behind [Systema Constructum](https://systema.quartermachines.website/about). It is a single-writer, tamper-evident **proof-of-contribution chain** that records who claimed what and keeps every contributor's coin balance as an exact, re-verifiable integer. Signed reputation snapshots also remain as historical attestations; they are not a live reputation ledger. The final block, index 24,488, was appended on 2026-08-18 and writes then closed permanently. Reads and full replay remain available as the bedrock archive for the current event record.

**This is not a cryptocurrency and not proof-of-work.** There is no consensus layer and no mining. Tamper-evidence comes from a hash chain; provenance comes from ed25519 signatures. Acceptance of the underlying *act* is the taxonomy's job — the chain only proves the claim.

- **Protocol spec:** [`SPEC.md`](./SPEC.md) — the retained description of the sealed block protocol,
  invariants, and amendments. The archive no longer accepts protocol changes.
- **Amendment-5 design notes:** [`AMENDMENT-5-DRAFT.md`](./AMENDMENT-5-DRAFT.md).
- **Game-law context:** supplied by the Systema release manifest. The archive proves its own blocks;
  the current served lawbook is not compiled into this repository.

Files named `AMENDMENT-*-DRAFT.md` are historical design material, not proof of ratification.
Frozen ratification and erratum texts live under `ratified/`; their status comes from the recorded
anchor described by `SPEC.md`, not from a filename.

---

## Runtime contract

The container listens on port 4000 as a non-root user. SQLite opens `DB_PATH` as a writable working
copy so it can establish its WAL bookkeeping and run compatibility checks. The reviewed production
deployment therefore mounts the canonical coin archive read-only at `/archive`, copies `chain.db`
and an optional `chain.db-wal` into a private, bounded tmpfs at `/data`, and starts this process with
`CHAIN_SEALED=1`. Do not point `DB_PATH` directly at the canonical archive. The release also pins
the OCI base and resulting image by digest, uses a read-only root filesystem, removes Linux
capabilities, and applies CPU/memory/PID limits in the deployment layer. It does not expose a host
port unless an operator deliberately places a gateway in front of it.

**Environment:**
  - `DB_PATH=/data/chain.db`
  - `PORT=4000`
  - `AMENDMENT_3_HEIGHT` — base-unit rules take force (**503** in the sealed production archive)
  - `AMENDMENT_5_HEIGHT` — the height Amendment 5 takes force (**516**; must match `systema-app`'s env exactly)
  - `AMENDMENT_2_HEIGHT` — co-signature on MINT takes force (**9397** prod; staging overrides per its snapshot)
  - (No height env for Amendment 10 — a new act type takes force at its AMENDMENT block, with no behavioral switch to gate.)
  - `CHAIN_SEALED=1` — mandatory release posture; every write endpoint stays closed
  - `CHAIN_WRITE_TOKENS` — historical writable-mode credentials; omit from a sealed release
  - `CHAIN_WRITE_TOKEN` — deprecated single-writer compatibility input; omit from a sealed release
  - `ESCROW_SETTLER_FP` — staging/test authority override; production uses the retained default
  - `LOTS_LENS=1` — enables the Amendment 9 LIFO lots projection (`/entities/:fp/lots`)
  - `APP_PUBLIC_URL` — optional, explicit HTTP(S) origin where the explorer resolves acts. If it is
    unset, chain inspection still works and act-detail lookup is visibly disabled; the service never
    guesses a machine-specific address.
  - `VERIFY_CACHE_MS` — non-negative `/verify` result cache duration keyed on head hash (default
    60s; 0 in tests)
The application reaches the read surface through its private deployment network. Write endpoints
return closed while `/head`, `/chain`, entity history, and `/verify` remain live.

Configuration is checked before the database is opened. Ports and activation/cache values must be
canonical non-negative integers in range, and `APP_PUBLIC_URL` must be a credential-free HTTP(S)
origin with no path, query, or fragment. Invalid configuration fails startup instead of weakening a
rule or leaking explorer requests to an unrelated host.

**Historical write auth (since 2026-07-27):** in an explicitly unsealed fixture or retained staging
deployment, every write endpoint requires a token from `CHAIN_WRITE_TOKENS` — unset means 503,
wrong means 401, and comparison is timing-safe. The three historical names are `app`,
`quartermachines`, and `court`. In the mandatory production posture, `CHAIN_SEALED=1` returns 410
for every POST before token authentication and no write token is present. A token only opened the
door; it never replaced the signatures required by the block protocol.

Build and test this repository at a reviewed clean commit, record the resulting digest in the stack
release manifest, and select that digest from the deployment repository. This source repository has
no command that implicitly replaces a running archive.

---

## Signing authorities

The archive verifier needs no private signing keys: public keys are retained in the database. The
historical system used three named ed25519 signing authorities; any retained private material is an
operator secret outside the release image and must never be committed, printed, or copied into the
sealed reader:

- **Governance** (`fp 15d7bfcf…`, rotated 2026-07-12; the prior key `29482bcf…` signed Amendments 1–6) — signs `AMENDMENT` blocks only.
- **Escrow / settler** (`fp d58316c3…`) — signs `MINT`, `SETTLE`, `RELEASE`, `ROYALTY`, and `SUPERSEDE`.
- **The court** (`fp 686216b3…`) — signs `ATTESTATION` anchors (daily rep snapshots/dockets, law ratifications, venue records).

Every other block is signed by the acting entity's own registered key. A signature is verifiable forever from data on the chain.

---

## Block types

| Block | Meaning | Signer |
|---|---|---|
| `AMENDMENT` | A rule change, in force at a stated height | governance |
| `MINT` | New coins from an accepted act (25%-now + edge writer-bonus) | author, plus escrow co-signature after Amendment 2 |
| `SPEND` | A stake escrowed/burned (challenge, attest, raid) | the entity |
| `SETTLE` | Parimutuel settlement of a resolved stake pool | escrow |
| `RELEASE` | The held 75% minted on first attestation (Law 22) | escrow |
| `ROYALTY` | Edge yield to an attested entry's writer + attesters (Law 23) | escrow |
| `SUPERSEDE` | A strike/replacement/subsumption — `newStatus` ∈ `STRUCK`, `REPLACED:<id>`, `ORPHANED`, `SUBSUMED:<via>` (app vocabulary; see SPEC note) | escrow |
| `REFUND` | Amendment 8: mirrors exactly one prior burned SPEND when governance resets its venue | compensated entity, plus escrow co-signature after Amendment 2 |

> **Amendment 6 (height 526)** binds `edgeId` into the `ROYALTY` payload (`ROYALTY|entryId|edgeId|recipient|amount`) to close a signature-replay hole. Both the sign and verify paths must include the `edgeId`.
> **Amendment 7 (height 993)** is app-side economics (soft judge settlement, filing budget, reprice) — recorded on-chain, enforced by `systema-app`.
> **Amendment 8 (2026-07-20, height 6682)** adds the reward-0 `REFUND` act type — one block per compensated burn (`refund:<sink>:<ref>`), used once for the contest-venue reset.
> **Amendment 2 (ratified 2026-07-24, in force 9397)** requires a system **co-signature** on non-exempt `MINT`s — proves the taxonomy's rules admitted the act, not just that an entity claimed it.
> **Amendment 9 (height 9530)** adds the **LIFO lots lens** — a pure projection (`/entities/:fp/lots`, gated on `LOTS_LENS=1`), no new block types.
> **Amendment 10 (block 11892, ratified 2026-07-31)** adds the **`LABEL`** act type at reward **1** — a name is an act (Law 39). The smallest filing reward: a label adds reach to a concept, not new structure. Post-A5 the table is the door's admission and the published rate; the app signs the settled quarter (25,000,000 base units) and 75,000,000 is held for `RELEASE`. Not cosign-exempt. First LABEL mint: block 12588.

Coins are integers in base units: **1 coin = 100,000,000 units** (8 decimals). No floating-point coin ever exists.

---

## HTTP API

**Reads:**

| Method | Path | Description |
|---|---|---|
| `GET` | `/` · `/explorer` | service/head summary · human explorer |
| `GET` | `/head` | the latest block |
| `GET` | `/chain?limit=50&before=<idx>` · `/blocks/:idx` | newest-first page (default 50, maximum 500) · one block |
| `GET` | `/entities` · `/entities/:fingerprint` | registered entities + balances |
| `GET` | `/entities/:fingerprint/chain` | one entity's block sub-chain |
| `GET` | `/entities/:fingerprint/lots` | Amendment 9 LIFO lots projection (`LOTS_LENS=1`) |
| `GET` | `/verify` | **full recomputation** — every hash, signature, balance, and per-entity link, under height-appropriate rules. Must always pass. |

**Historical write routes:** the code retains these for fixtures and isolated staging database
history.
Every route returns 410 when `CHAIN_SEALED=1`, which is mandatory for a release of this archive.

| Method | Path |
|---|---|
| `POST` | `/entities/register` |
| `POST` | `/spend` · `/settle` |
| `POST` | `/release` · `/royalty` · `/supersede` |
| `POST` | `/blocks` (low-level append; e.g. `AMENDMENT`) |

---

## Invariants (never amendable)

1. **History is append-only** — no block is ever rewritten, reordered, or deleted; a mistake is corrected by a *later* block.
2. **Every non-genesis block is signed** and verifiable forever.
3. **Rule changes are public** — only via an `AMENDMENT` block at a stated height, mirrored in `SPEC.md`.
4. **`/verify` must pass** — under the rules in force at each block's height.

The genesis block states the only persistence parameter: *that making continues.* Amendments are how it continues.

---

## Operations

- **Build and test:** lifecycle scripts are disabled by the repository's `.npmrc`. The locked
  `better-sqlite3` package carries the reviewed Node 24 binaries used here, so installing it does
  not require or execute a compiler toolchain. On a Node 24 host, install and test with the same
  explicit fail-closed posture used by the image:

  ```sh
  npm ci --ignore-scripts --no-audit --no-fund
  npm test
  ```

  To test a clean committed tree without writing `node_modules` into the checkout, stream it into
  the fuller digest-pinned Node 24 test image. That image includes Git for the release-builder
  regression tests. The smaller release runtime remains pinned to
  `node:24-slim@sha256:2fe369e969550cde8e867afc3fe370b260140cab4a23d467074295b42163d553`
  in `Dockerfile`:

  ```sh
  test "$(git status --porcelain=v1 --untracked-files=normal)" = ""
  git archive --format=tar HEAD | docker run --rm -i \
    --tmpfs /work:rw,exec,size=536870912 \
    --workdir /work \
    node:24-bookworm@sha256:6dac556d980b7f0e5498d08f08cee0ca67798b4ad6c23964a9214920e67758d0 \
    sh -lc 'tar -xf - && npm ci --ignore-scripts --no-audit --no-fund && npm test'
  ```

  Build release images with the repository builder. It refuses a dirty worktree, resolves an exact
  `HEAD` commit, and exports that commit's Git objects to a normalized tar archive outside the
  worktree before invoking BuildKit. Worktree mtimes and ignored files therefore cannot affect the
  artifact:

  ```sh
  revision="$(git rev-parse --verify 'HEAD^{commit}')"
  artifact_dir="$(cd .. && pwd -P)/systema-chain-artifacts-$revision"
  test ! -e "$artifact_dir"
  install -d -m 0700 "$artifact_dir"
  tools/build-release-image.sh "$artifact_dir/systema-chain-a.oci.tar"
  tools/build-release-image.sh "$artifact_dir/systema-chain-b.oci.tar"
  cmp "$artifact_dir/systema-chain-a.oci.tar" "$artifact_dir/systema-chain-b.oci.tar"
  sha256sum "$artifact_dir"/*.oci.tar
  ```

  Each invocation enforces `--pull=false`, `--no-cache`, `--provenance=false`,
  `--platform linux/amd64`, the commit-derived `SOURCE_DATE_EPOCH` and revision, and
  `rewrite-timestamp=true`. It writes a new mode-0600 OCI archive outside the source tree and will
  not overwrite an existing path. For an audit that requires no Docker daemon, use
  `tools/build-release-image.sh --export-context OUTPUT.tar`; the output is the same normalized,
  commit-identifying Git archive that the image build consumes.

  The release image installs the locked `better-sqlite3` package with lifecycle scripts disabled,
  then opens and closes an in-memory database as a build-time native-binding check. This
  deliberately relies on the package's reviewed Node 24 prebuilt binary rather than executing
  install-time build tooling. Build-only npm and Node caches are removed from the same layer so
  they neither bloat nor randomize the result. The Dockerfile rejects
  an absent or malformed 40-character revision and records it as
  `org.opencontainers.image.revision` for stack-manifest validation. It also records the
  component-scoped labels `org.systema.first-party-license.expression=MIT` and
  `org.systema.first-party-license.scope=/app/LICENSE`, and retains that exact license text at the
  named path. It deliberately does not set the standard whole-image
  `org.opencontainers.image.licenses` annotation: the image also contains its Node/Debian base and
  locked third-party dependencies, whose terms remain their own.

  The output is a single-platform OCI archive. The commit export, `SOURCE_DATE_EPOCH`, and
  `rewrite-timestamp=true` normalize independently executed, uncached builds; compare two such
  archives byte-for-byte before selecting the manifest digest. `--provenance=false` is part of the
  release command because an
  attached attestation changes the top-level OCI identity. Produce provenance and an SBOM as
  separate, immutable evidence bound to the selected image digest; do not rebuild that digest with
  embedded provenance or `--sbom`.
- **Verify a running copy:** `curl -fsS http://127.0.0.1:4000/verify`. A non-valid result means stop
  and investigate; never "fix" it by editing the database. The sealed production copy must report
  block 24,488 with head hash
  `a871a3924196415a1a933e40b42ee98a7a086b1afce8b05c47e0df7a4c8c3852`.
- **Back up the archive:** make the source quiescent, copy `chain.db` and any `chain.db-wal` into a
  new versioned directory, and record hashes for both. `chain.db-shm` is transient and should be
  regenerated. Never copy a changing database and WAL in separate moments.
- **Rehearse recovery:** restore those files into a new writable directory, start this exact source
  revision against the copy with `CHAIN_SEALED=1` and the production activation heights, then
  require both the expected head above and `GET /verify` returning `valid: true`. Keep the canonical
  source mounted read-only throughout; the deployment repository implements this same copy-to-tmpfs
  pattern.
- **Never hand-edit `chain.db`.** The whole point is that state is derived by replaying signed blocks. Corrections are new blocks.
- **The archive terminus is fixed at block 24,488.** `GET /head` shows that sealed tip and
  `GET /verify` must always pass. Frozen ratification texts remain under `ratified/`; Amendment 14
  belongs there because the event record commits its exact bytes even though it was ratified after
  the legacy chain stopped accepting blocks.
- **External checkpointing moved to the event record.** The current witness and publication tools
  live in `constructum`, the application repository; they commit the folded log state on World Chain. The archived chain
  terminus is itself committed into that log, so this service no longer runs a growing-head cron.

## License

The software and general technical documentation in this repository are available under the
[MIT License](LICENSE). The npm package remains marked `private` as an
accidental-registry-publication safeguard; that packaging control does not narrow the license
grant. Root-level `AMENDMENT-*-DRAFT.md` files are retained design history under that grant.

The frozen governance and law texts under [`ratified/`](ratified/) are expressly excluded from the
MIT grant. They are available under [CC BY-SA 4.0](ratified/LICENSE). Keep `ratified/LICENSE` in
every source distribution containing those texts. Copyright licensing does not itself give a text
constitutional force; the recorded anchors described by `SPEC.md` determine that status.
