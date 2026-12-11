# Release evidence

## B0 GitHub Actions

Build 48713426959, ESLint 48713427076, Boot Guard 48713426981, Test 48713427037 and Production Candidate Image 48713426989 passed at B0. Designer Browser 48713427059 failed. Error-context artifacts 16487666953 and 16487461212 show that six export/sell and five Brand Studio tests expected English controls rendered in Vietnamese. The export tests stopped before renderer assertions. Shared Brand Studio and legacy export acceptance remain pending. Editing timed out at 45 minutes, and Designer video 48713426948 was cancelled overall. No suite has been removed.

- [Designer Browser B0](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48713427059)
- [Candidate image B0](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48713426989)

## Bizfly

Public probes verified TLS, liveness, database and Redis health and disabled public registration. Worker receipts, operator gate, image manifest and backup were not verified. No deployment occurred.

- [Readiness](https://autofa.losa247.vn/api/health/ready)
- [Registration policy](https://autofa.losa247.vn/api/auth/can-register)

## Candidate local checks

Studio and Library Vitest suites passed 10 tests, including pending-save overlap. Frontend TypeScript passed with no emit. Targeted ESLint reported zero errors and two pre-existing media warnings. Checks used the existing checkout's dependency installation because a fresh dependency install ran out of local disk. These results are focused frontend evidence. Browser, PostgreSQL integration, full build and exact-image checks are separate gates.

## Verdict

NO-GO. Exact candidate CI, the channel-free authenticated journey and operational gates are pending.
