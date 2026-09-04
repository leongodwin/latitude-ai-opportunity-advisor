# Latitude: consultant workflow and implementation plan

**Assessment date:** 4 September 2026

**Code baseline:** `74ee480f91362d314033938a30ec54db79c73c3d`, branch `leongodwin-consultant-acceleration-79a`. This includes the governance selector/rationale change in open PR #2; it is not a claim that this change is on `main`.

**Status:** Assessment and implementation plan only. No application code, production records or deployment configuration changed.

## 1. Executive recommendation

**Keep the methodology and the visual identity. Change the execution model from navigating forms to reviewing an evidence-backed assessment draft.**

Latitude already has much of the necessary foundation: editable discovery libraries, process starter packs, bulk evidence capture, opportunity packs, accelerator runs and proposals, field provenance, readiness gates, roadmap/pilot/governance proposals, and asynchronous report records. The next investment should connect and harden these capabilities, not add another collection of generation buttons.

The consultant should spend time on three things: establishing scope, resolving material uncertainty with people, and exercising judgement. The application should do the mechanical work of carrying evidence into relevant fields, calculating consistent values, identifying missing decisions, and preparing the next review.

The principal constraint is **trust**, not text generation. Some current paths create a polished appearance of completeness without enough evidence behind it. Faster propagation of those defaults would make output worse. Correct the truth and review boundaries before making the application more autonomous.

Recommended direction:

1. Make organisation/assessment scope, save status and completion indicators reliable.
2. Use one evidence/proposal review workflow, with complete before/after values and explicit apply.
3. Generate the engagement from a short brief and workshop evidence, then ask only questions that materially change a decision.
4. Give consultants a task-focused working view and leaders a separate decision brief.
5. Preserve the full executive-report depth while replacing unsupported factual defaults with recorded inputs, transparent calculations or clearly incomplete planning templates.
6. Make report execution recoverable and measure actual consultant effort, not merely generated-record counts.

### Basis and limitations

This plan is based on the current source, schema, existing tests and product documentation. The Decision Room was also rendered with **synthetic, blocked-write API fixtures** at 1440 x 1000 and 390 x 844. No client data, live database writes or paid AI requests were used.

Those browser observations establish layout and rendering behaviour, not production API latency, screen-reader compliance, real consultant time savings or model accuracy. Performance and effort figures below are proposed acceptance targets to validate, not measured benefits.

## 2. The end-to-end workflow

The intended chain is:

**Organisation goals -> functions and roles -> processes and activities -> sourced evidence -> opportunities -> value and technical options -> prioritisation -> leadership decisions -> roadmap and pilots -> executive reporting -> delivery evidence.**

In practice this is iterative. Evidence can invalidate an attractive opportunity; a technical constraint can change its value; a pilot result should change the next decision. The implementation should support those loops without requiring the consultant to re-enter the same information.

| Stage | What the consultant does today | Existing assistance to preserve | Required handoff |
| --- | --- | --- | --- |
| Workspace and context | Select a client workspace, maintain its profile, priorities, constraints, maturity and people. | Shared tenancy, membership roles, versioned knowledge/profile and audit records. | One unambiguous active workspace and assessment, with inherited context visible. |
| Assessment launch | Create a named assessment and select Rapid, Standard or Deep. | Depth metadata and a launch-blueprint accelerator. | A reviewed scope, recommended process coverage, evidence plan and participants. |
| Discovery | Select functions/roles, adapt suggested use cases, add custom cases and shortlist. | Starter library, custom-role AI suggestions and persisted discovery selections. | Relevant shortlist with source context, not assumed organisational facts. |
| Process and evidence | Review process/activity routes and collect responses, sources and confidence. | Starter process packs, process-depth control, shared-source bulk capture and evidence linking. | A reusable evidence record linked to the exact activities, cases and assumptions it supports. |
| Opportunity formation | Promote shortlisted cases; review solution, ownership, outcome and value hypotheses. | Individual/batch opportunity packs and evidence-aware field proposals. | A reviewable case with explained changes, missing inputs and explicit ownership. |
| Value and prioritisation | Complete driver assumptions, ranges, costs, scores and rationale. | Structured value/scoring fields and deterministic helpers. | Consistent, currency-safe business cases with sensitivity, confidence and no double-counting. |
| Decision preparation | Resolve blockers, preparation tasks and leadership asks. | Readiness calculations, completion cockpit, consolidated decision-state API and remediation endpoints. | A prioritised, actionable work queue rather than several summary panels. |
| Governance | Choose approve, validate next, defer or reject and record a rationale. | Server-side gates, decision records, and the recent selected-opportunity/rationale UI. | A scoped, attributed decision whose evidence and meaning are visible. |
| Roadmap and pilot | Sequence initiatives, agree owners/dates/dependencies, prepare controls and pilot plans. | Existing roadmap composer, proposal bundle and persisted pilot/governance registers. | A feasible delivery plan, not just populated roadmap fields. |
| Report and publication | Generate a report, inspect model/fallback status, review, finalise and print. | Persisted report jobs/snapshots, detailed executive sections and review-only task/ask proposals. | A frozen, source-traceable publication. Finalisation must not imply business approval. |
| Delivery learning | Track whether the pilot achieved the expected result and update the investment decision. | Roadmap status and pilot/governance records provide a starting point. | Planned-versus-observed measures and a reviewed continue/change/stop decision. |

### Existing assistance that needs integration, not reinvention

| Existing feature | Current limitation found in code | Relevant package |
| --- | --- | --- |
| Workshop Scribe, pasted-note intake and evidence-link proposals | These are separate entry paths. Process note intake stages activity-specific text, then submits a shared truncated response, losing detail. `ProductionStages.tsx:1190-1230,1530-1561`. | WP2/WP5 |
| Assessment process seeding and process-depth presets | Creation seeds Finance/Accounts payable; process granularity starts at Standard rather than following assessment depth. `server/routes/assessments.ts:785-947`; `ProductionStages.tsx:1101`. | WP4 |
| Custom-role AI suggestions | Role and use cases are persisted through sequential per-item saves. `GuidedDiscovery.tsx:339-408`. | WP2/WP4/WP9 |
| Fast process validation and evidence inference | Default-response/assumption fast paths can become confirmed; inference can fall back to an unrelated opportunity. `ProductionStages.tsx:1653-1675`; `server/routes/assessments.ts:473-531`. | WP0/WP5 |
| Auto-enrichment and opportunity editing | Generated templates can change workflow state; generic editing accepts approved status separately from the gated governance route. `ProductionStages.tsx:865-916,1935-1974,2625-2650`; `server/routes/assessments.ts:84-92,1679-1733`. | WP0/WP2/WP6 |
| Structured value and scoring fields | Value validation/rationale are not fully surfaced for human review; the Value-stage editor receives no members, preventing owner selection there. `ProductionStages.tsx:2657-2702,2738,2812`. | WP3/WP6 |
| Roadmap composer | Roadmap UI also loops individual creates; readiness statuses can be saved without the prerequisites later required by the readiness calculation. `ProductionStages.tsx:2828-2862,2925-2934`; roadmap handlers in `server/routes/assessments.ts`. | WP2/WP7 |
| Persisted progress | Raw validation counts can reward duplicates; assessment lists recompute progress per assessment despite existing progress triggers. `server/routes/assessments.ts:641-698,743-769`; `server/lib/assessment-progress.ts:32-64`. | WP3/WP9 |

