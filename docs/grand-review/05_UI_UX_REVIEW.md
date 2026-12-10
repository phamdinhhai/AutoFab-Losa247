# Frontend/UI review
Baseline: 56bac3870037a3e07788c02594c631090f5bd366. Static only. No browser/screenshots; contrast, responsive behavior, keyboard/screen-reader interaction and Vietnamese wording quality remain unverified.

components/layout/top.menu.tsx supplies workspace/research/operations/performance/system navigation, consumed by new-layout/workspace-sidebar.tsx with collapsed tooltips, role badge and mobile hide breakpoint. RBAC influences navigation; entries can appear while permissions resolve. Backend guards remain authoritative.

Route inventory includes dashboard, posts/calendar/composer, studio, competitors, approvals, automation, brands, files/media, campaigns, replies/comments, analytics, agents, integrations-hub, settings/billing. Also auth/reset/activation, setup/no-workspace, OAuth/provider connect, extension modal, public post/design/campaign/analytics shares and nested brand editors. Retain these native product surfaces even when not primary sidebar entries.

Inherited settings contain team, developer credentials, webhooks, signatures/sets/packs, AI provider/model/prompt library, storage providers/usage/audit, comms, VPN, shortlinks, channels and org data. Media contains Designer, AI Designer, provider studios, six stock browsers and job queue.

