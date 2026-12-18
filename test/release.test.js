const assert = require("node:assert/strict")
const { execFileSync, spawnSync } = require("node:child_process")
const { createHash } = require("node:crypto")
const {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} = require("node:fs")
const { tmpdir } = require("node:os")
const { join } = require("node:path")
const test = require("node:test")

const releaseBuilderPath = join(__dirname, "..", "tools", "build-release-image.sh")
const releaseBuilder = readFileSync(releaseBuilderPath, "utf8")

test("the archive image has a pinned base and unprivileged default user", () => {
  const dockerfile = readFileSync(join(__dirname, "..", "Dockerfile"), "utf8")
  assert.match(dockerfile, /^FROM node:24-slim@sha256:[0-9a-f]{64}$/m)
  assert.match(dockerfile, /^ARG SYSTEMA_VCS_REF$/m)
  assert.match(dockerfile, /grep -Eq '\^\[0-9a-f\]\{40\}\$'/)
  assert.match(dockerfile, /^LABEL org\.opencontainers\.image\.revision="\$SYSTEMA_VCS_REF" \\\n      org\.systema\.first-party-license\.expression="MIT" \\\n      org\.systema\.first-party-license\.scope="\/app\/LICENSE"$/m)
  assert.doesNotMatch(dockerfile, /org\.opencontainers\.image\.licenses/)
  assert.match(dockerfile, /^COPY server\.js \.\/$/m)
  assert.match(dockerfile, /^COPY LICENSE \.\/LICENSE$/m)
  assert.doesNotMatch(dockerfile, /^COPY \. \.$/m)
  assert.match(dockerfile, /^RUN mkdir -p \/data && chown node:node \/data$/m)
  assert.match(dockerfile, /^USER node$/m)
})

test("dependency installation is lifecycle-script-free in source, image, and documented tests", () => {
  const dockerfile = readFileSync(join(__dirname, "..", "Dockerfile"), "utf8")
  const readme = readFileSync(join(__dirname, "..", "README.md"), "utf8")
  const npmrc = readFileSync(join(__dirname, "..", ".npmrc"), "utf8")
  const pinnedBase = dockerfile.match(/^FROM (node:24-slim@sha256:[0-9a-f]{64})$/m)?.[1]

  assert.equal(npmrc, "ignore-scripts=true\n")
  assert.ok(pinnedBase, "Dockerfile must identify one digest-pinned Node 24 test environment")
  assert.match(dockerfile, /^COPY \.npmrc package\*\.json \.\/$/m)
  assert.match(dockerfile, /npm ci --omit=dev --ignore-scripts --no-audit --no-fund/)
  assert.match(
    dockerfile,
    /const Database=require\("better-sqlite3"\); const db=new Database\(":memory:"\); db\.close\(\)/,
  )

  const documentedInstalls = [...readme.matchAll(/npm ci[^\n]*/g)].map(([command]) => command)
  assert.ok(documentedInstalls.length >= 2)
  for (const command of documentedInstalls) assert.match(command, /--ignore-scripts/)
  assert.ok(readme.includes(pinnedBase))
  assert.match(readme, /node:24-bookworm@sha256:[0-9a-f]{64}/)
  assert.match(readme, /That image includes Git for the release-builder/)
  assert.match(readme, /git archive --format=tar HEAD \| docker run --rm -i/)
  assert.match(readme, /--tmpfs \/work:rw,exec,size=536870912/)
})