**Important distinction:** The reviewed generated paths do not currently set `valueValidated=true`. That safeguard should be retained. However, single-case solution synthesis preselects `status: 'validated'` in the editable draft (`ProductionStages.tsx:2648-2650`), and bulk enrichment supplies generic scores/confidence/priority defaults. These are different mechanisms and need separate regression coverage.

### Accelerator foundation gaps to close

Persisted runs already group proposals for listing. What is missing is an explicit **dependent apply group**, not run persistence itself.

| Finding | Source evidence | Required change |
| --- | --- | --- |
| Proposal review/apply states can contradict each other. | Review can change already-applied proposals; applying a non-accepted proposal can mark it failed. Apply requests do not require a proposal version as review does. `server/routes/accelerators.ts:137-145,355-372,805-812,883-897`. | Formal transition rules, expected versions on apply and side-effect-free invalid commands. |
| Related roadmap, pilot and control proposals are independent. | No companion-group identity is emitted; pilot apply omits the roadmap link; governance apply finds the latest pilot by opportunity. `server/services/roadmap-bundle.ts:45-120`; `server/routes/accelerators.ts:609-698`. | Explicit group/child relationships and server-owned apply ordering. |
| Existing-record handling can imply a change was applied when it was not. | Some apply helpers return an existing ID without updating its fields; cancelled/retired records can also suppress a new preview. `server/routes/accelerators.ts:541-565,599-621,661-682,854-872,1450-1467`. | Distinguish already-matching, update-required, conflict and retired/replaced records. |
| Numeric provenance and invalidation are incomplete. | Numeric claims supply proposed values without a numeric-claim reference in field provenance; apply does not register all dependency links. `server/services/portfolio-compiler.ts:190-224`; migrations `007` and `014`. | Typed source references and dependency registration for every derived field. |
| Launch recommendations are not yet organisation-specific. | Inputs are depth, selected template IDs and existing process names. `server/routes/accelerators.ts:1168-1223`. | Include reviewed goals/profile/constraints rather than simply adding more templates. |
| Extraction and overview reads have scaling limits. | Deterministic evidence parsing caps at 24 passages; decision-state returns full collections; proposal reads are unpaginated. `server/services/evidence-proposals.ts:31-38,118-139`; `server/routes/accelerators.ts:968-1035`; `server/services/accelerators.ts:408-452`. | Explicit chunking/completeness feedback and bounded summary/detail queries. |

## 3. Assessment of the current UI

**The methodology is logical; the interface does not yet present it as one coherent working sequence.** The survey-atlas style is distinctive and appropriate. Its maps, ledgers, mineral-paper surfaces and evidence semantics should remain. The priority is interaction and information architecture, not a visual rebrand.

| Finding | Evidence in the current implementation | Implementation consequence |
| --- | --- | --- |
| Navigation presents conflicting sequences. | The sidebar includes Value and Roadmap, but the five-step flight path goes from Opportunities to Decision Room to Report. Earlier steps receive completion ticks from their position, not persisted completion. `src/App.tsx:96-128,153-165`. | One stage model, with completion derived from evidence and gates. Keep non-linear navigation. |
| Workspace context is not consistently passed through the UI. | The app selects a workspace at `src/App.tsx:209-218`; Dashboard and Assessment separately take `session.organisations[0]` at lines 772 and 1443. | Fix active-context propagation before adding faster multi-record actions. |
| System-status promises are stronger than the implementation. | "All changes saved" is static; search routes by keyword rather than finding records; Help only produces a toast. `src/App.tsx:660-715`. | Wire genuine save/retry status and search/help, or remove misleading affordances until supported. |
| Consultant operation and leadership review compete for the same page. | Decision Room contains a hero, organisation profile, metrics, decisions, gaps, completion cockpit, accelerator console, governance, another review queue and evidence registration. `src/platform/DecisionRoom.tsx:358-544`. | Consultant workbench and leadership brief become separate views over the same records. |
| The recent governance fix is incomplete as a deliberate-selection workflow. | A selector and rationale now exist, but load still defaults to the first opportunity. Clicking an opportunity selects it and immediately navigates away. `DecisionRoom.tsx:136-140,424-432`. | Start unselected; open an in-place case drawer; keep rationale tied to the selected case and scope. |
| Review is not complete enough to support rapid acceptance safely. | Accelerator UI renders eight proposals and only four fields per proposal; it offers whole-proposal apply without an all-fields view. `AcceleratorConsole.tsx:272-314`. | A complete, searchable, grouped review queue with current/proposed/source columns and field selection. |
| Existing accelerators are inconsistently surfaced. | Launch setup is in Decision Room; there are two review queues and competing roadmap paths. The older compose action fetches a preview then immediately applies it. `DecisionRoom.tsx:154-174,474-487,526-533`. | Put assistance at the point of need and route every generated draft through the same review service. |
| Metrics can imply more certainty than the data supports. | Decision Room sums values and uses the first opportunity's currency. `DecisionRoom.tsx:227-230,413`. | Use shared server-calculated summaries with ranges, currency groups, evidence coverage definitions and freshness. |
| Loading and refresh are fragmented. | Decision Room loads 13 resources in one `Promise.all`; its child separately loads decision-state and refreshes independently. `DecisionRoom.tsx:104-118`; `AcceleratorConsole.tsx:103-120,127-138`. | A shared scoped state/cache, bounded overview response and targeted invalidation after mutations. |
| Small type and competing controls limit workshop use. | The design system uses 9px labels/12px body; current mobile chrome and flight path occupy a substantial part of the viewport. | Readable primary explanations, clear disabled reasons, fewer competing actions, and task-focused mobile views. |

### Fresh browser observations

In a fixture containing six opportunities and ten pending proposals:

- Governance began approximately **3,692px below the page top on desktop** and **6,219px on mobile**.
- Only eight proposals and four fields per proposal were visible.
- The first opportunity was selected without a user choosing it.
- Five GBP 10,000 cases plus one USD 10,000 case rendered as **GBP 60,000**.
- No document-level horizontal overflow was observed at the two inspected widths. This is not a complete responsive or accessibility certification.

The observed network trace used React development mode, which repeats initial effects. Do not use that doubled trace as a production request count; the underlying source establishes the separate 13-resource load plus decision-state request.

## 4. Target consultant experience

### A. Prepare the engagement

The consultant supplies the outcome sought, intended decision, assessment depth and available baseline/notes. Existing client context is offered for reuse with source dates. Latitude proposes relevant functions, processes, participants and a short evidence plan. The consultant edits exclusions and accepts the scope once.

### B. Run the workshop

A workshop workspace shows the selected process or opportunity, the current question and source capture together. The consultant pastes notes once. Latitude extracts candidate facts, assumptions, numbers, decisions and questions, proposes links and flags conflicts. Ambiguous links remain unassigned until reviewed.