| Surface | Evidence | Actual connection |
|---|---|---|
| Dashboard | dashboard/widgets/workspace.pulse.tsx/hooks/services | API-backed; current compilation/browser readiness unresolved |
| Intelligence | competitors/competitors.component.tsx,use-competitors.ts -> controller/service | Real source/import/analysis APIs |
| Brand workspace | /brands/:id/{kit,voice,knowledge}; settings/brand/* | Existing editors reused; legacy settings routes coexist |
| Studio | studio/ai-content-studio.component.tsx | Generation/post APIs and media picker; local canvas/save discontinuities |
| Approvals | approvals/approvals.component.tsx | Real queue/actions; build/test failures block acceptance |
| Automation | automation/automation-center.component.tsx | Real create/toggle/run/sync; history is acquisition/draft logs plus calendar link, not unified publisher history |
| Integration Center | integrations-hub/integration-center.component.tsx | Native channel connect/scoped clipper key; AI/storage cards link /settings, acquisition /competitors?tab=sources |
| Composer/Agents/Designer | /posts,/agents,/media/designer,/media/ai-designer | Substantial distinct native surfaces, not superseded by Studio |
| Engagement/analytics/campaigns | corresponding routes/services | Native; freshness/live support UNKNOWN |
| Extension | extension package, (extension)/modal, public clip API | Separate install/auth lifecycle, unexecuted |

## Findings
- UX-F01: generation saves a draft; Save Draft creates another rather than updating lastSavedPostId. Canvas edits can diverge from Approval Center.
- UX-F02: save ignores submit-approval HTTP status and still reports submitted success.
- UX-F03: Studio loads top25 score-sorted research. URL itemId resolves only within those records; deep links outside that subset need direct item fetch.
- UX-F04: automation numeric inputs use placeholders rather than persistent labels. English strings include Min AI Score, Daily Draft Cap, ACTIVE/PAUSED, Update failed and Target:. Vietnamese generation default does not prove complete localization.
- UX-F05: UI selects one target though backend rules support multiple integrations; existing-rule full edit/delete and interval editing not exposed in reviewed component.
- UX-F06: Studio video/carousel/story selections are generation instructions; no proof of rendered format or native provider validation/preview parity.
- UX-F07: resource fetches fall back to empty arrays; loading failures may resemble empty workspaces. Browser verification needed.

Button/PageHeader/OverflowTabs/EmptyState/StatusPill/theme tokens are reused; raw form styles duplicate primitive conventions. Source aria labels/responsive grids are positive, not accessibility acceptance. Command Palette, notifications, workspace switching/context preservation and security-sensitive actions need interaction evidence.

Recover CI then validate login/setup -> role/workspace switch -> authorize/import -> research deep link outside top25 -> generate/edit/save same draft -> approve/reject/material edit -> calendar/job/result. Include mobile, keyboard, Vietnamese plus another supported locale, API errors and AI-off. No redesign proposed; no tests executed by this reviewer.

## Source-confirmed interaction and feedback findings

Full tracked App Router page list, extension files and shared React package domains are in [frontend surface manifest](evidence/frontend-surface-manifest.md). Route existence is inventory evidence, not runtime usability.

| Finding | Source and actual behavior | Impact / disposition |
|---|---|---|
| UX-F08 false healthy dashboard | `apps/frontend/src/components/dashboard/widgets/workspace.pulse.tsx::WorkspacePulse` fetchers replace non-OK responses with `{items:[]}`, totals0 or `[]`; sourceIssues/recentErrors then0 and hint can report all configured sources healthy | G3/FIX: unavailable API must be distinct from healthy/no sources. High-score count is only ten fetched items, not total scored research |
| UX-F09 swallowed submission status | `studio/ai-content-studio.component.tsx::handleSaveNativeDraft` awaits submit fetch `.catch(() => {})`, never checks HTTP ok, then says submitted | G2/FIX: persisted draft is not confirmed pending review; preserve ID and retry submission safely |
| UX-F10 presets regenerate reference | Same component quickAiPresets calls handleGenerateFromResearch; request includes research/brand/instructions but not edited canvasContent | G3/IMPROVE: Short & Punchy is a new generation from research, not a rewrite of current edits; user intent may be lost |
| UX-F11 unsupported media preview | Same component maps all attachedMedia to `<img src={m.path}>` in preview; picker allows image and video | G3/FIX: video renders through image element, no video playback preview; runtime appearance not claimed |
| UX-F12 unsaved canvas/context | Canvas/local media React state has no autosave or route-leave warning in reviewed component; lastSavedPostId is display-only | G2/IMPROVE: native draft identity and user edits diverge; no need for a new editor engine |
| UX-F13 dialog focus gap | `ui/command-palette.tsx::CommandPalette` sets initial input focus, handles arrows/Enter/Escape and aria-modal, but has no focus trap/return and separate lifecycle from standard useModals | G3/IMPROVE: keyboard may leave dialog, prior focus not restored; actual screen-reader/keyboard test UNKNOWN |
| UX-F14 silent key mint errors | `integrations-hub/integration-center.component.tsx::handleMintClipperKey` has finally but no catch/user error feedback; a non-OK result only leaves key unchanged | G3/IMPROVE: explicit failure/retry status; gate action with actual permission, keeping backend enforcement authoritative |
| UX-F15 coarse management links | Configure AI Providers and Advanced Integrations link `/settings`; Media & Storage links `/media` | G3/IMPROVE: direct existing `/settings/ai/llm-providers`, storage/developer screens preserve task intent; hub is not a new configuration engine |
| UX-F16 approval error looks empty/default | ApprovalsComponent SWR fetcher calls r.json without response.ok and does not render SWR error; policy defaults requirePostApproval false while unavailable | G3/FIX: show policy unavailable/loading/error before presenting OPTIONAL as authoritative |
| UX-F17 non-AI preview onboarding gate | `setup/setup-wizard.tsx`: canFinish is aiProviderActive, skip denied for AI step. `OrganizationService.completeSetup` rejects no active provider | G1/G0 release-stage dependent: key-free basic startup does not deliver a fresh usable owner workspace through onboarding; resolve Release00 policy or scope explicitly |
| UX-F18 localization/security affordances | Literal CONNECTED/NOT CONFIGURED/ACTIVE/PAUSED and English errors remain; extension popup labels Postmill; hub mint key visible in local state; role checks not consistently action-specific | G3/IMPROVE: translate supported catalogs, review copy/secret lifecycle and permissions. Console encoding artifacts are not evidence of corrupt source strings |

Visual hierarchy uses shared PageHeader/cards/StatusPill and responsive grid classes; raw controls and palette modal diverge from bespoke primitive conventions. These are source facts, not proof of acceptable contrast, touch targets, zoom, focus order, screen-reader naming or mobile layout. No fabricated screenshots or visual before/after claims.

Studio, Designer, AI Designer, Agents, Composer, Files, Campaigns and Automation serve distinct purposes: research text, creative document editing, orchestrated creative generation, tool conversations, provider-aware publishing, asset storage, campaign planning and recurring execution. Current handoff gaps concern context/draft identity/campaign selection and honest feedback. Evidence does not justify another architecture or full UI replacement.
