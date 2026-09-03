# Browser end-to-end assessment test

## Purpose

Exercise the authenticated Godwin production workflow from workspace setup through
leadership report export. The test must prove that generated content is reviewable,
evidence-linked, tenant-safe, persistent and capable of reaching `decision_ready`.

This is a development test. Use the supplied development account only; never
commit credentials, tokens, report contents containing sensitive client data, or
test artifacts.

## Preconditions

1. Start the API and web application with `npm run dev`.
2. Confirm `http://localhost:3001` and `http://localhost:5173` respond.
3. Apply migrations with `npm run db:migrate`.
4. Use a clean browser context where possible.
5. Record start time, browser viewport, application commit, and database migration
   version.
6. Prepare six clearly distinct use cases across at least three functions or roles.

## Measurement

Record elapsed time and interaction counts for each phase:

- clicks, typed fields, saves, AI requests and bulk actions;
- generated, edited, accepted, rejected and retried records;
- validation records, source artifacts, opportunities, roadmap initiatives and
  governance decisions;
- errors, blocked actions, retries and report-generation attempts;
- manual edits required after AI generation;
- progress, readiness and report status at the end of each phase.

Capture the result in a local `.tmp/` file only. Do not commit the measurement file.

## Authentication and workspace isolation

1. Navigate to `http://localhost:5173`.
2. If signed out, enter the development email and password and select **Sign in**.
3. Verify authenticated navigation and refresh persistence.
4. Select the **Godwin** workspace.
5. Confirm the workspace name and organisation context are visible.
6. Confirm no records from another organisation are displayed.
7. Record the authenticated user role and available write controls.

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
2. Create `Baseline Performance Assessment` with `standard` or `deep` depth.
3. Assign it to the current consultant.
4. Confirm creation starts a draft with progress tracking.
5. Confirm the default process starter pack creates or links:
   - a Finance function;
   - an Accounts payable process;
   - activities;
   - evidence prompts and open validation questions;
   - assessment-scoped knowledge links and audit events.
6. Open the assessment, record its ID and initial progress, then refresh.
7. Confirm the assessment remains selected and no other assessment's data appears.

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
3. Review the seeded Accounts payable starter route.
4. Open **Process library** and inspect activities, systems, controls and prompts.
5. Apply a complete starter pack in one action.
6. Apply the same pack again and confirm idempotency: no duplicate active items.
7. Add a source artifact in the evidence register, using an interview, workshop,
   document, system observation or data extract and a capture date.
8. Select multiple activities and use **Bulk capture evidence**.
9. Enter source artifact, source reference, response/notes, evidence type,
   confidence, outcome and observation date.
10. Confirm one validation record is created per selected activity and each record
    links to the same source artifact.
11. Leave one activity unresolved and confirm it remains an open question.
12. Test an invalid or missing source reference and verify a visible validation
    error rather than a silent save.
13. Confirm activity validation updates readiness and audit history.

## Bulk opportunity packs

1. Select all six shortlisted use cases.
2. Generate opportunity packs in bulk.
3. Review the draft list before saving. Do not treat generated text as confirmed.
4. Confirm every draft contains title, description, desired outcome, type, process
   link, suggested owner, next step and provenance.
5. Confirm the Microsoft card contains products, capability, rationale,
   architecture, prerequisites, controls, licensing and implementation detail.
6. Confirm the value case contains low/base/high annual value and investment,
   hours saved, payback, assumptions, formula, source and confidence.
7. Edit one field and regenerate only that field where supported.
8. Accept/reject individual drafts, then apply the remaining drafts in bulk.
9. Verify six opportunities are created and linked to discovery, process,
   assessment and evidence.
10. Retry the batch and confirm existing opportunities are not duplicated.
11. Force or simulate one invalid item and verify partial success is reported
    without rolling back valid items or hiding the failure.

## Opportunity completeness and scoring

For each of the six opportunities:

1. Assign an accountable workspace member.
2. Set status, priority band and opportunity type.
3. Complete low/base/high value and investment ranges.
4. Add currency, hours saved, payback, value confidence and assumptions.
5. Add driver inputs, formula and source.
6. Set value validation only after all required fields are complete.
7. Complete value, feasibility, readiness, strategic alignment and risk scores.
8. Review calculated weighted score, portfolio totals and ranking.
9. Confirm incomplete validated value models are rejected by the API.
10. Confirm assumptions are distinct from confirmed evidence.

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
8. Record an explicit rationale-backed governance decision for every opportunity.
9. Use `Validate` for bounded pilots; use `Approve` only when every readiness gate
   passes. Test Defer and Reject on a controlled record if appropriate.
10. Verify governance actions require the correct role and cannot bypass readiness.

## Roadmap and decision-ask composition

1. Run **Compose roadmap & decision asks**.
2. Review the preview before applying it.
3. Confirm each initiative includes opportunity, owner, stage, period, dates,
   expected value, success measures, risks, dependencies and notes.
4. Confirm composed initiatives remain drafts until reviewed.
5. Confirm decision asks identify failed gates and unresolved leadership choices.
6. Apply the composition and run it again; verify idempotency.
7. Bulk-edit owners, stages, periods, dates and measures.
8. Verify invalid date ranges, missing owners, overloaded owners and dependencies
   are surfaced explicitly.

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

## Persistence, isolation and completion

1. Refresh after every major stage and navigate away and back.
2. Sign out and sign in again; verify records remain available.
3. Open another assessment and confirm no records leak across assessment IDs.
4. Switch organisation and confirm tenant isolation.
5. Check the browser console and network activity for errors or request loops.
6. Recalculate progress and verify:
   - six selected use cases;
   - six complete opportunities;
   - source-linked evidence;
   - confirmed process/activity evidence or explicit open questions;
   - six owners and complete value/solution pathways;
   - six roadmap initiatives;
   - six governance decisions;
   - no critical cockpit blockers;
   - progress at 100%;
   - readiness `decision_ready`;
   - a final, exportable report.

## Acceptance and acceleration review

The test passes only when all completion criteria above are true and all changes
survive refresh, navigation and re-authentication.

After completion, report:

1. elapsed time and effort by stage;
2. total interactions and manual fields;
3. acceleration coverage from starter packs, bulk actions, AI suggestions,
   evidence linking, cockpit actions and composition;
4. remaining repetitive work and its measured cost;
5. any reliability failures, fallback use or manual rework;
6. the next three highest-value accelerations, prioritised by consultant minutes
   saved and leadership-output quality gained.