Evidence is reused where justified. The system asks for missing material drivers rather than presenting every possible field. Confirming a piece of evidence is still an explicit human action; parsing or accepting a draft is not confirmation.

### C. Review the assessment draft

One queue groups changes by opportunity and source. It shows the current value, proposed value, derivation, source quote and confidence. The consultant can edit or reject fields, approve low-risk drafting changes in a reviewed batch, and separately attest material evidence and financial assumptions.

The application carries accepted inputs through value calculations, prioritisation, technical pathway and draft roadmap. Revisions create a targeted "what changed" review, not a new full assessment.

### D. Lead the decision meeting

The leadership view begins with the actual decision, owner, value range, uncertainty, prerequisites and supporting evidence. Selecting a case opens its decision packet in place. The consultant can switch to a working view without losing scope or draft rationale.

### E. Publish and deliver

Reports reuse the reviewed case model. Generation runs in the background and remains recoverable. A publication checklist exposes unsupported sections, unresolved material assumptions and stale inputs. A finalised report is a frozen publication; implementation approval remains a separate decision. Pilot outcomes later feed a new reviewed version.

## 5. Non-negotiable implementation contracts

| Contract | Required behaviour |
| --- | --- |
| Separate truth states | Generated, reviewed, applied, evidence-confirmed, financially validated and governance-approved are different states. Accepting a draft does not confer the latter three. |
| Explicit human decisions | AI can suggest a decision or validation question. Only an authorised human command can record confirmation, value validation or approval, with target, rationale and supporting evidence. |
| One active scope | Every read, draft, cache key, mutation, retry and job is scoped to organisation and assessment. The selected organisation, not array position, determines context and permissions. |
| Safe review | A reviewer can inspect every field and source before applying it. Missing evidence, unresolved conflicts, stale versions and excluded fields cannot be bypassed by a convenience action. |
| Replay-safe mutations | Store a logical request ID and canonical input hash. Reuse the ID for transport retries; reject the same ID with changed input. Record item-level outcomes and retry failed items without replaying successful ones. |
| Optimistic concurrency | Carry target and proposal versions into apply. On conflict, show original/current/proposed values; never silently overwrite intervening human work. |
| Field-level provenance | Carry source IDs, source revisions, quotes or spans, derivation method/version, originating run and reviewer through to accepted production fields and reports. |
| Honest unknowns | Missing values are null/unknown, not zero or benchmark defaults. Planning templates and proposed targets are visibly separate from measured client facts. |
| Consistent calculations | One server-side calculation model supplies case editors, portfolio metrics, Decision Room and report sections. Display code does not invent financial values. |
| Recoverable automation | Jobs have durable ownership, attempts, leases and cancellation fences. A UI timeout does not mean the underlying work should be duplicated. |
| Preserve existing work | Keep executive-report sections, process depth, discovery overrides, source links, audit history and existing assessments. Migrate additively and retain legacy identifiers. |

## 6. Implementation work packages

Estimates are engineering effort ranges, not delivery commitments. They assume reuse of the existing React/TypeScript, Express and PostgreSQL stack. Testing and documentation belong in each package; the final release gate is additional.

### WP0 - Trustworthy scope and working state

**Priority:** P0. **Effort:** 5-8 engineer-days. **Dependency:** none.

**Implement**

1. Introduce one typed active-assessment context in the app shell: organisation, membership/capabilities, assessment ID and current revision. Pass it to Dashboard, Assessment, admin, discovery, workbench and Decision Room.
2. Key draft state and data caches by scope. Cancel obsolete reads and discard late responses after workspace/assessment changes. Preserve unsaved drafts only within the correct scope.
3. Replace static "All changes saved" with actual idle/dirty/saving/saved/conflict/failed states. Do not indicate success until acknowledged by the server.
4. Derive stage completion from persisted readiness, not the screen visited. Refresh list/rail progress after mutations even when the assessment ID is unchanged.
5. Make the governance target initially empty, keep selected case details in place, reset or preserve rationale by case explicitly, and disable target changes during submission. Apply capability-aware controls while retaining server enforcement.
6. Centralise state-transition policy on the server. Generic opportunity editing currently accepts approved status outside the gated governance endpoint; close that alternate path and audit changes through the explicit decision command. Remove generated/enrichment paths that advance protected states.
7. Remove default-response/assumption shortcuts to confirmed evidence. Require a reviewed, attributable source for approval-grade evidence, whether an interview, workshop, document or system observation. A registered source need not have an external URL. Migrate legacy references without upgrading their trust level.

**Files:** `src/App.tsx`, `src/auth/authContext.ts`, `src/hooks/usePersistentState.ts`, `src/lib/api.ts`, `src/platform/SharedWorkbench.tsx`, `src/platform/DecisionRoom.tsx`, `src/platform/WorkspaceAdmin.tsx`, `src/platform/ProductionStages.tsx`, `server/routes/assessments.ts`, `server/routes/trust.ts`, `server/lib/readiness.ts`; new shared transition-policy and scoped context/mutation-state helpers.

**Acceptance:** A user belonging to two organisations can switch between them without seeing or submitting the wrong assessment context. A late response cannot replace the new scope. A failed save remains visibly unsaved. Visiting Report does not mark Discovery complete. Governance submits the deliberately selected case and its rationale, never an implicit first row. Direct generic status updates and generated content cannot bypass the human-confirmation/approval policy.

### WP1 - Financial and executive-report truth

**Priority:** P0. **Effort:** 5-8 engineer-days. **Dependency:** WP0 for shared presentation; server work can start immediately.

**Why:** The current report preserves useful depth but some sections are rendered from fixed templates or heuristics. Examples include financial fallbacks in `SharedReports.tsx:868-872,1313-1330`, positional portfolio quadrants at `1221-1225`, technical defaults at `1012-1217`, and static workforce/governance/pilot/licensing/sign-off content at `1398-1710`. Report totals also aggregate across currencies in `server/services/report-context.ts:153-164,483-495`.

**Implement**

1. Add a typed report-section contract: content kind, source references/revisions, calculation version, completeness, author/reviewer and freshness. Distinguish recorded evidence, calculation, AI narrative, human commentary and planning template.
2. Remove hard-coded financial fallbacks and unsupported assertions from production rendering. Preserve every valuable section, but show an actionable missing-input state or explicitly labelled proposed plan where data is absent.
3. Centralise currency-safe financial summaries. Group totals by currency; do not convert unless an explicitly reviewed rate, source, date and reporting currency are recorded. Keep validated and provisional values separate.
4. Distinguish capacity released, cashable savings, incremental contribution and risk reduction. Do not add the same benefit twice. Store adoption/ramp-up, implementation costs, recurring costs, measurement period and low/base/high assumptions.
5. Compute portfolio quadrants from actual scores, and multi-period cashflow from explicit scenario inputs. Unknown payback remains unknown; a zero input is not a missing input.
6. Render technical architecture, licensing, responsible-AI controls, workforce impact and pilot targets from opportunity/pilot/governance records. A proposed latency target must never be presented as an achieved latency. Sign-off must come from real decisions, not names or roles in a template.
7. Freeze all report data and section metadata at publication. Existing historical snapshots must not be silently rewritten; surface limitations on legacy reports.

