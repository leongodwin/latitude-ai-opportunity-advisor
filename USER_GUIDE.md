# Latitude User Guide

## 1. What Latitude is for

Latitude helps an organisation find practical opportunities to use AI and
automation.

It guides a team through a simple chain:

**Organisation -> Function -> Role -> Process -> Activity -> Opportunity ->
Value -> Roadmap**

The aim is not to recommend AI everywhere. The aim is to:

- understand how work is done today;
- identify work that could be improved;
- record evidence and assumptions;
- compare possible opportunities;
- decide what should be done first;
- create a clear roadmap and executive report.

Latitude is designed for consultants, organisation leaders, subject matter
experts and other people who take part in an assessment. Users do not need
technical AI knowledge.

## 2. Before you start

You need:

- the web address supplied by your Latitude administrator;
- a supported web browser;
- your work email address;
- your password, or an invitation link if you are joining a workspace.

Your organisation may also need an administrator to enable OpenRouter before
you can use the evidence advisor or generate an AI-supported report.

## 3. Understand the two types of data

Latitude clearly separates shared work from demonstration content.

### Shared production records

Look for labels such as **Shared PostgreSQL workspace**, **Shared production
record**, or **Shared production records**.

These records belong to your organisation and are stored in the shared
database. They include:

- workspace members and roles;
- shared assessments;
- organisation knowledge;
- evidence and decision entries with activity history;
- integration settings;
- generated executive reports.

### Synthetic demonstration data

Look for the label **Synthetic demonstration data**.

This is example content that shows how a completed assessment could look. It is
not customer evidence and must not be treated as a real finding.

Changes made in demonstration mode stay in that browser. They are not saved to
the shared production database.

> Always check the data label near the page heading before using information in
> a decision or report.

## 4. Sign in, create a workspace, or join one

### Sign in to an existing account

1. Open Latitude.
2. Select **Sign in**.
3. Enter your work email address.
4. Enter your password.
5. Select **Sign in**.

If the details are correct, Latitude opens your organisation workspace.

If sign-in fails, check that:

- you used the same email address used to create or invite the account;
- the password is correct;
- the application server is available.

### Create a new organisation workspace

Use this option only when your organisation does not already have a Latitude
workspace.

1. On the access page, select **Create workspace**.
2. Enter your name.
3. Enter the organisation name.
4. Enter your work email address.
5. Create a password with at least 12 characters.
6. Select **Create secure workspace**.

The first account becomes the workspace **Owner**.

### Join using an invitation

Invitation links:

- are created for one email address;
- expire after seven days;
- include the role chosen by the person who sent the invitation.

To join:

1. Open the invitation link.
2. Enter your name.
3. Enter the exact work email address that received the invitation.
4. Create a password with at least 12 characters.
5. Select **Accept invitation**.

If you already have an account, sign in with the invited email address and
accept the invitation.

### Explore the demonstration

Select **Explore the synthetic demonstration** to view the example workflow
without creating a production account.

Use this mode for training or product familiarisation only. Exit the
demonstration by selecting the sign-out icon beside the profile in the lower
left of the screen.

## 5. Find your way around

The main navigation is on the left.

| Area | What it is for |
| --- | --- |
| **Client portfolio** | View and select shared assessments, or create a new one. |
| **Assessment** | Start guided discovery, review the shortlist, record evidence and ask the advisor questions. |
| **Process** | Review the organisation-owned process context from the shared knowledge base. |
| **Opportunities** | Review the selected use-case shortlist for the active assessment. |
| **Decision Room** | Turn the working record into a leadership-ready view of decisions, evidence gaps, value confidence and roadmap readiness. Drafted opportunity packs, launch blueprints, workshop-note evidence links, portfolio field compilers, and roadmap / pilot / governance previews all appear in a review queue and do not change records until accepted and applied. |
| **Value** | Check whether shortlisted opportunities have enough classification and evidence for value modelling. |
| **Roadmap** | Discuss a working sequence for shortlisted opportunities; confirm ownership and dependencies in the evidence log. |
| **Executive report** | Generate, review, finalise and export a report. |
| **Workspace admin** | Manage knowledge, people, permissions and integrations. |

On a phone or small screen, select the menu icon at the top left to open the
navigation.

Check the active organisation and assessment before editing. The current user's
role applies to that workspace, not necessarily to other workspaces they belong to.

A navigation shortcut is not a search of every record. Follow the control's label
and available results. Save feedback refers to actual server acknowledgement:
dirty, saving, failed and conflict states are not saved. Keep a failed draft and
resolve its error rather than assuming a success notification means every batch
item was applied.

