# Browser end-to-end assessment test

## Purpose

Exercise an isolated, authenticated synthetic engagement from a short brief through
leadership report export. Prove that generated content is reviewable,
evidence-linked, tenant-safe and persistent. An honest unknown, deferred case or
no-opportunity outcome is valid; do not manufacture evidence to reach 100%.

This is a development test, not permission to modify client records. Use a dedicated
test database and synthetic accounts for mutations. A supplied client login may be
used only for authorised read-only access checks. Never commit credentials, tokens,
client report contents or test artifacts, and never call a paid provider during an
automated test.

## Preconditions

1. Verify the test database name and connection before migrations, fixtures or
   cleanup. Never run a destructive fixture against the shared client database.
2. Start an isolated API and frontend, for example ports 3002 and 5174. Set
   `LATITUDE_API_PROXY_TARGET=http://127.0.0.1:3002` for that Vite process and set
   the test API's `APP_ORIGIN` to the exact browser origin. Leave the user's local
   app on 3001/5173 untouched.
3. Run migrations twice against the isolated database and check API `/api/health`.
   Use stubbed provider responses or deterministic generation without provider
   credentials. Test fresh installation and upgrade separately.
4. Use a clean browser context, synthetic consultant/participant/viewer accounts,
   and two test organisations. Enable the accelerated workflow explicitly for
   the test organisation; keep telemetry consent a separate choice.
5. Record start time, browser viewport, application commit, and database migration
   version.
6. Prepare six distinct use cases across three functions, including GBP 50,000
   and USD 10,000 in separate portfolios, a shared baseline, conflicting sources,
   incomplete drivers and a case that should be deferred or not pursued.

## Measurement

Record active foreground application time separately from workshop discussion,
stakeholder waiting and machine/provider duration. Record interaction counts:

- clicks, typed fields, saves, AI requests and bulk actions;
- generated, edited, accepted, rejected and retried records;
- validation records, source artifacts, opportunities, roadmap initiatives and
  governance decisions;
- errors, blocked actions, retries and report-generation attempts;
- manual edits required after AI generation;
- progress, readiness and report status at the end of each phase.

Capture synthetic results in a local `.tmp/` file only. Do not record raw notes,
prompts, passwords or keystroke contents in telemetry. Report repeatable fixture
timings separately from representative-consultant measurements; do not infer
consultant time savings from faster API calls.

## Authentication and workspace isolation

1. Navigate to the isolated test frontend.
2. If signed out, enter the development email and password and select **Sign in**.
3. Verify authenticated navigation and refresh persistence.
4. Select the first synthetic test workspace.
5. Confirm the workspace name and organisation context are visible.
6. Confirm no records from another organisation are displayed.
7. Record the authenticated user role and available write controls.
8. Switch to the second organisation while a first-scope read is delayed. Verify
   the late response cannot replace the selected assessment, drafts or owner list.
9. Repeat with a Viewer and Participant. Confirm forbidden commands are also
   rejected by the API, not merely hidden in the UI.

## Workspace administration

1. Open **Workspace Admin**.
2. Review the organisation profile, including name, industry, operating model,
   location, revenue band, technology landscape, priorities, constraints,
   Microsoft context and maturity scores.
3. Edit one profile field and save using the current version.
4. Refresh and confirm the change persists and increments the profile version.
5. Review functions, roles, processes and activities in the knowledge base.
6. Create or edit one knowledge item, confirm it appears in the library, and
   verify that the audit trail/version is retained.
7. Review members, invitations and the permission matrix without removing the
   final owner.

## Assessment creation

1. Open **Client portfolio** or the assessment selector.
2. Create `Synthetic Workflow Assessment` with a short outcome/decision brief,
   exclusions and a timebox, using `standard` or `deep` depth.
3. Assign it to the current consultant.
4. Confirm creation starts a draft with progress tracking.
5. Review the proposed scope, roles, process packs and evidence agenda before
   applying. Reject irrelevant recommendations. Finance/Accounts payable must not
   be created merely because an assessment was created.
6. Open the assessment, record its ID and initial progress, then refresh.
7. Confirm the assessment remains selected and no other assessment's data appears.
8. Exercise Rapid, Standard and Deep: they change coverage and granularity, never
   the standard required for evidence confirmation or governance approval.
9. Change scope with a rationale; confirm exclusions remain visible to reporting
   and already-reviewed work is not silently replaced.

