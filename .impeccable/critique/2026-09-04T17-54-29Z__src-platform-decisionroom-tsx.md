---
target: Decision Room
total_score: 19
max_score: 40
na_heuristics: 
p0_count: 1
p1_count: 2
timestamp: 2026-09-04T17-54-29Z
slug: src-platform-decisionroom-tsx
---
# Design Critique: Decision Room

## Overall impression
Latitude's Decision Room starts with a convincing leadership brief: blueprint ink, mineral-paper sheets, disciplined teal/ochre semantics, and a clear readiness signal. As the page continues, it becomes a dense consultant operations console. The biggest opportunity is to make the surface answer one question immediately: what can I decide now, for which opportunity, based on what evidence, and what happens next?

## Nielsen heuristic scores
| # | Heuristic | Score | Key issue |
|---|---|---:|---|
| 1 | Visibility of System Status | 2/4 | Progress exists, but loading, save confirmation, stale-state, and success feedback are weak. |
| 2 | Match System / Real World | 2/4 | Leadership brief is natural; accelerator, Microsoft fit, and remediation asks need translation. |
| 3 | User Control and Freedom | 2/4 | Navigation exists, but there is no undo or safe reversal for applied actions. |
| 4 | Consistency and Standards | 2/4 | Core visual system is coherent, but duplicate cockpit patterns, terminology drift, and rounded appended styles conflict. |
| 5 | Error Prevention | 2/4 | Approval gating is good; first-opportunity targeting and immediate apply actions are unsafe. |
| 6 | Recognition Rather Than Recall | 2/4 | Cards and headings help, but actions are not visibly tied to specific opportunities or gates. |
| 7 | Flexibility and Efficiency | 2/4 | Accelerators help consultants, but there is no filtering, sorting, or full-list management. |
| 8 | Aesthetic and Minimalist Design | 2/4 | Distinctive palette and hero, but the page is too long and operationally cluttered. |
| 9 | Error Recovery | 2/4 | Global alert exists, but no contextual retry, partial-failure handling, or field-level recovery. |
| 10 | Help and Documentation | 1/4 | No inline definitions or explanation of readiness gates and decision terminology. |
| **Total** |  | **19/40** | **Needs substantial revision** |

## Design specificity verdict
**Partially specific.** The blueprint/mineral-paper visual identity is authored and credible for Latitude's survey-atlas concept. The interaction model then drifts toward a generic bordered admin dashboard: repeated sections, generic accelerator controls, rounded late-added cards, and a consultant workbench layered into a leadership surface. The visual system is stronger than the information architecture.

The deterministic CLI detector found no findings in `DecisionRoom.tsx` or `AcceleratorConsole.tsx` (exit 0, raw JSON `[]`). Browser evidence from a fresh headless tab found 43 anti-pattern signals: undersized UI text (26), low contrast (8), cramped padding (7), text occlusion (8), line length (4), tiny text (3), all-caps body (2), dark glow (2), plus single signals for wide tracking, gray-on-color, AI color palette, single font, kicker-above-heading, and codex-grid background. Likely false positives are detector overlay self-interference for text occlusion and intentional design-system choices for the blueprint grid, cyan hero, kicker, dark glow, utility labels, and Aptos-only typography. No user-visible overlay is available: browser evidence ran in a headless tab and the temporary servers were stopped.

## What's working
1. **Distinctive authored visual world.** Deep blueprint framing, mineral sheets, plotted teal/ochre states, and compact coordinates make the product recognizable rather than interchangeable.
2. **Evidence-conscious framing.** “Confidence and gaps,” source registration, profile versioning, and review-only language reinforce trust and provenance.
3. **Strong initial scan.** Breadcrumb, leadership brief, readiness percentage, and four metrics give leaders useful orientation before density takes over.

## Priority issues

### [P0] Governance actions are not scoped to the visible opportunity
**What:** The four governance outcomes use `opportunities[0]?.id` while multiple opportunity rows are shown (`DecisionRoom.tsx:468-471`).
**Why it matters:** A leader can believe they are deciding on one row while the system records the decision against another. This undermines trust in the entire cockpit.
**Fix:** Put outcomes inside each opportunity row or require an explicit selector with title, value range, evidence coverage, gate state, and an editable rationale. Show the selected opportunity prominently before submit.
**Suggested command:** `/impeccable harden`