To sign out, select the sign-out icon beside your profile in the lower left.

## 6. Roles and permissions

Your role controls what you can see and change.

| Role | Main permissions |
| --- | --- |
| **Owner** | Full workspace control, including roles, integrations, knowledge, assessments and reports. |
| **Admin** | Manages access, integrations, knowledge, assessments and reports. An Admin cannot change or remove an Owner. |
| **Consultant** | Edits knowledge and assessments, contributes evidence, uses the advisor, and creates reports. |
| **Participant** | Reads shared records, adds evidence and decisions, and uses the evidence advisor. |
| **Viewer** | Reads shared records and reports but cannot make changes. |

Important protections:

- only an Owner can make another person an Owner;
- an Admin cannot change or remove an Owner;
- the last Owner cannot be demoted or removed;
- Participants can resolve their own entries;
- Owners, Admins and Consultants can resolve any entry;
- Viewers cannot add or resolve entries.

If a control is missing or disabled, your role may not allow that action.

## 7. Recommended workflow for a new assessment

A good first assessment follows these steps:

1. Confirm the organisation workspace and members.
2. Create a shared assessment from a short outcome/decision brief and explicit
   scope; reuse the existing organisation profile where useful.
3. Review the launch recommendations, removing irrelevant processes and roles.
4. Review suggested use cases and adapt the useful ones to the organisation.
5. Capture an attributable source once, then review its links to relevant cases.
6. Resolve contradictions and missing material inputs before confirming evidence.
7. Review each business case's owner, value scenario, technical options and scores.
8. Record explicit human attestations and governance decisions where warranted;
   defer or reject cases when that is the right outcome.
9. Review a linked delivery plan, then review and publish the evidence-backed
   report. Publication is not approval of the opportunities it describes.

The synthetic demonstration includes a progress rail showing the longer-term
method:

1. Organisation
2. Functions
3. Roles
4. Processes
5. Opportunities
6. Value
7. Roadmap

## 8. Create and select a shared assessment

### Create an assessment

Owners, Admins and Consultants can create shared assessments.

1. Open **Client portfolio**.
2. Find the **Shared PostgreSQL workspace** section.
3. Select **New assessment**.
4. Enter a clear assessment name.
5. Choose **Rapid**, **Standard** or **Deep** coverage. Depth changes the breadth
   and granularity of investigation, not the standard of evidence or approval.
   Duration depends on the engagement; these are not guaranteed completion times.
6. Select **Create assessment**.

Latitude opens the new assessment and adds it to the shared workspace.

Review recommended scope and process coverage before applying it. A recommendation
is not a statement that the client operates that process. Record exclusions and
their rationale, and keep unknowns explicit. Applying a reusable structure must not
carry over another engagement's evidence, owners, validated ROI or approvals.

### Start with guided opportunity discovery

The first screen in a new assessment is designed to help when you do not know
where to start. It contains a prebuilt starter library of common functions,
roles and AI or automation use cases.

1. Under **Choose a function**, select the part of the organisation you want to
   explore. If it is not listed, select **Add a function**, enter the function
   name and describe the main work it covers, then select **Add function**.
2. Under **Choose a role**, select the role whose work is closest to the
   problem. If it is not listed, select **Add a role not listed**, describe the
   role in plain English, and select **Draft use cases with AI**.
3. For a new role, review the AI-drafted use cases. For a starter role, review
   the prebuilt use cases. Each suggestion explains the work pattern
   it addresses and includes a useful question to ask the team.
4. If you already have an idea that is not shown, select **Add a use case**.
   Give it a name, describe what it should help with, choose whether it is AI,
   Automation or both, and add any useful working pattern or question to validate.
   It is added to the shortlist for the selected role.
5. Select **Add to shortlist** for other ideas worth exploring.
6. Select **Use this role** when the role is a useful starting point for the
   assessment.
   If you selected it by mistake, select **Remove role** on the same role to
   take it off the shortlist.
7. Select **Adapt** in the shortlist to change the name, description or add an
   assumption to validate.

These suggestions are accelerators, not claims about how the organisation
works. They do not replace validation, and you do not need to complete
**Workspace admin -> Knowledge** before using them. The shortlist is saved to
the assessment so everyone can see what is being explored. AI-drafted roles and
use cases require OpenRouter to be enabled under **Workspace admin ->
Integrations**. If AI is not enabled, use the prebuilt roles or ask an Owner or
Admin to enable the integration.

The function list and starting shortlist are saved to the assessment, so your
custom function is available to everyone with access. The starting shortlist is
shared across the whole assessment, even when you
change the function or role currently shown above it. Each use case in the
shortlist shows its linked role. Select **Remove** on a shortlist item when you
no longer want to explore it.