## Guided Discovery

1. Select a Finance function and an Accounts Payable or Finance Management role.
2. Review suggested use cases, descriptions, patterns, opportunity types and
   validation questions.
3. Request AI suggestions if enabled; review each suggestion before accepting it.
4. Select two Finance use cases.
5. Select a second function, such as Operations or Customer Service, and its role.
6. Select two additional use cases.
7. Select a third function/role or create two custom use cases.
8. Confirm exactly six distinct selected use cases, each with function, role,
   description, opportunity type and validation question.
9. Dismiss one suggestion and restore or replace it.
10. Refresh and verify discovery selections and notes persist.
11. Confirm progress recalculates.

## Process route and evidence

1. Open **Process**.
2. Confirm the visual route displays functions, processes, activities, order,
   confirmation status, open questions and opportunity tags.
3. Review a process route explicitly selected in the launch preview.
4. Open **Process library** and inspect activities, systems, controls and prompts.
5. Review and apply a complete starter pack as one coherent group.
6. Apply the same pack again and confirm idempotency: no duplicate active items.
7. Add a source artifact in the evidence register, using an interview, workshop,
   document, system observation or data extract and a capture date.
8. Select multiple activities and use **Bulk capture evidence**.
9. Enter source artifact, source reference, response/notes, evidence type,
   confidence, outcome and observation date.
10. Give different activities different exact notes, sources and observation dates.
    Confirm all per-item values survive. Separately test an explicitly shared
    source/response applied to several relevant activities.
11. Leave one activity unresolved and confirm it remains an open question.
12. Test an invalid or missing source reference and verify a visible validation
    error rather than a silent save.
13. Confirm activity validation updates readiness and audit history.
14. A generic reference, default response or assumption must not become confirmed
    evidence. Explicit human attestation requires an attributable registered
    source; an external URL is optional.
15. Present an ambiguous opportunity match and a numeric contradiction. Require
    explicit target/conflict resolution, preserve both source records and never
    choose the first or latest unrelated opportunity.
16. Duplicate a validation for one subject. Confirm progress does not increase
    as if another activity or requirement had been covered.

## Bulk opportunity packs

1. Select all six shortlisted use cases.
2. Generate opportunity packs in bulk.
3. Review the draft list before saving. Do not treat generated text as confirmed.
4. Confirm every draft exposes title, description, desired outcome, type, process
   link, next step and provenance. Unknown owners or inputs must remain unknown,
   with actionable questions rather than invented completeness.
5. Confirm the Microsoft card contains products, capability, rationale,
   architecture, prerequisites, controls, licensing and implementation detail.
6. Inspect low/base/high annual value and investment, hours saved, payback,
   assumptions, formula, source and confidence. Require sources or transparent
   derivations for populated figures; missing inputs must remain visibly unknown.
7. Edit one field and regenerate only that field where supported.
8. Accept/reject individual drafts, then apply the remaining drafts in bulk.
9. Verify six opportunities are created and linked to discovery, process,
   assessment and evidence.
10. Retry the batch and confirm existing opportunities are not duplicated.
11. Force or simulate one invalid item and verify partial success is reported
    without rolling back valid items or hiding the failure.
12. Create at least twenty proposals with more than four fields each. Reach every
    proposal, field, source quote and conflict before applying; no hidden field may
    be included in an uninspectable apply operation.
13. Review fields individually, edit one proposed value and reject another.
    Verify only the accepted field set reaches production.
14. Replay a command after simulating a lost response, including after reload.
    The same command/input must return the original outcome; changed input under
    that command ID must conflict.
15. Apply a linked group in different client orders. Verify identical source/
    roadmap/pilot/control links, atomic group rollback and named outcomes for
    independent groups. An unreviewed companion cannot be applied implicitly.
16. Reject pending, rejected or stale apply attempts without changing their state.
    Applied proposals cannot be rejected through ordinary review. Test conditional
    undo both before and after a downstream human edit.

## Opportunity completeness and scoring

For each of the six opportunities:

1. Assign an accountable workspace member.
2. Set status, priority band and opportunity type.
3. Complete low/base/high value and investment ranges.
4. Add currency, hours saved, payback, value confidence and assumptions.
5. Add driver inputs, formula and source.
6. Use the explicit value attestation only after current inputs, rationale,
   sources and required fields are complete. A generated/prepared case cannot
   set `valueValidated=true`.