test("release instructions use the commit-export builder and keep provenance separate", () => {
  const readme = readFileSync(join(__dirname, "..", "README.md"), "utf8")
  assert.doesNotMatch(readme, /docker buildx build/)
  assert.match(readme, /artifact_dir=.*systema-chain-artifacts-\$revision/)
  assert.match(readme, /tools\/build-release-image\.sh "\$artifact_dir\/systema-chain-a\.oci\.tar"/)
  assert.match(readme, /exports that commit's Git objects to a normalized tar archive outside the/)
  assert.match(readme, /Worktree mtimes and ignored files therefore cannot affect the/)
  assert.match(readme, /--pull=false.*--no-cache.*--provenance=false/)
  assert.match(readme, /--platform linux\/amd64/)
  assert.match(readme, /--export-context OUTPUT\.tar/)
  assert.match(readme, /rewrite-timestamp=true/)
  assert.match(readme, /Produce provenance and an SBOM as\n  separate, immutable evidence/)
})

test("staging database history is not confused with constitutional Lineage", () => {
  const readme = readFileSync(join(__dirname, "..", "README.md"), "utf8")
  assert.match(readme, /fixtures and isolated staging database\nhistory/)
  assert.doesNotMatch(readme, /isolated staging lineage/i)
})

test("the archive build context is a closed runtime roster", () => {
  const dockerignore = readFileSync(join(__dirname, "..", ".dockerignore"), "utf8")
  assert.deepEqual(dockerignore.trim().split("\n"), [
    "**",
    "!Dockerfile",
    "!LICENSE",
    "!.npmrc",
    "!package.json",
    "!package-lock.json",
    "!server.js",
  ])
})

test("release builder seals a clean Git commit behind the OCI contract", () => {
  assert.notEqual(statSync(releaseBuilderPath).mode & 0o111, 0)
  assert.match(releaseBuilder, /^#!\/bin\/bash$/m)
  assert.match(releaseBuilder, /status --porcelain=v1 --untracked-files=all/)
  assert.match(releaseBuilder, /git -C "\$repo_root" -c tar\.umask=0022 archive/)
  assert.match(releaseBuilder, /git get-tar-commit-id/)
  assert.match(releaseBuilder, /mktemp -d \/tmp\/systema-chain-release\.XXXXXX/)
  assert.match(releaseBuilder, /the output must be outside the source worktree/)
  assert.match(releaseBuilder, /docker buildx build/)
  assert.match(releaseBuilder, /^\s+--provenance=false \\$/m)
  assert.match(releaseBuilder, /^\s+--pull=false \\$/m)
  assert.match(releaseBuilder, /^\s+--no-cache \\$/m)
  assert.match(releaseBuilder, /^\s+--platform linux\/amd64 \\$/m)
  assert.match(releaseBuilder, /--build-arg "SOURCE_DATE_EPOCH=\$source_date_epoch"/)
  assert.match(releaseBuilder, /--build-arg "SYSTEMA_VCS_REF=\$revision"/)
  assert.match(
    releaseBuilder,
    /type=oci,name=systema-chain:release-candidate,dest=\$built_archive,rewrite-timestamp=true/,
  )
  assert.match(releaseBuilder, /install -m 0600 -- "\$built_archive" "\$output"/)
  assert.match(releaseBuilder, /- < "\$context_tar"/)
})

test("normalized release context ignores fresh and aged worktree metadata", () => {
  const fixtureRoot = mkdtempSync(join(tmpdir(), "systema-chain-release-test-"))
  const fixedGitEnvironment = {
    ...process.env,
    GIT_AUTHOR_DATE: "2026-01-02T03:04:05Z",
    GIT_COMMITTER_DATE: "2026-01-02T03:04:05Z",
  }

  function git(cwd, args, options = {}) {
    return execFileSync("git", args, { cwd, encoding: "utf8", ...options }).trim()
  }

  function createFixture(name, tarUmask) {
    const repo = join(fixtureRoot, name)
    const tools = join(repo, "tools")
    mkdirSync(tools, { recursive: true })
    copyFileSync(releaseBuilderPath, join(tools, "build-release-image.sh"))
    chmodSync(join(tools, "build-release-image.sh"), 0o755)
    writeFileSync(join(repo, ".gitignore"), "ignored.local\n", { mode: 0o644 })
    writeFileSync(join(repo, "payload.txt"), "same Git-object bytes\n", { mode: 0o644 })
    git(repo, ["init", "--quiet"])
    git(repo, ["add", "--all"])
    git(repo, [
      "-c", "user.name=Systema release test",
      "-c", "user.email=release-test@invalid.example",
      "-c", "commit.gpgsign=false",
      "-c", "core.hooksPath=/dev/null",
      "commit", "--quiet", "--message=fixture",
    ], { env: fixedGitEnvironment })
    git(repo, ["config", "tar.umask", tarUmask])
    return repo
  }

  try {
    const freshRepo = createFixture("fresh", "0000")
    const agedRepo = createFixture("aged", "0077")
    const freshRevision = git(freshRepo, ["rev-parse", "HEAD"])
    const agedRevision = git(agedRepo, ["rev-parse", "HEAD"])
    assert.equal(freshRevision, agedRevision)

    const oldTime = new Date("2001-02-03T04:05:06Z")
    utimesSync(join(agedRepo, "payload.txt"), oldTime, oldTime)
    writeFileSync(join(agedRepo, "ignored.local"), "not part of the commit\n")
    assert.equal(git(agedRepo, ["status", "--porcelain=v1", "--untracked-files=all"]), "")

    const freshContext = join(fixtureRoot, "fresh-context.tar")
    const agedContext = join(fixtureRoot, "aged-context.tar")
    const freshRun = spawnSync(
      join(freshRepo, "tools", "build-release-image.sh"),
      ["--export-context", freshContext],
      { encoding: "utf8" },
    )
    const agedRun = spawnSync(
      join(agedRepo, "tools", "build-release-image.sh"),
      ["--export-context", agedContext],
      { encoding: "utf8" },
    )
    assert.equal(freshRun.status, 0, freshRun.stderr)
    assert.equal(agedRun.status, 0, agedRun.stderr)

    const freshBytes = readFileSync(freshContext)
    const agedBytes = readFileSync(agedContext)
    assert.deepEqual(freshBytes, agedBytes)
    assert.equal(statSync(freshContext).mode & 0o777, 0o600)
    assert.equal(statSync(agedContext).mode & 0o777, 0o600)
    assert.equal(
      execFileSync("git", ["get-tar-commit-id"], { input: freshBytes, encoding: "utf8" }).trim(),
      freshRevision,
    )
    assert.match(freshRun.stdout, new RegExp("revision=" + freshRevision))
    assert.match(agedRun.stdout, new RegExp("revision=" + agedRevision))

    const insideOutput = join(agedRepo, "context.tar")
    const inside = spawnSync(
      join(agedRepo, "tools", "build-release-image.sh"),
      ["--export-context", insideOutput],
      { encoding: "utf8" },
    )
    assert.notEqual(inside.status, 0)
    assert.match(inside.stderr, /output must be outside the source worktree/)
    assert.equal(existsSync(insideOutput), false)

    writeFileSync(join(agedRepo, "untracked.txt"), "dirty\n")
    const refusedOutput = join(fixtureRoot, "refused-context.tar")
    const refused = spawnSync(
      join(agedRepo, "tools", "build-release-image.sh"),
      ["--export-context", refusedOutput],
      { encoding: "utf8" },
    )
    assert.notEqual(refused.status, 0)
    assert.match(refused.stderr, /source worktree is not clean/)
    assert.equal(existsSync(refusedOutput), false)
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true })
  }
})

