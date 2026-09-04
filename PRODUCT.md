# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The primary user for the initial release is a consultant conducting and managing AI opportunity assessments for SME and mid-market clients. Leadership teams are a secondary audience who participate in discovery, validate assumptions, and consume executive-level findings. The broader product must also support a guided self-assessment mode.

## Product Purpose

AI Opportunity Advisor turns an organisation's operating model into a clear, quantified, and actionable AI and automation opportunity portfolio. It guides users from organisation context through functions, roles, processes, activities, opportunities, business cases, Microsoft solution mapping, prioritisation, and a 12-month roadmap.

Success means a leadership team can identify where AI and automation can create measurable value, understand the evidence and assumptions behind each recommendation, decide what to prioritise, and know what not to pursue.

## Positioning

This is a systematic business-value discovery platform rather than a generic AI chatbot. Its differentiated mechanism is a repeatable Organisation -> Function -> Role -> Process -> Activity -> Opportunity -> Value -> Solution -> Priority -> Roadmap methodology, supported by an extensible organisational knowledge base, consistent scoring, user overrides, and outcome-led Microsoft technology mapping.

## Operating Context

Consultants manage clients, assessments, participants, sessions, evidence, opportunities, business cases, roadmaps, and reports across multi-session engagements. They progressively validate a predefined operating model instead of forcing clients through a large questionnaire. Leadership participants need plain-language prompts and do not need prior AI expertise.

The product combines a complete interactive demonstration with a production application layer for authenticated, shared delivery. Synthetic demonstration data remains clearly separated from organisation-owned records.

## Capabilities and Constraints

- Support rapid, standard, and deep/consultancy assessment depths using the same underlying methodology.
- Start every assessment with a prebuilt, editable discovery library of organisational functions, roles, and common AI or automation use cases so users can build a shortlist before supplying detailed evidence. Let users add missing functions, roles, and use cases to fit their organisation.
- Let users define a role that is not in the starter library and use the enabled AI service to draft reviewable, evidence-disciplined use cases for that role.
- Let users add their own use cases to any selected role, with a clear description, approach, working pattern, and validation question.
- Cover organisation setup, maturity assessment, functional mapping, process and activity validation, opportunity discovery, quantification, scoring, Microsoft solution mapping, portfolio analysis, roadmap generation, and executive reporting.
- Permit consultant and leadership overrides while preserving provenance for organisation-provided data, calculations, AI estimates, benchmarks, and assumptions.
- Treat automation, AI, AI plus automation, and no-opportunity outcomes as equally valid.
- Use conservative, transparent value modelling; never guarantee ROI or fabricate evidence.
- Separate capacity released from cashable savings, incremental contribution and risk reduction. Keep validated and provisional financial scenarios distinct, aggregate by currency without implicit FX, and retain unknown inputs rather than substituting template figures.
- Keep the knowledge repository separate from individual screens and architect it for substantial future growth.
- The product includes a self-hosted Node API, PostgreSQL organisation tenancy, role-based membership, Argon2id credentials, revocable server-side sessions, invitations, audit events, and optimistic concurrency for shared assessments.
- Organisation knowledge is editable, hierarchical, versioned, and reusable across assessments.
- Shared assessments support attributable comments, resolution state, and an audit-derived activity trace.
- Authenticated assessments expose Process, Opportunities, Value, and Roadmap stages from organisation-owned knowledge and discovery records; provisional value and sequencing must be clearly labelled until validated.
- Workspace profile and maturity context are optional, versioned inputs that tailor discovery and keep unknowns explicit; assessment progress is recalculated from persisted discovery, validation, solution, value, priority, and roadmap records.
- OpenRouter provides evidence-grounded advisor and report generation through server-only credentials, organisation-level enablement, structured outputs, and configured model fallback.
- Executive reports are persisted, versioned, finalisable, and printable; recommendations must retain evidence and confidence labels. Reports also carry an organisation baseline, value ranges, Microsoft solution detail, roadmap and decision context, and an evidence appendix, and fall back to a deterministic evidence-grounded report when AI generation is unavailable or returns an unusable response. Report generation now runs as a persisted async job with progress, retry, cancellation, attempted-model diagnostics, and review-only preparation-task / decision-ask proposals rather than silently creating production tasks.
- Process discovery includes reusable starter packs with common activities, systems, controls, and evidence prompts that create a process and its activities safely in one step; opportunity promotion includes a reviewable starter pack that pre-fills a Microsoft solution hypothesis and value assumptions from the discovery record, individually or in a reviewed batch across several selected discovery use cases at once.
- Consultant work and leadership decisions use the same assessment record but serve different tasks. The consultant workbench prioritises evidence, review and remediation; the leadership view presents the deliberately selected case, value, evidence, gates and decision rationale without making leaders navigate a generation catalogue.
- Assessment readiness is derived from the shared record (discovery, opportunity completeness, linked evidence/process validation, value, roadmap and decisions), not a manually entered percentage. Process evidence is automatically linked to matching opportunities where the process or discovery reference is unambiguous, including when several activities are confirmed together from one shared piece of evidence.
- Decision packs combine deterministic or AI-assisted approve/validate/defer recommendations, copied low/base/high outcome and investment ranges, preparation tasks, solution pathway, risks and controls, next actions, asks, and provenance. Missing owners or dates remain blank and require review. Report generation tries the configured model then its fallback models before using the deterministic report, and records which models were attempted and why each did not succeed so a stalled generation is transparent rather than silent.
- Generated suggestions, source artifacts, field provenance, numeric claims, scoring configuration, staleness dependencies, accelerator runs and proposal groups are separate from production records. Review acceptance means permission to apply a specified draft change, not evidence confirmation, value validation or business approval. Protected states require explicit, versioned human commands; ordinary editing and generated content cannot bypass them.
- Complete field diffs and conflicts must be reachable before application. Reviewed proposal and target versions, stable command identities and server-resolved companion links protect replay and concurrent edits. Unrelated groups report individual outcomes; a coherent group succeeds or fails together. Undo is conditional and audited, never deletion of history.
- Assessment depth changes investigation coverage, not trust standards. Launch recommendations and reusable methodology carry structure and unresolved assumptions, never another engagement's confirmed evidence, financial validation or approvals.
- Report publication freezes the reviewed account and its source/decision metadata; it is not a governance approval. Recoverable worker execution, cancellation and retry must not produce duplicate visible reports or silently materialise generated tasks.
- The methodology demonstration continues to use realistic synthetic content and browser-local workflow state, clearly labelled and isolated from production records.