### [P1] Leadership and consultant workflows are mixed into one scroll
**What:** Leadership brief, completion cockpit, acceleration actions, proposal review, governance, and evidence registration are peer sections.
**Why it matters:** The page loses its leadership-facing promise and creates high extraneous load.
**Fix:** Make the first screen a decision brief; move acceleration and evidence capture behind a clearly labelled “Consultant tools” disclosure or secondary mode. Surface one recommended next action rather than a catalogue.
**Suggested command:** `/impeccable distill`

### [P1] Metrics are not decision-grade enough
**What:** “Potential annual value,” “Evidence coverage,” “Microsoft fit,” and “Roadmap ready” lack clear confidence, range, freshness, or drill-down context; aggregate value can use the first opportunity's currency.
**Why it matters:** Leaders may mistake hypotheses for validated commitments.
**Fix:** Show low/base/high value with currency and confidence, define the evidence denominator, add last-updated and details links, and handle mixed currencies explicitly.
**Suggested command:** `/impeccable clarify`

### [P2] Async and recovery states are under-designed
**What:** Data loading is invisible, the 13-request `Promise.all` fails as one unit, and successful actions lack durable confirmation.
**Why it matters:** Users cannot tell whether the page is working, whether a decision saved, or whether the cockpit is stale.
**Fix:** Add skeletons and `aria-busy`, per-section loading/error states, contextual retry, success live announcements, stale-data messaging, and a post-action summary.
**Suggested command:** `/impeccable harden`

### [P2] Typography and visual tokens prioritise density over comprehension
**What:** Important statuses and explanations use 9-12px type; later styles introduce rounded cards and fallback tokens inconsistent with `DESIGN.md`.
**Why it matters:** First-timers and leaders must decode tiny metadata, while the surface loses its instrument-specific coherence.
**Fix:** Raise critical supporting text to 12-13px, reserve mono/uppercase for metadata, remove generic rounded treatments, and centralize token usage.
**Suggested command:** `/impeccable typeset`

## Persona red flags

### Alex — Power user / senior consultant
- Only five opportunities are visible; there is no filter, sort, or “show all.”
- Accelerator actions are serialized behind one global `working` flag.
- No bulk governance flow is visible in the primary Decision Room.
- Governance silently targets the first opportunity.
- Hard-coded rationale prevents precise audit-quality records.

### Jordan — First-timer / leadership participant
- “Microsoft fit,” “gates,” “proposal fields,” “accelerator,” and “remediation asks” are unexplained.
- Competing calls to action provide no recommended first move.
- Disabled `Approve` does not explain exactly what must happen first.
- Tiny metadata and color-coded dots require interpretation.
- “Validate next” does not explain its commitment or outcome.

### Priya — Engagement lead / leadership sponsor
- The surface promises a leadership decision brief but ends in evidence administration.
- No clear per-opportunity packet combines rationale, owner, evidence, value range, and next step.
- Decision history is truncated and does not make rationale/actor prominent.
- The page does not close with a confirmation that can be carried into the executive report.

## Minor observations
- `DecisionRoom.tsx` loads 13 resources in one `Promise.all`; one failure compromises the whole page.
- Review queues and history are silently truncated without “show all” affordances.
- Evidence reference is optional despite the traceability promise.
- `AcceleratorConsole` uses inline layout styles, weakening token and responsive maintenance.
- Report jobs are surfaced as a count rather than actionable status.
- Proposal conflicts show only the first conflict.
- No explicit focus/selection treatment marks the opportunity currently being governed.
- Runtime wrapping and contrast remain unverified outside the headless fixture render.

## Questions to consider
1. Is this truly a leadership Decision Room, or a consultant operations console? Why are both modes on the same scroll?
2. If “Validate next” applies to the first opportunity, why show five opportunities without an explicit selection model?
3. What if the primary hero CTA were “Resolve the next open gate” rather than offering several generation tools?
4. Should “Compose roadmap & decision asks” apply immediately after preview when generated changes are meant to remain review-only?