test("the archive has an exact MIT grant while npm publication stays private", () => {
  const packageJson = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8"))
  const packageLock = JSON.parse(readFileSync(join(__dirname, "..", "package-lock.json"), "utf8"))
  const license = readFileSync(join(__dirname, "..", "LICENSE"), "utf8")
  assert.equal(packageJson.private, true)
  assert.equal(packageJson.license, "MIT")
  assert.equal(packageLock.packages[""].license, packageJson.license)
  assert.equal(license, `MIT License

Copyright (c) 2026 saidthefox

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`)
})

test("image license metadata is limited to the first-party component", () => {
  const dockerfile = readFileSync(join(__dirname, "..", "Dockerfile"), "utf8")
  const readme = readFileSync(join(__dirname, "..", "README.md"), "utf8")
  assert.match(dockerfile, /org\.systema\.first-party-license\.expression="MIT"/)
  assert.match(dockerfile, /org\.systema\.first-party-license\.scope="\/app\/LICENSE"/)
  assert.doesNotMatch(dockerfile, /org\.opencontainers\.image\.licenses/)
  assert.match(readme, /standard whole-image\n  `org\.opencontainers\.image\.licenses` annotation/)
  assert.match(readme, /Node\/Debian base and\n  locked third-party dependencies, whose terms remain their own/)
})

test("ratified law has a separate exact CC BY-SA grant", () => {
  const readme = readFileSync(join(__dirname, "..", "README.md"), "utf8")
  const license = readFileSync(join(__dirname, "..", "ratified", "LICENSE"), "utf8")
  assert.match(readme, /texts under \[`ratified\/`\]\(ratified\/\) are expressly excluded from the\nMIT grant/)
  assert.match(readme, /Keep `ratified\/LICENSE` in\nevery source distribution containing those texts/)
  assert.match(license, /^SYSTEMA CHAIN RATIFIED LAW LICENSE NOTICE$/m)
  assert.match(license, /excluded from the repository-level MIT software and documentation grant/)
  assert.match(license, /^Creative Commons Attribution-ShareAlike 4\.0 International Public$/m)
  assert.equal(
    createHash("sha256").update(license).digest("hex"),
    "3d52008a704015193f4e0ce1d561bf4d32fbe9a0d0e989bd286f22343a652190",
  )
})

test("the production dependency tree has a reviewed qs security floor", () => {
  const packageJson = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8"))
  assert.equal(packageJson.overrides?.qs, "^6.16.0")
})
