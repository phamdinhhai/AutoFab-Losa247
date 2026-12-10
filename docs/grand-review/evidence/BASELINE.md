# Immutable Grand Review baseline

- Repository: https://github.com/phamdinhhai/AutoFab-Losa247.git
- Review target: **`56bac3870037a3e07788c02594c631090f5bd366`**.
- Tree: `249ed92714ffbaa3dc82caec0ba955a1943da14d`.
- Upstream foundation/merge-base: **`21505377e1fdb4560b26856d86c9ab19465953c4`**, https://github.com/postmill-ai/postmill-app.
- Observed 2026-12-10; `git ls-remote` repeated near consolidation, both times unchanged. Origin `main` and `internal/pilot` both target review SHA. Upstream `main` targets pinned upstream SHA. No newer remote head was found.
- Local checked-out branch `internal/pilot` tracks `origin/main`; local `main` remains upstream SHA and tracks `upstream/main`. Remote names are not interchangeable with local branches.
- Starting root worktree clean. Existing secondary worktree `.claude/worktrees/agent-a72b33df94e5eec6f` is on its own worktree branch at upstream SHA; left untouched. No checkout, reset, merge, fetch, tag mutation, push or code fix performed.
- Exact commit IDs are the immutable baseline pin. No new release/review tag was created; branch names are mutable and are not evidence identity. The documentation working-tree additions do not change the source baseline.

## Custom lineage

| Commit | Actual scope |
|---|---|
| `bf596a28ef158d82a9a50fe4a628a52c318f8357` | Meta v25 compatibility, mandatory approval, intelligence/adapters/automation/clipper/manual distribution |
| `b9fe7f2dc03a278e211d401a8b966761268bfac9` | Facebook direct Python sidecar/CLI and verification integration |
| `adc854a5482e61cca82327351e1fafa2b37ed2c2` | Collector hardening, org/auth cache split and source authorization |
| `56bac3870037a3e07788c02594c631090f5bd366` | Frontend shell/tokens/Studio/approval/automation/integration centers |

`git diff --stat upstreamSHA..reviewSHA`: **99 files, 14,270 insertions, 535 deletions**. Reported history independently agrees with actual ancestry. Source additions are implementation evidence, not owner acceptance.

## Tags

Origin advertises only `baseline-upstream` → upstream SHA. Local tags also include inherited product v1.0.0–v1.6.0 and SDK sdk-v2.0.0/sdk-v2.0.1; these are not Losa247 candidate-release acceptance. Full tag object identities are in `git-ref-snapshot.txt`. No product or SDK version was bumped during a documentation review.

## Verification boundary

GitHub candidate push CI: 11 runs, one success and ten failures. Two scheduled maintenance runs at same SHA skipped. Exact runs, jobs, steps and excerpts are stored alongside this file; see [09](../09_CI_TEST_RELEASE_READINESS.md).

No affirmative prior authorization to resume paused runtime was found in the available tracked directives/history. Conservative owner constraint applied: no Docker command, image pull, service start, migration apply, database reset, volume operation, external collection or publication. Current deployed version, existing user data, migration ledger and live credentials were not inspected. No current browser screenshots exist in this pack. Earlier reported host PoCs lack available reproducible acceptance artifacts and are not promoted to candidate L4/L5/L6.

Local Node22/pnpm9 mismatch and missing Vitest executable blocked the focused local unit attempt before execution. No dependencies installed. A 74,653-byte pinned public collector wheel was inspected in memory, without import/execution; exact license/hash/source observations are separately recorded. Network work was read-only repository/CI/package evidence, not external business operations.

## Reproduction

Read-only commands: `git rev-parse HEAD`, `git status --porcelain=v1`, `git worktree list --porcelain`, `git branch -avv`, `git remote -v`, `git ls-remote --heads --tags origin`, `git ls-remote upstream refs/heads/main`, `git merge-base HEAD <upstreamSHA>`, `git log <upstreamSHA>..HEAD`, `git show-ref --tags`. Do not checkout/reset an owner's working tree to reproduce; use `git show <SHA>:<path>` or a separately authorized read-only snapshot.

Review index generators read source and write documentation only. Run `evidence/build-source-index.py`, `evidence/extract-provider-inventory.py`, `evidence/build-gap-register.py`, and finally `evidence/assemble-inventory.py` only against the intended unchanged source baseline. The older `inventory-generator.cjs` is a **superseded discovery census** with incompatible CAP-* IDs; do not run it against the authoritative inventory. It is retained rather than overwriting/removing a concurrently introduced review artifact. Authoritative IDs are those in `capability-inventory.json`.