### Select an existing assessment

1. Open **Client portfolio**.
2. Find the shared assessment list.
3. Select the required assessment.

Each item shows its depth, status, progress and version. The selected
assessment is also used by the **Assessment** and **Executive report** areas.

## 9. Set up the organisational knowledge

The knowledge area describes how the organisation works. It can be reused
across assessments and used to tailor future discovery suggestions. It is
helpful context, but it is not a prerequisite for starting an assessment.

Open **Workspace admin**, then select **Knowledge**.

The knowledge structure has four levels:

| Knowledge type | Meaning | Where it belongs |
| --- | --- | --- |
| **Function** | A broad part of the organisation, such as Finance or Operations. | Top level |
| **Role** | A job or responsibility within a function. | Under a Function |
| **Process** | A sequence of work that produces an outcome. | Under a Function |
| **Activity** | A specific task within a process. | Under a Process |

Examples:

- Function: Finance
- Role: Accounts Payable Manager
- Process: Invoice processing
- Activity: Match an invoice to a purchase order

### Search the knowledge

Use **Search the operating model** to find an item by its name, description or
type.

### Add a knowledge item

Owners, Admins and Consultants can edit knowledge.

1. Select **Add knowledge**.
2. Choose the **Knowledge type**.
3. Choose the correct **Parent item**:
   - Functions must stay at the top level.
   - Roles and Processes must sit under a Function.
   - Activities must sit under a Process.
4. Enter a clear name.
5. Add an operating description in plain business language.
6. Set the **Survey order** if the item needs a particular position.
7. Select **Save knowledge**.

### Edit a knowledge item

1. Select an item in the knowledge list.
2. Change the required fields.
3. Select **Save knowledge**.

Each saved change creates a new version and records who made it.

If another user changed the item first, Latitude may ask you to refresh before
saving. This prevents one person's work from silently replacing another's.

### Archive a knowledge item

1. Select the item.
2. Select **Archive item**.
3. Read the confirmation message carefully.
4. Confirm only when the item should no longer be active.

Archive outdated or duplicate knowledge rather than renaming it to something
unrelated. This keeps the history understandable.

## 10. Review functions, processes and activities

Before discovery, use **Workspace admin -> Profile** to record only the
organisation context you already know: what the organisation does, how it
operates, its priorities, constraints, technology landscape and directional
maturity signals. This is optional context, not a form you must complete before
starting. It helps Latitude tailor questions and Microsoft solution mapping.
Leave unknown fields blank rather than guessing.

In an authenticated workspace, open **Workspace admin -> Knowledge** to review
and edit organisation-owned functions, roles, processes and activities. The
selected **Assessment** page starts with the guided discovery library, then
shows the saved shortlist, evidence log and advisor output.

In an authenticated workspace, select **Process** in the left navigation to review
the organisation-owned process route. New assessments seed a reviewable Finance /
Accounts payable starter route with activities and open evidence questions.
Open **Process library** to choose a function and review starter templates across
8 core business functions plus dedicated Procurement & Supply Chain routes.
Each template includes typical activities, common systems, controls and evidence
prompts.

### Process depth and granularity selector

Inside the **Process library**, use the **Depth** control in the header to choose
the appropriate operational resolution for your session:

- **High-Level (3 activities)**: Concise overview focusing on initial intake,
  core execution, and outcome sign-off. Best for fast leadership discovery sessions.
- **Standard (4–5 activities)**: Balanced operational flow with exception review
  and standard approval gates. (The default view).
- **Detailed (6–8 activities)**: Deep-dive, audit-grade decomposition covering
  multichannel capture, automated validation, 3-way matching, exception triage,
  delegation-of-authority routing, and ERP posting. Ideal for automation scoping
  and technical blueprinting.

The starter pack cards dynamically update their activity counts and show a numbered
activity preview reflecting your chosen depth. Select **Apply starter pack** to
create the process and its activities at that granularity in one action; applying
the same pack twice never creates duplicates. Select **Add activity** to capture
client-specific work inside a process. Every production route change is versioned,
audited and linked to an assessment evidence record. Use **Workspace admin -> Knowledge**
when you need to restructure or archive the wider hierarchy.

The same route structure is also used by **Explore the synthetic demonstration**.
Its example activities and answers remain browser-local training content and
never appear as production evidence.

### Operating model

The left side lists the organisation's functions. Select a function to inspect
its work.

Use **Add client-specific function** when an important function is missing.
Give new functions a clear business name.

### Process sheet

The centre of the page shows a process and its activities.

For each activity:

1. Read the activity name and current state.
2. Review the suggested opportunity type:
   - **Automation** - rules-based work may be automated;
   - **AI** - judgement, language or prediction may be supported by AI;
   - **AI + Automation** - both capabilities may be needed;
   - **No opportunity** - changing this activity may not create useful value.
3. Set the validation status:
   - **Confirmed** - the client agrees the description is accurate;
   - **Partial** - part of the description is correct, but more detail is needed;
   - **Review** - the activity still needs checking.

Use **Process library** to view suggested processes. Use **Add activity** when a
client-specific task is missing.

Do not mark an activity **Confirmed** unless the organisation has checked it.

### Capture evidence for several activities at once

When one conversation, workshop or document confirms several activities together,
select **Bulk capture evidence** above the process route. Check each activity it
covers, describe what you learned once, choose the outcome, evidence type and
source reference, then select **Apply to N selected**. Latitude records one
traceable validation entry per checked activity with the same evidence, so the
source of every confirmation stays visible without repeating the same note by
hand for each row.

### Material questions

The Advisor panel may ask a question that could materially change the value,
feasibility or recommendation.

1. Enter the best available answer.
2. Add supporting evidence where available.
3. Select the submit button.
4. Check the updated confidence and assumptions.

If the answer is uncertain, say so. A clear uncertainty is better than a false
fact.

## 11. Collaborate with other users

The **Evidence & decisions** log appears in a shared assessment. Older
references in the product or training material may call this the
**Evidence & decisions** log.

Use it to record:

- evidence;
- decisions;
- assumptions;
- questions;
- missing information;
- matters that need approval.

### Add an entry

1. Open the shared assessment.
2. Find **Evidence & decisions**.
3. Enter the evidence, decision or question.
4. Select the arrow button to add it.

The entry records the author and date. Write one clear fact, decision or
question per entry so other people can understand and act on it.

### Resolve or reopen an entry

Select **Resolve** when the matter has been dealt with. Select **Reopen** if it
needs further work.

Resolving an entry does not delete it. It remains part of the shared
record.

### Refresh collaboration

Latitude checks for new collaboration activity while the page is open. Select
the refresh icon if you need to check immediately.

The **Recent trace** shows recent actions such as assessment creation, entries,
advisor requests and report activity.

## 12. Use the OpenRouter evidence advisor

The evidence advisor answers questions using the selected assessment,
organisation knowledge and shared evidence.

It is not a general chatbot. It should be used for material assessment
questions.

### Before using the advisor

- OpenRouter must be configured on the server.
- An Owner or Admin must enable it under **Workspace admin -> Integrations**.
- Your role must allow contributions. Viewers cannot request advice.

### Ask a useful question

1. Open a shared assessment.
2. Find **Evidence advisor**.
3. Enter one clear question.
4. Select **Ask evidence advisor**.
5. Wait for the response.
6. Review the summary, recommendations, rationale and confidence.

Good questions include:

- Which evidence gaps could most change this recommendation?
- Which function should be validated next, based on the current evidence?
- What risks must leadership resolve before approving this opportunity?
- What facts are missing from this business case?

Avoid vague questions such as "What should we do?" Give the advisor enough
context to identify the decision you are trying to make.

### Treat AI output correctly

The advisor's response is a proposal, not an approval.

Always:

- check the evidence;
- challenge unsupported statements;
- confirm important facts with the organisation;
- record missing information;
- keep a person responsible for the final decision.

The model route used for the latest response is shown in the advisor heading.

## 13. Review opportunities

In an authenticated workspace, select **Opportunities** to review the selected
use cases for the active assessment. Use **Assessment** to adjust the shortlist.
Production opportunities are intentionally shown as discovery hypotheses until
the team has validated the problem, evidence and owner.

For each selected use case, either select **Promote** to create a bare
opportunity you fill in yourself, or select **Starter pack** to draft a
pre-filled opportunity from the discovery item's own description, pattern and
suggested validation question, with a deterministic Microsoft solution
hypothesis. Review and edit every field in the starter pack panel before
confirming; nothing is saved until you do. The opportunity inspector's
Microsoft solution fit section also records architecture, prerequisites,
controls, licensing and implementation considerations, a pilot plan and the
leadership rationale so the recommendation is implementation-ready, not just a
product name.

### Draft several opportunity packs at once

When a shortlist has several use cases ready to move forward together, check
the box next to each unpromoted use case in the shortlist hand-off list, then
select **Generate opportunity packs for N selected**. Latitude drafts the same
deterministic Microsoft solution hypothesis and value assumptions used by the
single starter pack for every checked item, and lists them for review with
their solution area, approach and confidence. Untick any draft you do not want,
then select **Create N opportunities** to apply the reviewed set in one step.
Nothing is created until you confirm; items that already have an opportunity,
or that fail validation, are reported back and skipped rather than blocking
the rest of the batch.