**Files:** `server/lib/opportunity-value.ts`, `server/services/report-context.ts`, `server/services/deterministic-report.ts`, `server/services/report-jobs.ts`, `server/services/openrouter.ts`, `server/routes/reports.ts`, `src/platform/SharedReports.tsx`, `src/platform/DecisionRoom.tsx`, `src/platform/types.ts`; shared financial-summary and section-schema modules.

**Data changes:** Additive versioned financial/scenario metadata and report section metadata. Reuse existing driver/provenance fields where sufficient; allocate migration numbers after reconciling the current base branch.

**Acceptance:** The mixed-currency fixture displays GBP 50,000 and USD 10,000 separately, not GBP 60,000. Zero/unknown/negative-benefit scenarios behave deliberately. Every material executive claim is sourced, transparently calculated or labelled as a proposal/unknown. Existing report sections remain available and printable. Publishing does not create an approval.

### WP2 - One complete proposal review and apply workflow

**Priority:** P0. **Effort:** 6-9 engineer-days. **Dependency:** WP0; use WP1's truth labels.

**Implement**

1. Extend the existing accelerator runs/proposals/field tables rather than building another suggestion store. Adapt older opportunity proposals and immediate-compose UI paths to the same lifecycle.
2. Add a review workspace grouped by run, source and opportunity, with filtering, paging, "show all", current/proposed values, source excerpts, confidence, dependencies and all conflicts. Never silently truncate the fields covered by Apply.
3. Support field-level edit/accept/reject, reviewed bulk selection, and a clear final change summary. Distinguish "save draft", "accept for application" and "apply reviewed changes". High-impact attestations remain separate human commands.
4. Maintain a stable command ID through retry and reload; a new intentional generation gets a new ID. Add an input fingerprint check and a source-snapshot reference. Detect unchanged generation requests and offer the existing review set rather than creating another queue.
5. Make application transactional at the smallest coherent group, such as source plus linked evidence or process plus its required children. Unrelated groups may succeed independently. Return `itemId`, outcome, error code, current version and retry eligibility for every item.
6. Require both reviewed proposal version and target version at apply, including re-apply paths. A rejected/superseded proposal is not applicable. If its input or target changes, require re-review.
7. Provide conditional undo through audited compensating changes, only if downstream records have not changed. Never erase audit history or silently reverse a later approval.
8. Introduce explicit dependent proposal groups where needed, with group role, intended companion IDs and application strategy. The server resolves created IDs and orders source/process/roadmap dependencies; arbitrary client selection order cannot change their links.
9. Treat an invalid apply command as a conflict without mutating proposal state. Applied proposals cannot later become rejected through ordinary review. A matching existing record returns `already_applied`/`already_matching`; different existing fields require a reviewed update or conflict, not a silent no-op labelled applied.

**Files:** `server/routes/accelerators.ts`, `server/services/accelerators.ts`, `server/routes/trust.ts`, `src/platform/AcceleratorConsole.tsx`, `src/platform/DecisionRoom.tsx`, new shared review components and mutation helpers.

**Data changes:** Reuse `accelerator_runs`, `accelerator_proposals`, `accelerator_proposal_fields` and existing idempotency data. Add `accelerator_proposal_groups` (or an equivalent explicit relational model), companion/dependency links, batch request identity, missing snapshot/fingerprint, field-review and application-result metadata. Retain legacy proposal IDs through explicit origin mappings.

**Acceptance:** Twenty proposals are all reachable; every applied field is inspectable. A lost response followed by retry creates no duplicate record. Concurrent edits show a conflict with the draft intact. One invalid group does not hide successful unrelated groups. Pending/rejected apply leaves the record unchanged; applied review cannot be reversed casually. No generated proposal or generic archetype batch can set confirmed, validated or approved state.

### WP3 - Consultant workbench, decision brief and executable readiness

**Priority:** P1, immediately after the safety foundation. **Effort:** 5-8 engineer-days. **Dependency:** WP0 and WP2.

**Proposed information architecture**

| Area | Main job | What moves here |
| --- | --- | --- |
| Client workspaces | Choose the engagement and resume work. | Workspace/assessment selection, recent activity, assigned work. |
| Engagement overview | Know what matters next. | Scope, readiness, material blockers, review queue and the next recommended action. |
| Discover | Identify relevant work and shortlist. | Functions/roles/use cases and launch recommendations. |
| Evidence | Capture once and resolve uncertainty. | Process routes, source register, workshop capture and linked questions. |
| Business cases | Review the opportunity as one coherent record. | Opportunity, value model, technical pathway, scores and provenance in one case workspace. |
| Decisions | Run the leadership meeting. | Per-case decision packets, readiness, rationale and history; no generation catalogue. |
| Delivery | Turn decisions into accountable execution. | Roadmap, pilot plans, controls, dependencies and outcome measures. |
| Report | Review and publish the current evidence-backed account. | Jobs, section review, source freshness, publication and export. |

These are task groupings, not a compulsory eight-step wizard. Reuse existing views with compatibility links; do not require extra navigation to achieve the same task.

**Implement**

1. Default consultants to the engagement workbench. Provide a presentation-friendly leadership mode over the same assessment; do not hide core consultant actions inside the leadership page.
2. Evolve `decision-state` into a bounded, versioned overview with actionable blockers: `scope`, `targetId`, `reasonCode`, `requiredInputs`, `permittedActions`, `dependencies`, `sourceRevision`, and role/capability requirements.
3. Rank work by decision materiality, missing prerequisites and effort. Make the ranking explainable. Batch similar owner assignments or evidence requests rather than repeating them case by case.
4. Open a right-side task/case drawer on desktop and a dedicated task panel on small screens. Keep the source, editor and affected opportunity visible together. Save and return to the same queue position.
5. Refresh overview, case and readiness from the same scoped state after any apply or manual update. Keep global gates and opportunity-specific blockers distinct; an opportunity must never bypass a required shared gate.
6. Replace long duplicate gate lists with a single queue. Treat closing a task or ask as a recorded outcome, not proof that its underlying readiness condition passed.
7. Add a scoped command palette/record search with real result selection and keyboard shortcuts, or remove the currently misleading search behaviour until this exists. Connect help to the relevant user-guide section.
8. Add visible loading, empty, partial-error, retry, read-only and stale states. Preserve the atlas identity, but use readable decision text and neutral selection styling distinct from evidence confirmation.
9. Align persisted progress, read-model progress and readiness around distinct subject/requirement coverage. Duplicate validation records must not count as new evidence coverage. Maintain parity between database progress triggers and the TypeScript calculation.
10. Incorporate required pilot/control obligations into readiness when applicable to the decision being taken. Merely returning register rows in decision-state is not enough. Do not demand delivery-stage evidence for an exploratory decision that explicitly authorises a bounded validation pilot.