7. Complete value, feasibility, readiness, strategic alignment and risk scores.
8. Review calculated weighted score, portfolio totals and ranking.
9. Confirm incomplete validated value models are rejected by the API.
10. Confirm assumptions are distinct from confirmed evidence.
11. Keep capacity released separate from cashable savings and contribution.
    Show recurring costs, ramp-up and benefit-overlap allocations explicitly.
12. Verify GBP 50,000 and USD 10,000 remain separate. Zero is not missing;
    unsupported payback remains unknown and negative benefit is not hidden.
13. Change one numeric source. Confirm only dependent fields/reports become stale,
    unrelated consultant overrides remain intact and source revisions survive.

## Microsoft implementation pathway

For each opportunity, verify and, where needed, edit:

- Microsoft solution area and products;
- capability fit and solution rationale;
- architecture and data flow;
- prerequisites and data/security requirements;
- human approval, access, audit and control measures;
- licensing considerations;
- implementation considerations;
- bounded pilot plan and measurable success criteria;
- leadership rationale, risks and next step.

Set solution confidence honestly. Confirm unvalidated confidence does not appear
as approved certainty and that incomplete pathways block approval readiness.

## Collaboration and advisor

1. Add a fact, assumption, unresolved question and decision note in
   **Evidence & decisions**.
2. Resolve and reopen a comment.
3. Verify participant/editor permissions for comment changes.
4. Ask the advisor about priority, evidence gaps, Microsoft implementation and
   the next leadership decision.
5. Confirm answers use current structured assessment records and retain evidence
   boundaries.
6. Verify provider failure, timeout or rate limiting shows an explicit error or
   fallback state and never fabricates a successful AI result.

## Completion cockpit and Decision Room

1. Open **Decision Room** and review the completion cockpit.
2. Confirm it reports progress, readiness, gates passed, blockers, next actions,
   open preparation tasks, open decision asks, overdue items and effort remaining.
3. Use the consultant acceleration panel to draft a depth-aware launch blueprint,
   pasted-workshop evidence links, portfolio field compiler output, and roadmap /
   pilot / governance previews.
4. Confirm each accelerator action is review-only first, idempotent on repeat,
   and visible in the consolidated decision-state response.
5. Resolve blockers through the cockpit where possible rather than searching each
   stage manually.
6. Review generated proposals and accept/reject/apply fields before they become
   production data.
7. Confirm accepted fields retain provenance and audit history, and that
   conflicting evidence proposals surface the contradiction instead of silently
   overwriting validated records.
8. Confirm no opportunity is selected by default. Deliberately select a case,
   inspect it in place and record a rationale-backed decision for that target.
9. Use `Validate` for bounded pilots; use `Approve` only when every readiness gate
   passes. Test Defer and Reject on a controlled record if appropriate.
10. Verify governance actions require the correct role and cannot bypass readiness.
11. Try equivalent protected changes through generic opportunity, evidence and
    legacy proposal endpoints. They must not bypass the explicit human commands.
12. Open a blocker, remedy its actual underlying record and return to the same
    queue position. Completing a task alone must not satisfy its evidence gate.
13. Fail a save and cause a version conflict. The draft remains recoverable and
    the app does not claim it is saved. Visiting a later stage does not complete
    earlier stages.

## Roadmap and decision-ask composition

1. Open the reviewed roadmap/pilot/governance composition.
2. Review the preview before applying it.
3. Confirm each initiative includes opportunity, owner, stage, period, dates,
   expected value, success measures, risks, dependencies and notes.
4. Confirm composed initiatives remain drafts until reviewed.
5. Confirm decision asks identify failed gates and unresolved leadership choices.
6. Apply the composition and run it again; verify idempotency.
7. Bulk-edit owners, stages, periods, dates and measures.
8. Verify invalid date ranges, missing owners, overloaded owners and dependencies
   are surfaced explicitly.
9. Edit the persisted pilot and controls, record baseline/target/sampling period
   separately from observed results, and link actual observations to evidence.
10. Record an explicit pilot continue/change/stop decision. Task completion and
   generated targets cannot be substituted for measured outcomes.
11. Repeat concurrent composition and deliberately replace a retired plan. Verify
   stable origins prevent duplicate work without silently reactivating retirement.

## Executive report