In demonstration mode, open **Opportunities** to explore the synthetic portfolio.

The opportunity portfolio helps compare possible initiatives by:

- modelled annual value;
- estimated investment;
- implementation effort;
- readiness;
- confidence;
- risk;
- payback;
- overall opportunity score.

### Use the value and effort matrix

Each plotted circle is an opportunity.

- Higher positions indicate greater business value.
- Horizontal position represents implementation effort.
- Circle size represents annual value.
- Select a circle to inspect the opportunity.

### Use the opportunity inspector

The inspector explains:

- the business problem;
- the required capability;
- the suggested solution;
- value and investment estimates;
- payback;
- confidence;
- evidence and assumptions.

### Filter the prioritisation ledger

Use the stage filters:

- **Quick win** - valuable and relatively ready;
- **Near-term** - suitable after limited preparation;
- **Strategic** - important but likely to need more change or investment;
- **Monitor** - keep under review, but do not prioritise yet.

High value alone is not enough. Check effort, readiness, risk, confidence and
evidence before recommending an opportunity.

## 14. Understand value and assumptions

Latitude uses estimated value to support comparison. It does not guarantee
financial results.

### Review one case in a single draft

Open **Review financial assumptions** from the case, or select it in **Value**.
Check the linked quotes, labour, adoption, costs, timing and ranges alongside the
live year one return and payback. Enter zero only when the evidence supports
zero. For a manual benefit, leave the labour calculation unlinked unless you want
it to replace the draft estimate and formula.

Where only base figures are available, you can enter a percentage in
**Illustrative range ± %**. Read the proposed figures, then select **Fill
missing limits** to apply them to blank endpoints only. The app adds an
assumption explaining which estimates you supplied. Check that note if you
later edit the figures. You can leave unknowns blank instead.

Review the source, confidence, owner and priority scores on the same screen.
**Save value** saves the whole case draft. The charts use saved figures. Attest
value and scoring separately after reviewing the saved record. Use **Review
disputed figures** to inspect conflicting evidence before accepting a revision.

### Check the value before accepting it

1. Check the source data.
2. Check whether the figure is organisation-provided, calculated, benchmarked
   or AI-estimated.
3. Check the assumptions.
4. Check the confidence level.
5. Check implementation and operating costs.
6. Confirm the value owner.
7. Decide how the result would be measured.

Use confidence-adjusted value when evidence quality differs between
opportunities.

For decision-grade cases, enter low, base and high annual value and investment
ranges, then record the formula, source, recurring costs and scenario assumptions.
Derived values remain provisional until the current model is explicitly reviewed
and attested. Applying a generated value proposal does not validate it.

Keep these distinctions visible:

- capacity released is not automatically a cash saving;
- cashable savings and incremental contribution need their own evidence;
- zero is a recorded value, while unknown means an input is missing;
- payback is unknown when its required inputs are unsupported;
- values in different currencies remain separate without a reviewed conversion;
- overlapping benefits require an explicit exclusion or allocation before totals
  can be treated as additive.

Review scoring rationale and weights as well as the headline rank. If a source
changes, re-review affected calculations; do not replace unrelated consultant
judgement with a whole-case regeneration.

Do not invent a value when no reliable financial evidence exists.

## 15. Review the roadmap

In an authenticated workspace, select **Roadmap** to see and edit persisted
initiatives linked to the current opportunity portfolio. It is a discussion
aid, not a delivery commitment: confirm timing, ownership and dependencies
with the team.

Owners, Admins and Consultants can select **Add initiative** or **Edit**. Each
initiative can record:

- stage and status;
- linked opportunity and owner;
- period, start date and target date;
- expected value and success measures;
- risks, dependencies and governance notes.

Use the reviewed delivery composition to prepare draft initiatives from selected
cases. Inspect copied values, prerequisites, proposed measures and assumptions
before applying. A suggested quarter or pilot target is not a delivery commitment.

From the **Decision Room**, **Preview roadmap, pilot & governance** creates a
review-only bundle of:

- roadmap initiatives;
- pilot plans; and
- governance register items.

The preview itself is persisted as proposals. Production delivery records change
only when the reviewed group is explicitly applied. Related roadmap, pilot and
control records must keep their companion links; do not substitute an unrelated
latest pilot for the reviewed target.