## Controlled Rollout and Measurement

New accelerated surfaces are an organisation-controlled pilot, separate from
optional effort telemetry. Scope, evidence and financial safeguards apply regardless
of pilot enablement. Telemetry measures counts and active foreground durations, not
raw notes, prompts or keystroke contents; machine time is not consultant effort.

The initial targets of 50% fewer field-entry events and 30% less active application
time are hypotheses, not achieved results. Compare matched engagements and
independently review output quality before broad rollout. An honest unknown,
deferred case or no-intervention recommendation counts as a valid outcome. Preserve
executive-report, process-depth and delivery detail; do not optimise for completion
percentages at the expense of evidence.

Microsoft Graph/365 ingestion, unattended business approval, cross-client evidence
reuse and automatic FX feeds are outside this workflow programme.

## Evidence on Hand

The full product and methodology specification is provided in the session attachment `pasted-text-52d3bfb4-798a-4594-8cbb-ae40fbce6d0a.txt`. No customer logos, testimonials, validated client benchmarks, commercial pricing, or production brand assets were supplied and must not be fabricated.

## Product Principles

1. Lead with business outcomes, not technology.
2. Proactively discover and quantify opportunities, then ask only questions that materially change the recommendation.
3. Make every recommendation explainable, conservative, and open to human correction.
4. Preserve one consistent methodology across self-assessment and consultancy workflows.
5. Turn complexity into executive clarity without hiding evidence, risk, or uncertainty.

## Accessibility & Inclusion

The product should meet WCAG 2.2 AA expectations, support keyboard operation and reduced motion, maintain clear focus states and colour contrast, and use plain business language suitable for leaders without technical AI expertise.