1. Open **Executive Report** or **Reports**.
2. Generate a draft with a leadership-focused title and focus.
3. Confirm a persisted report job is created with progress and status updates.
4. Confirm the report includes organisation context, why now, baseline evidence,
   ranked opportunities, value ranges, investment, Microsoft pathways,
   implementation, risks, preparation tasks, sequencing, decision asks, evidence
   coverage, provenance and freshness metadata.
5. Confirm unresolved assumptions and questions are visible.
6. Confirm status distinguishes AI-generated output, deterministic fallback,
   failure and retry availability.
7. Review model attempts, fallback reasons and provider diagnostics.
8. Cancel or retry one report job and verify the persisted status updates safely.
9. Confirm generated preparation tasks and decision asks appear as review-only
   accelerator proposals first, not directly as production tasks.
10. Change one profile or evidence source, regenerate, and confirm the prior report
   becomes stale with an identifiable change impact.
11. Review and finalise the report.
12. Export/print it and verify the output is readable and leadership-oriented.
13. Inspect every executive section for source kind, completeness and freshness.
    There must be no fabricated financial fallback, achieved latency, licensing
    assertion or sign-off. Retain useful section depth as sourced content,
    transparent calculation, proposed plan or an actionable unknown.
14. Review/edit one section and regenerate another; preserve the human edit.
    Publication freezes section/source/readiness metadata and actor/time, and
    does not approve any opportunity or directly create generated tasks.
15. On the isolated database, run two workers, expire a lease and race cancellation
    with completion using a stub provider. A restart must reclaim recoverable work
    and one logical run must yield at most one visible report/follow-up set.
16. Print at least a populated and an incomplete report. Check page breaks,
    readable tables, evidence references and draft/final labels.

## Persistence, isolation and completion

1. Refresh after every major stage and navigate away and back.
2. Sign out and sign in again; verify records remain available.
3. Open another assessment and confirm no records leak across assessment IDs.
4. Switch organisation and confirm tenant isolation.
5. Check the browser console and network activity for errors or request loops.
6. Recalculate progress and verify six distinct reviewed cases, exact source links,
   recorded owners or explicit ownership gaps, honest value/solution completeness,
   and decisions appropriate to each case. A deferred/no-opportunity case must not
   need a fictitious complete business case or delivery commitment.
7. Verify `decision_ready` only for the fixture that genuinely satisfies its
   applicable gates. Incomplete fixtures must retain actionable blockers; never
   force 100% progress merely to pass this procedure.
8. Verify final publication can describe a bounded validation plan with explicit
   unknowns without falsely implying approval or confirmed benefits.
9. Repeat critical flows at 1440px and 390px, 200% zoom, keyboard-only and reduced
   motion. Check focus return, panel navigation and absence of hidden controls.
10. Test back/forward and deep links, scope changes with unsaved edits, offline/
    failed saves, partial batches and a hidden-tab report job.

## Acceptance and acceleration review

The test passes only when the applicable behavioural criteria above hold and
changes survive refresh, navigation and re-authentication. Record failures and
unexercised checks explicitly; skipped checks are not passes.

For the controlled load run, use 100 opportunities, 1,000 process/activity items,
2,000 validations, 200 pending proposals and ten concurrent synthetic users.
Record hardware, build SHA, request counts, payload sizes and p95 timings. Budgets:
overview <= 750ms, simple saves <= 500ms, job acknowledgement <= 1 second, progress
within 5 seconds of a persisted change and worker recovery within its configured
lease window (initially <= 60 seconds). Count the full initial eager JavaScript
graph, not just an entry file; target at least 30% less compressed JavaScript than
the matched baseline. Do not raise the pool or rate limits to conceal extra work.

Consultant savings require matched tasks with representative people and independent
review of evidence fidelity, financial correctness, technical feasibility and
delivery specificity. The 50% field-entry and 30% active-time targets are unproven
until measured. Keep accelerated rollout opt-in if that quality gate is incomplete.

After completion, report:

1. elapsed time and effort by stage;
2. total interactions and manual fields;
3. acceleration coverage from starter packs, bulk actions, AI suggestions,
   evidence linking, cockpit actions and composition;
4. remaining repetitive work and its measured cost;
5. any reliability failures, fallback use or manual rework;
6. the next three highest-value accelerations, prioritised by consultant minutes
   saved and leadership-output quality gained.