Keep an initiative in **Draft** or **Validate** while its evidence is
incomplete. Move it to **Ready**, **In progress** or **Complete** only when the
named owner agrees the delivery conditions and the required dates, measures and
dependencies are complete. Keep pilot baseline, proposed target and measured
result distinct. Observed results require evidence, and continue/change/stop
decisions require an explicit rationale. Completing a task is not approval.

In demonstration mode, open **Roadmap** to explore the synthetic delivery plan.

The roadmap places initiatives into time periods such as:

- **Now**;
- the next quarter;
- later quarters in the 12-month period.

Review:

- the recommended sequence;
- the named owner;
- initiative status;
- modelled value;
- dependencies;
- delivery conditions.

The **Delivery conditions** section shows foundations that may be ready or may
need action, such as:

- executive sponsorship;
- data ownership;
- responsible AI controls;
- technology foundations.

Do not start a dependent initiative before its foundation is ready. For
example, an AI initiative may need governance, data ownership and human review
rules first.

## 16. Create and use an executive report

Open **Executive report** after selecting a shared assessment.

Owners, Admins and Consultants can generate and finalise reports. Other roles
can read reports.

### Generate a draft

1. Select **Generate report**.
2. Check or change the **Report title**.
3. Enter the **Leadership focus**. Explain the decisions or topics that matter
   most.
4. Select **Generate draft**.
5. Latitude creates a persisted **report job** and starts generation in the
   background.
6. Watch the **Report jobs** panel for progress, retry and cancellation.

The report records:

- the assessment source version;
- the model route;
- the author;
- the report version;
- whether it is a draft or final.

If OpenRouter is unreachable or returns an unusable response, the draft still
generates: Latitude assembles a report directly from persisted assessment
records instead, and the model route reads `deterministic-fallback` with a
visible notice on the report cover. That notice also lists which configured
model or models were tried and why each attempt did not succeed, so you can
tell a transient provider issue from a configuration problem before retrying.
Review the fallback with the same care as an AI-assisted report. Recorded facts
need sources, calculated claims need inputs and formulas, and proposed plans or
missing inputs must be labelled as such.

Beyond the executive summary and recommendations, a generated report also
includes:

- **Organisation baseline and maturity**: Technology landscape, business constraints,
  and digital / AI maturity scoring.
- **Enterprise Opportunity Portfolio (2x2 Matrix)**: Visual strategic positioning of
  initiatives mapped across business impact and delivery feasibility.
- **Low / Base / High Value Modelling**: Transparent cash-flow and net financial returns
  per opportunity.
- **Strategic Cash Flow Horizon**: Cash outlays, recurring costs, adoption/ramp-up,
  net benefits and break-even timing only where explicit scenario inputs support
  them. Missing inputs remain unknown; no template figure fills the gap.
- **CTO Technical Delivery & Architecture Blueprints**: Recorded solution options,
  architecture, prerequisites, safeguards and human controls. A reusable technical
  structure is a proposed plan, not proof of the client's deployed architecture.
- **Operational Pilot KPI Scorecard**: Recorded baselines, proposed targets,
  sampling periods, verification evidence and actual observations where available.
  A proposed performance target is not an achieved result.
- **Microsoft Licensing & Prerequisites Checklist**: Recorded licensing assumptions,
  procurement questions and confirmed constraints. Do not infer exact SKUs or
  lead times from an archetype.
- **Workforce Transition & Responsible AI Governance**: Recorded workforce impacts,
  risk/control obligations and unresolved assessment needs; legal classifications
  require appropriate review.
- **Executive Sign-Off Register**: Actual attributable decisions and stipulations,
  not names or roles inserted by a template.
- **Sequencing, Readiness, and Risk Register**: Material risks, dependencies, open
  decision asks, and an immutable evidence appendix.

Report generation has a bounded provider timeout. If the provider is slow,
unreachable or returns invalid structured output, the deterministic fallback is
used instead of leaving the report in an indefinite loading state. Generated
preparation tasks and decision asks first appear as review-only accelerator
proposals in the **Decision Room**; accept and apply them before they become
tracked assessment work.

### Use consultant acceleration safely

Open **Decision Room** to use the consultant acceleration panel.

1. **Draft rapid / standard / deep launch blueprint** to seed reviewed process
   packs, roles and use cases that match the assessment depth.
2. **Paste workshop notes or baseline text** to create review-only linked
   evidence proposals. Conflicts with confirmed evidence are shown explicitly.
3. **Compile portfolio fields** to translate linked evidence and numeric claims
   into field-level opportunity updates with provenance and confidence.
4. **Preview roadmap, pilot & governance** to generate reviewed delivery
   records only from suitably mature opportunities.

### Review and apply are different decisions