**Files:** `src/App.tsx`, `src/platform/DecisionRoom.tsx`, `src/platform/AcceleratorConsole.tsx`, `src/platform/ProductionStages.tsx`, `src/platform/SharedWorkbench.tsx`, `src/styles.css`, `server/routes/accelerators.ts`, readiness/cockpit helpers; small reusable case-drawer, work-queue and status components.

**Acceptance:** From a blocker, the consultant can open the correct record, remediate it and return without hunting across screens. The selected case and its decision controls are visible together. All queues have complete-list access. A leader can see the decision, value range, evidence and blocker summary without scrolling through draft generation. Keyboard focus, 200% zoom and narrow-screen operation preserve context.

### WP4 - Brief-to-launch workflow and reusable methodology

**Priority:** P1. **Effort:** 3-5 engineer-days. **Dependency:** WP2 and the overview shell in WP3.

**Implement**

1. Move the existing launch blueprint into assessment creation. Ask for the intended business outcome/decision, scope exclusions and timebox; reuse the client's existing profile instead of making the consultant populate it again.
2. Recommend a small set of relevant process packs and discovery candidates using goals, industry, operating model, existing technology, constraints and prior knowledge. Show why each is recommended and allow "none of these".
3. Model assessment depth and process granularity explicitly. Rapid reduces breadth and the number of questions; Deep expands investigation. Neither relaxes evidence, validation or approval standards.
4. Present one editable preview containing process coverage, required roles, candidate opportunities and the evidence agenda. Apply reviewed groups through WP2.
5. Offer versioned methodology templates and organisation-local reuse. Reusing another engagement carries structure and unresolved assumptions, not its confirmed evidence, ROI, owners or approval.
6. Persist scope changes and skipped areas with rationale so the final report states what was and was not assessed.
7. Apply a reviewed role plus its selected suggestions in one coherent server operation rather than N sequential saves. Distinguish a suggestion being generated from it joining the assessment shortlist.

**Files:** assessment creation in `src/App.tsx`, `server/services/launch-blueprints.ts`, `server/routes/accelerators.ts`, `server/routes/assessments.ts`, `server/routes/knowledge.ts`, `src/platform/GuidedDiscovery.tsx`, process pack helpers/data.

**Data changes:** Versioned launch/scope configuration attached to the assessment or run; template version and scope-exclusion records. Reuse existing knowledge links and run provenance.

**Acceptance:** A new assessment can reach a reviewed discovery/evidence agenda from one short brief. Irrelevant default functions are not silently created. Existing links are reused without duplication. Changing depth creates a reviewable coverage change, not replacement of reviewed work. Scope exclusions appear in the report.

### WP5 - Workshop capture, reusable evidence and adaptive questions

**Priority:** P1. **Effort:** 5-8 engineer-days. **Dependency:** WP2, WP3 and scoped launch context.

**Implement**

1. Turn pasted notes into a first-class workshop/source record with title, capture date, contributor, source type and optional link. Preserve exact text or allowed source excerpts according to retention policy; a generic reference label is not enough.
2. Extract candidate facts, assumptions, numeric baselines, open questions and decision notes. Link them to known activities, processes and opportunities using stable IDs and explainable match reasons.
3. Review one source-to-many-target mapping once where the evidence genuinely applies to all targets. Ambiguous mappings require selection; no automatic "first opportunity" fallback.
4. Show contradictions side by side, including units, time period and source date. Offer keep existing, supersede with rationale, retain both as competing evidence, or split by scope. Do not treat every differing sentence as a contradiction.
5. Convert accepted numeric observations into typed driver proposals: value, unit, currency, period, denominator, coverage and uncertainty. Calculations must not infer missing salary rates, workload or error costs as facts.
6. Introduce adaptive questions based on missing material inputs and sensitivity. Explain why an answer matters and which cases it affects; skip irrelevant fields and accept "unknown" with a follow-up owner.
7. Assign structured evidence requests to workspace participants. Responses remain reviewable, avoid duplicate requests for the same shared baseline, and retain the relevant role/context.
8. For large notes, show extraction progress and bounded chunks, preserve source offsets and merge duplicates. Retain the deterministic fallback without claiming it has the same matching quality as AI extraction.
9. Preserve each staged activity's actual text, source, observation date and target in bulk requests. Permit a shared response only when explicitly applying genuinely shared evidence. Remove the current fallback to the next unvalidated/latest opportunity.

**Files:** `server/services/evidence-proposals.ts`, `server/routes/accelerators.ts`, `server/routes/collaboration.ts`, source/validation handlers, `src/platform/SharedWorkbench.tsx`, `src/platform/AcceleratorConsole.tsx`, process evidence UI; shared source-review and question components.

**Data changes:** Workshop/source revisions, typed observations and many-to-many evidence links where existing validation references are insufficient; question assignments and resolution rationale.

**Acceptance:** One pasted workshop can populate reviewable proposals for six cases without retyping the source. Incorrect or ambiguous entity links remain unresolved. Contradictory figures do not overwrite confirmed records. Accepted drafts remain unconfirmed until explicit review. No notes are sent to a provider unless the organisation has enabled that operation.

**Specific regression to reproduce:** `inferOpportunityReference` references `organisation_knowledge_items` in `server/routes/assessments.ts:488-496`, while the inspected migrations define `knowledge_items` and `assessment_knowledge_items`. Confirm this against a clean migrated database before changing it; a deployed compatibility object was not inspected.

### WP6 - Evidence-to-business-case compiler

**Priority:** P1. **Effort:** 6-9 engineer-days. **Dependency:** WP1, WP2 and WP5.

**Implement**

1. Extend the existing portfolio compiler into a common case model covering outcome, baseline, value drivers, technical options, scoring, risks, assumptions and next decision. Do not create a parallel model for the report.
2. Populate only fields supported by accepted evidence, existing reviewed context or clearly labelled assumptions. Show a missing-input question rather than inventing a completed business case.
3. Replace generic bulk validation with "prepare cases for review". Suggested archetypes can provide formulas, questions and implementation structures, but cannot confer financial validation.
4. Add a spreadsheet-like case review mode with shared baseline application, safe bulk owner/date edits and field-level source inspection. Preserve a full detail editor for exceptions.
5. Calculate ranges and sensitivity from the typed inputs in WP1. Detect overlapping benefits by process, activity, population and period, with an explicit exclusion/allocation decision before portfolio aggregation.
6. Rank value, feasibility, readiness, strategic alignment and risk with versioned weights and cited rationale. Surface uncertainty and sensitivity to weights. AI may propose scores but should not secretly change ranking policy.
7. Tailor technical pathways to recorded data location, access, systems, integration constraints, licensing assumptions, operating support and human controls. Compare AI, automation, combined and no-intervention options where relevant.
8. Regenerate only affected fields after upstream changes. Preserve consultant edits with explicit override metadata and show what was invalidated, rather than overwriting the entire case.
9. Make value validation, completeness, scoring rationale and weighting visible in the case editor, and load actual eligible owners in the Value view. Do not require the consultant to leave the case merely to assign an owner or explain a score.
10. Persist numeric-claim IDs and source revisions, not just a field name or quote. Keep general solution/next-step provenance out of `value_source_metadata`. Register derivation dependencies on apply, including numeric claims, validations, pilot plans and governance records where relevant.
11. Distinguish proposals inferred from open/pending evidence from those grounded in confirmed observations. Pending numeric claims can inform an explicitly provisional scenario; they must not inherit confirmed-backed confidence or become validated figures.

