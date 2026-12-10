# Requirements traceability

Baseline: `56bac3870037a3e07788c02594c631090f5bd366`. Source labels: O = current owner Grand Review directive (section shown); A = repository AGENTS/architecture invariants; I = implementation-derived capability, not owner approval. Priorities reflect explicit mandatory gates or reviewer proposals. L2 means source-inspected only. None of the following rows claims L4/L5/L6. Capability IDs are resolved in the consolidated machine inventory; UI IDs below are authored by this workstream.

| Requirement | Description / source | Priority | Capabilities | Implementation reference | Current verification / gap | Recommendation |
|---|---|---|---|---|---|---|
| REQ-01 | Retain Postmill as foundation; O§3 | Settled | UI-001–UI-025 | upstream ancestry; apps/frontend; libraries/providers | Source reuse visible; release not accepted | KEEP |
| REQ-02 | Internal Facebook-first business workflow; O§3 | Core | UI-004,006,008,010,016 | competitors/studio/approvals components; Facebook provider | Linked source paths; no candidate E2E | Prove small daily-use path |
| REQ-03 | Preserve working functionality/data; O§3–4 | Mandatory | All | migrations; native routes retained | No runtime mutations by review | Preserve pre-fix baseline |
| REQ-04 | Organization/workspace/user isolation; A security | Mandatory gate | UI-002,003 | layout contexts; auth guards; org-scoped repositories | UI affordances inspected; backend audit separate | Cross-org regressions required |
| REQ-05 | Configurable brand voice/assets/knowledge; O§7,9 scope; I native | Core proposal | UI-005 | brands routes; brand-voice.tsx; knowledge-base.tsx | L2 UI/API wiring; retrieval runtime unknown | Reuse native Brand Workspace |
| REQ-06 | Authorized competitor collection; O§12–13 | Mandatory gate | UI-006,007 | competitors.controller.ts; source authorization UI | Auth status separate from authorization; live unknown | Verify authorization matrix |
| REQ-07 | Browser clipping and structured import; O§9,12 | Core | UI-007 | extension popup.ts/extract-page.ts; /competitors/import/bulk | L2 implementation; extension runtime unknown | ENABLE after scoped-key acceptance |
| REQ-08 | Normalize/deduplicate research; O§9 | Core | UI-006 | CompetitorsService.ingestNormalizedItems; deduplication.util.ts | Source flow present; current unit outcome elsewhere | Test repeated imports |
| REQ-09 | AI scoring/original research-informed draft; O§9,11 | Core | UI-006,008 | analyzeItem; generateDraftFromItem; /studio | Source connections present; build blocker applies | FIX contracts before runtime |
| REQ-10 | BYOK AI without environment fallback; A security | Mandatory gate | UI-008,009 | useAiActive; AIModelProvider orgId/brandId | UI detection is not proof of gateway enforcement | Preserve centralized resolution |
| REQ-11 | Native creative/media generation and editing; O§7,11 scope | Existing value | UI-009,011 | /media/*; /files; useMediaPicker | Routes and rich native editors exist; provider/live unknown | Reuse, avoid replacement |
| REQ-12 | Reliable Studio draft save/edit/submit; O§9 | Core | UI-008,010 | handleSaveNativeDraft | PARTIAL: submit HTTP not checked; save repeats create | FIX, preserve user edits |
| REQ-13 | Mandatory approval and material-edit invalidation; O§13; A | Mandatory gate | UI-010,012 | PostsService approval methods; post activity | UI is connected; known CI failures require leader reconciliation | API/worker/multi-channel tests |
| REQ-14 | Scheduling, Facebook publishing and retries; O§9 | Alpha gate proposal | UI-012,016 | /posts; PostsController; post.activity.ts | Native implementation; candidate E2E not evidenced | Runtime acceptance with authorized Page |
| REQ-15 | Campaign and planning continuity; O§9 scope; I native | Existing value | UI-013 | /campaigns; planning-workspace.tsx | Separate native workspace; Studio form omits campaign | INTEGRATE only confirmed workflow gap |
| REQ-16 | Community distribution; O§9 scope | Core proposal | UI-014 | GroupDistributionService; competitors groups tab | Manual sharing/status queue, no automatic Group publisher | Expose honest manual workflow |
| REQ-17 | Replies/comments and performance visibility; O§9 scope | Existing value | UI-015,017 | /replies; /analytics; /campaigns/:id/report | Native surfaces exist; platform-dependent runtime unknown | ENABLE supported provider subsets |
| REQ-18 | Recurring acquisition/content and execution logs; O§9,11 | Beta gate proposal | UI-018 | AutomationCenter; competitor-automation.ts | Real endpoints; UI lacks full schedule/source filter controls | Test caps, retries and restart |
| REQ-19 | Connection/revocation/key lifecycle; O§9,13 | Mandatory gate | UI-007,019 | IntegrationCenter; source revoke; /settings/approved-apps | Source revocation control exists; hub links broad settings | Improve navigation and error feedback |
| REQ-20 | Workflow-oriented identity and usable localization; O§3,10 | Core | UI-001,004,020 | Wordmark; grouped nav; translation catalogs | L2; actual rendering and all locales unverified | Keep shell; fix evidence-backed UX gaps |
| REQ-21 | Build/lint/test/browser quality gates; O§14 | Release gate | All | .github/workflows; tests | See 09 for exact failing CI, not assumed pass | Record pre-fix failures |
| REQ-22 | No unauthorized Docker/services/destructive cleanup; O§16 | Mandatory review constraint | UI-025 | Review actions | No runtime started by this workstream | Continue source/CI review |
| REQ-23 | Reuse APIs, SDK, CLI, MCP, providers; O§3,7 | Existing value | UI-021–024 | apps/sdk; apps/commands; public-api; mcp | Inventory membership; detailed backend audit separate | Avoid duplicate engines |
| REQ-24 | Evidence-grounded capability/decision handoff; O§17–24 | Mandatory review deliverable | All | docs/grand-review | Written records with explicit unknowns | Resolve all IDs in consolidation |

These grouped requirements are not a claim of a pre-existing owner-approved backlog. Product-specific implementation requirements beyond the current directive require confirmation in the next brainstorming phase. Release-stage prioritization proposed here remains an agent recommendation.

REQ-25 — Non-AI Local Preview usability (owner sections15–16 startup constraint): process startup is distinct from usable onboarding. SetupWizard and OrganizationService.completeSetup require an active AI provider; exact source trace WF-01 in04. Priority release-stage dependent G0/G1; capability UI-002; status PARTIAL/BLOCKED for fresh key-free owner preview, no runtime proof. Proposed remediation or preview scope must preserve AI-off invariants. This is an implementation-versus-preview-scope gap, not evidence that AI keys are required merely to start the process.