Inspect the complete proposal list and every field covered by an apply action,
including current/proposed values, sources, confidence and all conflicts. Accept,
edit or reject the relevant fields, then apply the reviewed change set. Accepting
a proposal does not confirm evidence, validate a financial model or approve an
opportunity.

Keep the same command identity when retrying after a failed or lost response.
A changed request is a new intent. Review individual batch outcomes: successful
unrelated groups may persist even when another group conflicts. A coherent group
must retain its reviewed source/process/roadmap companion links.

When someone changes the target or a source after review, refresh the comparison
and re-review rather than forcing an old version through. Conditional undo is
available only where the resulting records have not subsequently changed; it must
not erase later decisions or audit history.

Accelerator machine duration is not consultant effort. Optional, separately
controlled telemetry measures active time and interaction counts without storing
the contents of notes or keystrokes. Time-saving targets remain unproven until
matched consultant tasks and output quality are measured.

### Review the report

Before finalising, check:

- the executive summary;
- each recommendation;
- the stated confidence;
- evidence references;
- material risks;
- questions before approval;
- any missing information;
- whether financial claims are supported.
- each preparation task has a named owner, due date and current status;
- each decision ask has an accountable person and a recorded outcome or
  deferral.

If the evidence is incomplete, the report should say so rather than create
unsupported conclusions.

Inspect each section's source kind, completeness and freshness. Review human edits
separately from regenerated narrative. Source changes can stale a report even when
the assessment's name or other top-level fields did not change.

### Mark a report final

1. Select the draft in the **Report register**.
2. Complete the human review.
3. Select **Mark final**.

Finalising publishes a reviewed snapshot, including its source and decision
context. It does not approve a case, confirm evidence or apply generated tasks.
A validation-plan report may honestly contain unknowns; misleading unsupported
claims and stale required inputs must be resolved first.

The interface does not reopen a final report as a draft. Generate a new draft if
further work is needed; the historical publication must not change silently.

Report jobs are separate from publications. Retry recoverable failures and inspect
their recorded progress. Cancellation prevents later publication but cannot
guarantee reversal of provider work or cost already incurred.

### Export a report

1. Open **Executive report**. Check the selected version, client name and accent.
2. Select **Download all 7 · ZIP** for the full pack. For a subset, open
   **Choose ZIP files**, tick the deliverables you need and use the ZIP button.
   For a single document, select **Deliverable** and use the versioned download button.
3. Extract the ZIP and check the draft or final status on the files before
   distributing them. Each file in one ZIP uses the same version. If the report
   changed while you were reviewing it, refresh and check the new version first.

The separate **Export report** print option opens the browser print window.
Check the preview before printing or saving a PDF.

## 17. Manage members and invitations

Owners and Admins can manage access.

Open **Workspace admin**, then select **Access**.

### Invite a member

1. Enter the person's work email address.
2. Choose a starting role.
3. Select **Create invitation**.
4. Send the copied invitation link to the intended person using an approved
   communication channel.

The pending invitation list shows the email, role, inviter and expiry date.

### Change a member's role

1. Find the member.
2. Select the new role from the role list.
3. Check the confirmation message.

Give each person the lowest level of access they need.

### Remove a member

1. Find the member.
2. Select the remove icon.
3. Read the confirmation message.
4. Confirm the removal.

An Admin cannot remove an Owner. The final Owner cannot be removed.

## 18. Manage integrations

Owners and Admins can enable or disable workspace integrations.

Open **Workspace admin**, then select **Integrations**.

The OpenRouter section shows:

- whether it is enabled for the workspace;
- the primary model;
- any fallback model route;
- whether the server secret is available.

### Enable OpenRouter

1. Confirm that **Runtime secret** says the secret is present and redacted.
2. Select **Enable for workspace**.
3. Return to a shared assessment to use the evidence advisor.

### Disable OpenRouter

Select **Disable for workspace**.

Disabling it stops new advisor and report-generation requests for that
workspace. Existing shared records and reports remain available.

API keys are not shown in the browser and are not stored in the organisation
database.

## 19. Good assessment practice

### Write evidence clearly

A useful evidence note states:

- what was observed;
- who supplied it;
- when it was supplied;
- what document or system supports it;
- whether it has been confirmed.

Example:

> Finance manager confirmed on 2 September that approximately 18% of invoices
> require manual exception handling. Source: August exception report.

Avoid notes such as "Finance is inefficient." They are too vague to support a
decision.

### Separate facts, assumptions and estimates

- A **fact** has been observed or confirmed.
- An **assumption** is believed to be true but still needs checking.
- An **estimate** is a calculated or modelled value.
- A **benchmark** comes from a comparison source and may not match the
  organisation.