**Files:** `server/services/portfolio-compiler.ts`, `server/lib/opportunity-starter-pack.ts`, `server/lib/opportunity-value.ts`, `server/routes/accelerators.ts`, opportunity routes, `src/platform/ProductionStages.tsx`, report-context and shared case types.

**Data changes:** Versioned case-input/derivation dependencies; numeric-claim source references on proposal fields; expanded dependency types; explicit override metadata; benefit-overlap groups and allocation rules. Reuse current opportunity, field-provenance and staleness records wherever possible.

**Acceptance:** Six distinct cases produce distinct evidence-grounded proposals. Shared inputs are entered once, with reviewable scope. An unsupported financial field remains unknown. Editing one baseline invalidates only dependent derived fields and reports. Generic preparation never sets `valueValidated=true`. Manual value validation requires the current complete model and an explicit human attestation.

### WP7 - Decision-to-roadmap, pilot and governance delivery

**Priority:** P1. **Effort:** 5-8 engineer-days. **Dependency:** WP2, WP3 and WP6.

**Implement**

1. Use the existing roadmap/pilot/governance bundle as the single reviewed handoff. Retire the UI path that previews then immediately writes roadmap/asks without showing the preview.
2. Compose a plan from actual selected cases, decisions and prerequisites: owner, dependencies, capacity assumptions, sequencing, dates, costs, success measures, risks and controls. Unknown assignments stay unassigned.
3. Add a dependency validator for missing references, cycles, impossible date ordering and overloaded owners. Offer an explained proposed schedule, not a generic quarter allocation represented as a commitment.
4. Give persisted pilot plans and governance register items a complete editor and lifecycle. Connect technical controls to accountable owners and verification evidence.
5. Store pilot baseline, target, measure definition, sampling period, actual observations and go/no-go criteria. A generated target is a proposal; an observed result must cite evidence.
6. Make continue/change/stop or approve/defer/reject decisions explicit, versioned and linked to the pilot evidence. Show decision history with case, actor and rationale.
7. Allow bulk administrative edits after preview, but keep approval and evidence attestations explicit. Changes to shared prerequisites reopen affected readiness checks.
8. Enforce launchable roadmap-state prerequisites in the API, not just the readiness summary. Use a stable origin key plus a database uniqueness constraint for composed seeds/asks so concurrent composer runs do not create duplicate work.
9. Persist the actual roadmap-to-pilot-to-control companion links through the proposal group, not a "latest pilot" lookup. Permit reviewed replacement of cancelled/retired plans without silently reactivating them or allowing their mere existence to suppress a new draft.

**Files:** `server/services/roadmap-bundle.ts`, `server/lib/roadmap-composer.ts`, roadmap/governance routes, `server/routes/accelerators.ts`, `src/platform/ProductionStages.tsx`, `src/platform/DecisionRoom.tsx`, pilot/governance UI components.

**Data changes:** Extend `assessment_pilot_plans`, `assessment_governance_register_items` and roadmap records only for missing dependencies, measured outcomes, criteria, decision links and versions.

**Acceptance:** A reviewed opportunity set produces a tailored draft plan without re-entering its case content. Invalid schedules and missing accountable owners are visible. All created pilot/control records are accessible and editable. Applying the accepted bundle in any client order yields the same correct companion links. Completing a task does not automatically approve an initiative or validate a pilot outcome.

### WP8 - Recoverable report jobs and controlled publication

**Priority:** P1; durability work can run alongside the case workflow. **Effort:** 5-8 engineer-days. **Dependency:** WP1 and WP2 for content/review; worker foundation is independent.

**Why:** Jobs are persisted, but execution currently uses an in-process `activeJobs` map (`server/services/report-jobs.ts:15-16,405-590`). API startup does not reclaim jobs (`server/index.ts:1-24`). Cancellation is checked after the provider call, and freshness largely compares assessment/organisation versions and timestamps (`server/routes/reports.ts:54-79,182-221`).

**Implement**

1. Extend the existing runs with worker lease, heartbeat, attempt, next-attempt time and cancellation metadata. Use an atomic PostgreSQL claim and a bounded worker loop; a new external queue is not required for the first release.
2. Reclaim expired leases after crash/restart. Fence commits by attempt/lease ownership and cancellation state. Ensure one visible report/task-proposal set per logical run even if execution is retried.
3. Propagate cancellation to provider requests where supported. Explain that cancellation prevents further publication but may not reverse already incurred provider cost.
4. Snapshot the exact input revisions at generation start. Record a dependency manifest covering profile, scope, opportunities, evidence, value, roadmap, pilot/control and governance records. Show precisely which changes made a draft stale.
5. Persist section review and narrowly scoped regeneration. Preserve approved human edits and show the changed section diff.
6. Make generated task/ask proposals reachable from the report with source report/section/blocker links. Show acceptance/application outcomes and avoid generating duplicate follow-ups after report retry.
7. Finalise a frozen publication with actor/time, source manifest and decision/readiness snapshot. A validation-plan report may explicitly contain unknowns; finalisation must block misleading unsupported claims, not force a false "all approved" narrative.
8. Keep browser print/export and preserve current report depth. Add pagination/print regressions, stable tables, evidence references and clear draft/final/source labels.

**Files:** `server/services/report-jobs.ts`, `server/services/accelerators.ts`, `server/routes/reports.ts`, `server/services/openrouter.ts`, worker bootstrap, `src/platform/SharedReports.tsx`, report and proposal schemas.

**Data changes:** Lease/attempt and input-manifest metadata on existing runs; run-to-report uniqueness; report publication metadata; source report/section links on materialised tasks/asks where missing.

**Acceptance:** Two workers cannot publish duplicate reports. A process crash does not strand a job indefinitely. Cancellation racing with completion has a deterministic recorded outcome. A changed source is detected even if unrelated assessment fields are unchanged. Finalising a report neither approves a case nor silently materialises generated tasks.

### WP9 - Performance, cost and effort instrumentation

**Priority:** P1 for measurement; P2 for optimisations after correctness. **Effort:** 4-6 engineer-days. **Dependency:** instrument early; optimise the consolidated paths from WP2/WP3/WP8.

**Implement**