- An **AI suggestion** is a proposal that still needs human review.

### Record no-opportunity decisions

It is valid to conclude that an activity should not use AI or automation.
Record the reason so the team does not repeat the same investigation later.

## 20. Common problems

### The application server is unavailable

Select **Retry**. If the warning remains, contact the system administrator. The
API or database may not be running.

### I cannot create or edit something

Check your role under **Workspace admin -> Access**. Viewers are read-only, and
Participants have limited contribution permissions.

### My invitation does not work

Check that:

- the link is less than seven days old;
- you used the exact invited email address;
- the invitation has not already been accepted.

Ask an Owner or Admin to create a new invitation if it has expired.

### Latitude says the item changed elsewhere

Another user saved a newer version.

1. Refresh the page or workspace.
2. Review the other person's change.
3. Reapply your change if it is still needed.

Do not overwrite the newer work without checking it.

### The evidence advisor is disabled

Ask an Owner or Admin to check **Workspace admin -> Integrations**. OpenRouter
must be available on the server and enabled for the workspace.

### The advisor or report takes time to respond

The service may try a fallback model if the primary model is unavailable. Wait
for the request to finish. If an error appears, keep your question or report
focus, then try again later.

### A report contains an unexpected statement

Do not finalise it.

1. Check the supporting evidence.
2. Record the problem in the Evidence & decisions log.
3. Correct or add the missing evidence.
4. Generate a new draft.

## 21. Quick reference

| I want to... | Go to... |
| --- | --- |
| Create or select an assessment | **Client portfolio** |
| Review functions and processes | **Process** or **Workspace admin -> Knowledge** |
| Add evidence or a decision | **Assessment -> Evidence & decisions** |
| Ask an evidence question | **Assessment -> Evidence advisor** |
| Review shortlisted opportunities | **Opportunities** |
| Review value readiness | **Value** |
| Review a working delivery sequence | **Roadmap** |
| Generate or export a report | **Executive report** |
| Edit functions, roles, processes or activities | **Workspace admin -> Knowledge** |
| Invite a user or change a role | **Workspace admin -> Access** |
| Enable OpenRouter | **Workspace admin -> Integrations** |
| Leave the application | Select the sign-out icon beside your profile |

## 22. Final reminder

Latitude supports decisions; it does not replace accountable human judgement.

Before approving an opportunity or report:

- confirm the evidence;
- make assumptions visible;
- check value and risk;
- name an accountable owner;
- record unresolved questions;
- make sure a person approves the final decision.

### Decision pack and readiness

The Decision Room and Executive report show derived readiness gates. They are recalculated from persisted discovery selections, complete opportunity records, directly source-linked confirmed evidence, quantified low/base/high value ranges (including formula, source and assumptions), complete Microsoft pathways, and dated roadmap ownership. Do not type over them; improve the underlying record instead.

Use **Draft opportunity packs** for review-only suggestions, or promote several shortlisted use cases with the bulk action when shared defaults are safe. Bulk promotion creates unvalidated records only. Governance records explicit **Approve**, **Validate**, **Defer**, and **Reject** decisions; approval is blocked until every readiness gate passes. The decision pack copies recorded low/base/high outcome and investment ranges, and leaves unknown owners, dates, values, and controls explicit for human follow-up. Register sources and select them on validation records for direct linkage.

Reports are snapshots. Review source freshness, not just the assessment/profile
version. Changed evidence, numeric inputs, cases or delivery records can invalidate
dependent sections. Resolve stale inputs before publication; historical final
snapshots remain unchanged.

### The completion cockpit

Below the readiness gates, the Decision Room shows a **Completion cockpit**: how
many gates have passed, a list of suggested next actions in priority order, how
many preparation tasks and decision asks are still open (and how many are
overdue), and an overall effort-remaining label. Every line is derived from the
same persisted gates, tasks and asks. The effort label is a prioritisation aid,
not measured consultant time. Use it as one place to check what is left before a
governance decision, instead of re-reading every panel in turn.

Open the affected case or task and remedy its underlying blocker. Closing a task
or recording an ask outcome does not itself confirm evidence or satisfy readiness.
Select a governance target deliberately and inspect its current gates before
submitting the case-specific rationale.

### Compose the roadmap and decision asks together

Prepare the roadmap, pilot, control and decision-ask proposals from the cases
selected for review. Inspect the preview before applying; checking records only
after creation is not review. Confirm owners, dates, dependencies, capacity and
measurement definitions. Unknown assignments stay unassigned and proposed measures
remain targets until supported by observed evidence.