1. Measure consultant active time, form edits, saves, screen transitions, repeated questions, review edits, rejected proposals, retries and post-publication corrections. Reuse run telemetry but distinguish machine duration from human effort.
2. Use shared request caching keyed by scope/revision and targeted invalidation. Cancel stale requests. Do not replace 14 calls with an unbounded endpoint that loads every source and report.
3. Return a compact engagement overview and fetch detailed evidence/proposals on demand. Add cursor paging to large registers; batch version/source/member lookups; inspect query plans before adding indexes.
4. Recalculate aggregate progress/readiness once per logical batch where safe, instead of repeatedly scanning the assessment for every row. Keep bulk and single-record semantics identical.
5. Lazy-load reports, admin, heavy process views and synthetic demonstration data. The existing build contains approximately 1.33 MB of JavaScript and 147 KB of CSS before compression; these are artifact sizes, not a measured user-perceived delay.
6. Use event-driven job updates or visibility-aware, bounded polling with backoff. Render section-level loading and partial errors, and avoid refreshing the entire page after a small mutation.
7. Capture model/attempt/latency, provider-reported tokens and cost where available, cache hits and fallback reasons. Unknown provider cost remains unknown, not zero.
8. Cache generation by tenant, permission-safe input snapshot, model, prompt/schema version and parameters. Never reuse another client's evidence or cache a response after a material source change.
9. Record telemetry without raw notes, prompts, personal data or keystroke content. Measure field-change counts and timings rather than consultant surveillance.

**Files:** `src/lib/api.ts`, app route imports, shared state hooks, Decision Room/case/report queries, `server/db.ts`, accelerator/report services, progress/readiness calculations, telemetry and relevant indexes.

**Acceptance:** The performance budgets in section 9 are met on the agreed fixture and production build. A role/workspace change cannot reuse an incompatible cached result. All time-saving claims are supported by effort measurements and pass the output-quality gate.

## 7. Shared data and API design

Prefer additive extensions and shared services over new parallel workflows.

| Area | Extend existing foundation with | API/behaviour contract |
| --- | --- | --- |
| Assessment context | Scope revision, intended decision, exclusions, depth/granularity and template version. | All stage views reference the same active scope and current revision. |
| Sources and observations | Workshop/source revision, exact excerpt/span, typed number/unit/period and attributable contributor. | Bulk evidence accepts per-item overrides plus explicit shared defaults; ambiguous links return candidates, not a guess. |
| Proposal review | Full field diff, source revisions, field decisions, dependencies and conflict resolution. | Paginated list/detail; review with expected version; apply reviewed groups with per-item outcomes. |
| Idempotency | Stable logical command ID, canonical input hash and recorded response/effects. | Same command and same input replay the recorded outcome; changed input under the same command conflicts. |
| Case derivation | Input/field dependency graph, calculation version, override records and benefit-overlap allocation. | Regenerate only stale dependent fields; preserve human overrides unless explicitly replaced. |
| Readiness | Per-scope gates, stable reason codes, target IDs, permitted remediation and coverage. | Readiness is recalculated from underlying records, not from task completion or current screen. |
| Roadmap and pilots | Stable composition origin, dependency constraints, measurable pilot outcomes and control evidence. | Ready/in-progress transitions validate prerequisites; human decisions remain separately auditable. |
| Jobs and publication | Lease/attempt ownership, input manifest, publication actor/time and source-linked follow-ups. | Worker retry is recoverable; cancelled/stale attempts cannot commit a later result. |
| Telemetry | Active effort, review outcomes, provider usage and trace IDs. | Tenant-scoped, privacy-preserving and linked to an operation without storing raw evidence in analytics. |

Use the current `expectedVersion` pattern. Put transition policy, financial calculation, readiness and proposal application in reusable server services so older and newer routes cannot implement different safety rules.

A bulk response should identify successes, failures, conflicts and skipped/dependency-blocked items individually. Do not send a success-shaped response when nothing was applied. Do not rely on client-side `Promise.all` for persistence guarantees.

### Migration strategy

1. Reconcile the implementation branch with the current `main` and PR #2 before allocating migration numbers.
2. Add schema and compatibility readers first. Retain existing IDs, audit records, source links, proposal statuses and report snapshots.
3. Backfill structural metadata only. Never infer reviewed/confirmed/approved state from the presence of populated fields.
4. Route legacy UI actions through the new services or adapters; remove bypasses only once callers are migrated.
5. Gate new UI/workflow paths per organisation for a controlled pilot. Roll back through feature flags, not destructive schema reversal.
6. Treat conditional undo as a new audited operation; do not delete history to manufacture a clean state.

## 8. Delivery order and dependencies

**Planning envelope:** approximately **60-90 engineer-days**, or **8-12 elapsed weeks** with two experienced engineers, part-time product/design input and QA. This includes integration allowance; it is not a quotation. Re-estimate after reproducing the P0 transition, inference and application failure cases.

| Wave | Scope | Exit condition |
| --- | --- | --- |
| Baseline, first 2-3 days | Record matched workflow effort and output quality; create reproducible fixtures and failing tests for critical gaps. | The team can prove whether a change saves time without weakening evidence. |
| 1. Trust foundation, roughly weeks 1-3 | WP0, WP1 and WP2. Run output/currency correction and proposal-lifecycle work in parallel after common contracts are agreed. | No alternate protected-status path, no unsupported financial fallback, complete review and replay-safe apply. |
| 2. Connected consultant workflow, roughly weeks 3-6 | WP3, WP4 and WP5. Start worker durability from WP8 independently where useful. | Brief -> reviewed scope -> workshop evidence -> actionable case queue works end to end. |
| 3. Decision and delivery, roughly weeks 6-9 | WP6, WP7 and the report/publication portion of WP8. | Consistent cases feed an executable roadmap/pilot plan and evidence-backed report without re-entry. |
| 4. Prove and roll out, roughly weeks 9-12 | WP9 optimisation, regression/role/concurrency tests, pilot consultants and documentation. | Effort improves, output quality does not regress, jobs recover and performance targets hold. |

The windows overlap deliberately and are planning ranges. If only a first increment can be funded, deliver **WP0-WP2 and the task-focused overview in WP3**. That removes misleading certainty and review friction before investing in additional AI generation.

Use small feature-flagged pull requests, with one owner each for client workflow/state, domain transitions/calculations, and jobs/report publication. Changes to shared proposal, readiness and provenance contracts require joint review; avoid parallel teams inventing competing versions.

## 9. Success measures and release gates

### Consultant effort

Use a standard fixture with six distinct opportunities across three functions, a reusable baseline, a conflicting source, incomplete financial drivers, different readiness states and at least one case that should be deferred or not pursued. Exercise Rapid/Standard/Deep as different scopes, not different trust standards.

Measure consultant **active application time** separately from workshop discussion, stakeholder waiting and AI/worker elapsed time. Establish the baseline first and compare matched tasks with several representative consultants.

| Metric | Initial target, subject to baseline |
| --- | --- |
| Manual field-entry events | At least 50% fewer on the matched standard engagement. |
| Active application operation time | At least 30% lower, excluding discussion/waiting; report those excluded times separately. |
| Repeated baseline entry | Zero re-entry of the same accepted source driver within the same valid scope. |
| Navigation to remediate a blocker | Open, resolve and return in one contextual flow; no hunt across unrelated stages. |
| Review effort | Measure time and edit/reject rate; do not use acceptance rate alone as success. |
| Hidden proposed changes | Zero. Every applied field is reachable for review. |
| Decision/report correction rate | No increase; investigate any rise even if generation is faster. |

The savings targets are not promises. Release the accelerated default only when the quality gate passes as well.

### Output quality

Blind-review baseline and accelerated outputs for evidence fidelity, financial correctness, organisational relevance, technical feasibility, risk/control completeness and delivery specificity. Use the same source material and scoring rubric; record disagreements rather than collapsing them into a headline score.

**Required gates:** no new critical factual/financial error; no automatic confirmation/validation/approval; no unsupported material claim presented as a fact; no lost source or human override; no reduction in the depth of executive, process or delivery outputs. Correct "unknown" and "do not pursue" results count as quality, not failure.

### Performance and reliability

Proposed controlled-load fixture: 100 opportunities, 1,000 process/activity items, 2,000 validation records, 200 pending proposals and 10 concurrent active users. Define hardware/network conditions and use a production build before interpreting results.

| Metric | Initial engineering budget |
| --- | --- |
| Overview | One bounded primary read-model request, with details loaded on demand; p95 API response <= 750ms under the agreed fixture. |
| Simple save/attestation acknowledgement | p95 <= 500ms excluding deliberately asynchronous work. |
| Report submission | Job acknowledged within 1 second; no long provider call on the request critical path. |
| Job progress | Meaningful phase/status update within 5 seconds of a persisted state change. |
| Lost worker | Detected/reclaimed within the configured lease window, initially <= 60 seconds. |
| Client loading | At least 30% reduction in initial compressed JavaScript from the measured baseline, without hiding functionality; investigate INP > 200ms and LCP > 2.5s on representative devices. |
| Batch reliability | No duplicate visible effects on retries; complete item-level outcomes under partial failure. |
| Layout/access | Task completion at 390px and 1440px, 200% zoom, keyboard-only and reduced-motion settings; verify WCAG 2.2 AA for critical flows. |

Do not raise the database connection pool or relax rate limits as the first response to slow pages. Reduce redundant requests/queries, cap payloads and inspect actual query plans.

## 10. Test and evaluation plan

Current tests provide useful deterministic-helper coverage, but do not establish end-to-end safety of every route, state transition, browser workflow or worker recovery path.

| Test layer | Required cases |
| --- | --- |
| Domain/unit | Currency grouping; zero/unknown values; benefit overlap; range/payback consistency; depth/granularity; distinct evidence coverage; score sensitivity; protected-state eligibility; stale derivations. |
| API/integration | All direct and legacy mutation paths; role/tenant/assessment isolation; idempotency input mismatch; optimistic conflicts; rejected/stale proposal apply; source+evidence group integrity; partial batch results; per-item note fidelity; roadmap readiness constraints. |
| Proposal/group lifecycle | Applied proposal cannot become rejected through review; invalid apply leaves state unchanged; companion links are order-independent; existing-but-different records produce a reviewed update/conflict; retired plans allow deliberate replacement. |
| Clean database/migrations | Fresh install and upgrade from current schema; repeat migration invocation; legacy proposal/report compatibility; reproduce the suspected evidence-inference table reference; never upgrade historical trust states automatically. |
| Worker/concurrency | Two workers claim one job; crash at provider and commit phases; retry after lost response; lease expiry; cancel/complete race; one report and one follow-up proposal set per logical run. |
| Browser workflow | Create brief -> review launch -> capture notes -> resolve conflict -> review cases -> human validation -> decision -> roadmap/pilot -> report publication -> refresh/resume. Include viewer/participant/editor capability differences. |
| Browser regressions | Workspace switch with late requests; unsaved drafts; full proposal list/field detail; in-place owner edits; keyboard/focus; mobile/zoom; partial failures; actual save status; back/forward and deep links. |
| Output regression | Full executive section coverage; no static financial/sign-off facts; provenance and uncertainty labels; finalisation versus approval; stale source detection; consistent figures across case, portfolio and report; print layout. |
| AI evaluation | Fixed synthetic/de-identified workshop set with ambiguous entities, conflicting numbers, missing units, irrelevant notes and embedded instructions. Judge extraction/linking precision and abstention, not fluent prose alone. |

Extend the current Node/TypeScript tests and existing Supertest dependency for API coverage. Add the minimum browser automation needed for currently uncovered workflows as part of implementation; do not replace the whole testing stack.

Before each release candidate run `npm test`, `npm run lint`, `npm run build`, migrations against an isolated test database, and the focused end-to-end scenarios. Never use the shared client database for destructive fixtures.

Update `PRODUCT.md`, `USER_GUIDE.md` and `directives/browser_e2e_assessment.md` with the actual new workflow, trust-state meanings, review/apply semantics, job recovery and measured effort procedure. In particular, remove documentation claims that a preview is reviewed when the UI still immediately applies it.

## 11. Boundaries and rollout risks

| Risk | Mitigation |
| --- | --- |
| Automating unsupported certainty | WP0/WP1 gates precede broad automation; keep explicit unknowns and human attestation. |
| A giant review queue replaces form fatigue | Group by decision/source, deduplicate unchanged proposals, show only materially changed fields by default while keeping all fields inspectable, and batch low-risk administrative review. |
| Evidence reuse spreads an error | Scope/time/unit checks, many-to-many links, explicit source revisions and downstream invalidation. |
| New UI hides expert controls | Progressive disclosure with a full case editor, saved filters, keyboard navigation and contextual deep links. |
| Generated text overwrites consultant judgement | Field-level overrides, reviewed diffs and targeted regeneration. |
| Migration damages prior work | Additive changes, compatibility readers, fixtures from prior versions and no silent report rewriting. |
| Retry increases provider spend | Stable operation IDs, snapshot-aware reuse, usage visibility and bounded retry. Provider cancellation/billing is not guaranteed. |
| Bigger scope delays useful delivery | Ship the trust/review foundation first, then add connected phases behind organisation-level flags. |

**Out of scope for this plan:** Microsoft Graph/365 ingestion, unattended business approval, a general-purpose autonomous agent, replacing the platform stack, a visual rebrand, or building a full project-management suite. Existing Microsoft solution guidance remains in scope; the goal is to tailor and evidence it, not add external integrations.

Automated voice transcription, external document connectors, cross-client benchmarking and automatic FX feeds are not prerequisites for the proposed gains. They should be separate decisions with data-governance, consent and quality requirements.

## 12. Recommended first delivery

Deliver a **trustworthy review-first workbench**, not another accelerator button:

1. Correct active scope, completion/save feedback and protected-state transitions.
2. Correct financial/report truth, including mixed currencies and unsupported defaults.
3. Consolidate proposal review/apply and eliminate hidden fields, bypasses and replay hazards.
4. Put the next material action and selected decision packet in place.

Then connect brief, workshop, case, roadmap and report around those shared contracts. This is the most credible path to reducing consultant administration while improving, rather than diluting, the outcome.

## Appendix: current UI evidence

These images show the current application with synthetic fixtures, not proposed designs or real client data.

### Desktop: leadership summary above multiple working sections

![Current Decision Room desktop, synthetic review data](latitude-desktop-top.png)

### Mobile: stacked navigation and competing actions

![Current Decision Room mobile, synthetic review data](latitude-mobile-top.png)