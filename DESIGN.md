---
name: Latitude
description: A survey-atlas interface that turns operating evidence into executive decisions.
colors:
  blueprint-ink: "#10283b"
  survey-ink: "#182b3d"
  ink-soft: "#526675"
  ink-faint: "#788994"
  validation-teal: "#177369"
  validation-teal-deep: "#0e5b54"
  validation-teal-soft: "#d8eae5"
  value-ochre: "#cb8b2c"
  value-ochre-soft: "#f2e3c4"
  alert-red: "#a3493f"
  alert-red-soft: "#f2dfdc"
  roadmap-blue: "#315d79"
  mineral-paper: "#f6f7f3"
  mineral-paper-blue: "#edf2f1"
  mineral-paper-deep: "#e2e9e8"
  coordinate-line: "#c9d3d2"
  coordinate-line-strong: "#a8b7b6"
typography:
  display:
    fontFamily: "Aptos, Segoe UI Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(42px, 5vw, 66px)"
    fontWeight: 700
    lineHeight: 0.99
    letterSpacing: "-0.045em"
  headline:
    fontFamily: "Aptos, Segoe UI Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(25px, 2.3vw, 34px)"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Aptos, Segoe UI Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Aptos, Segoe UI Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "normal"
  label:
    fontFamily: "Aptos, Segoe UI Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "9px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.1em"
  coordinate:
    fontFamily: "ui-monospace, monospace"
    fontSize: "8px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0.1em"
rounded:
  stamp: "2px"
  control: "3px"
  navigation: "4px"
  circular: "50%"
spacing:
  hairline: "4px"
  compact: "8px"
  base: "12px"
  panel: "18px"
  section: "24px"
  page: "34px"
components:
  button-primary:
    backgroundColor: "{colors.validation-teal-deep}"
    textColor: "#ffffff"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 15px"
    height: "38px"
  button-primary-hover:
    backgroundColor: "#0a4d47"
    textColor: "#ffffff"
  button-secondary:
    backgroundColor: "#f8faf7"
    textColor: "#304956"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 15px"
    height: "38px"
  search-field:
    backgroundColor: "{colors.mineral-paper-blue}"
    textColor: "{colors.survey-ink}"
    rounded: "{rounded.navigation}"
    padding: "0 11px"
    height: "37px"
  survey-panel:
    backgroundColor: "{colors.mineral-paper}"
    textColor: "{colors.survey-ink}"
    rounded: "{rounded.stamp}"
    padding: "18px"
  status-chip:
    backgroundColor: "{colors.validation-teal-soft}"
    textColor: "{colors.validation-teal-deep}"
    rounded: "{rounded.stamp}"
    padding: "3px 6px"
---

# Design System: Latitude

## Overview

**Creative North Star: "The Operating Model Survey Atlas"**

Latitude treats an organisation as surveyed terrain. Cool mineral sheets, blueprint ink, fine coordinate rules, registration marks, plotted nodes, and clipped layers make evidence feel inspected rather than merely displayed. Teal records validation; ochre traces value and unresolved evidence. The visual language is precise, compact, and consultative.

This is an operating instrument, not a generic SaaS card grid. Dense information is organised as maps, ledgers, registers, rails, and report sheets. The recurring signature is a faint measured grid carrying stronger lines, plotted states, and sparse contour marks. Motion is restrained to state changes, drawer movement, map breathing, and short confirmations.

**Key Characteristics:**
- Mineral paper surfaces against deep blueprint framing.
- Compact, evidence-dense typography with mono coordinates and revision marks.
- Teal validation, ochre value contours, and red reserved for exceptions.
- Hairline borders, clipped layers, square stamps, circular plotted markers.
- Survey grids and ledgers that preserve the trail from evidence to recommendation.

## Colors

The palette uses deep blue ink and cool paper as its field, with sparse functional marks rather than broad decorative colour.

### Primary
- **Validation Teal:** Records confirmed evidence, active routes, progress, focus, and primary actions.
- **Deep Validation Teal:** Carries high-emphasis actions and compact dark controls.
- **Soft Validation Wash:** Marks resolved, selected, and validated regions without overpowering content.

### Secondary
- **Value Ochre:** Draws value contours, active assessment position, and evidence needing review.
- **Soft Value Wash:** Supports assumptions, synthetic-data stamps, and the halo around an active step.

### Tertiary
- **Alert Red:** Reserved for urgent exceptions and notification points.
- **Roadmap Blue:** Distinguishes strategic roadmap state from validation and value.

### Neutral
- **Blueprint Ink:** Frames the application, summary bands, and report covers.
- **Survey Ink:** Sets primary copy and diagram labels.
- **Soft and Faint Ink:** Carry secondary copy, metadata, and coordinates.
- **Mineral Papers:** Layer the workspace with warm-white, cool-blue, and recessed sheets.
- **Coordinate Lines:** Separate ledger rows and define measured boundaries.

### Named Rules
**The Mark, Not Flood Rule.** Teal, ochre, red, and roadmap blue behave as plotted annotations; blueprint and mineral paper own the large surfaces.

**The Evidence Semantics Rule.** Teal means validated, ochre means value or review, and red means exception; never swap these meanings for decoration.

## Typography

**Display Font:** Aptos, with Segoe UI Variable, Segoe UI, system UI, and sans-serif fallbacks.
**Body Font:** The same humanist system stack.
**Label/Mono Font:** UI monospace for coordinates, revisions, scales, and report folios.

**Character:** A single restrained sans-serif family keeps the instrument credible and legible. Scale, weight, tracking, case, and mono notation create hierarchy rather than a decorative font pairing.

### Hierarchy
- **Display** (700, fluid 42–66px, 0.99): Executive report cover statements only.
- **Headline** (700, fluid 25–34px, 1.08): Page-level decisions and workspace titles.
- **Title** (700, 13px, 1.35): Panel headings and named findings.
- **Body** (400, 12px, 1.55): Explanations, prompts, and operating context; report leads expand to 13px and remain under 73 characters.
- **Label** (700, 9px, 0.1em, uppercase): Categories, metrics, stages, and navigation group labels.
- **Coordinate** (400, 8px, 0.1em): Codes, scales, revisions, dates, and survey metadata.

### Named Rules
**The Instrument Hierarchy Rule.** Use one family; create authority with scale and compression, then use uppercase mono notation only for measured metadata.

## Layout

Desktop uses a fixed 244px survey-instrument rail and a sticky 74px utility bar. Content is centred to a 1520px maximum with 34px page gutters. Workspace composition is asymmetric: broad evidence fields pair with narrower decision or advisor rails, while 18px gaps preserve density without merging layers.

Secure access uses a separate two-field dossier: a blueprint briefing field carries the product promise, five-stage method, and trust evidence, while a mineral survey field holds one focused account sheet. On narrower viewports the fields stack in that order so context precedes credentials. Shared PostgreSQL records appear as a compact register above the synthetic client atlas; the spatial boundary makes the data source unmistakable before any action is taken.

At 1260px the rail and three-column assessment tighten. At 1080px the rail becomes an off-canvas drawer and complex workspaces collapse. At 780px page gutters become 15px, headings stack, summary bands become two columns, and indexes or ledgers scroll horizontally where preserving the model is safer than crushing it. At 480px secondary labels disappear before core decisions do. The report has a dedicated print layout with navigation removed and each section page-broken.

**The Preserve the Model Rule.** Collapse surrounding rails first; keep process routes, roadmaps, and ledgers structurally intact through deliberate horizontal scrolling.

**The Eastern Decision Rule.** On wide operating views, the evidence field takes priority and the next decision occupies a narrower adjacent rail.

## Elevation & Depth

The system is flat by default and layers depth through paper tone, hairline boundaries, inset grids, and small offset “paper” shadows. Conventional ambient lift is reserved for major workspaces, floating confirmation, and the primary action.

### Shadow Vocabulary
- **Workspace lift** (`0 12px 34px rgba(24, 43, 61, 0.09), 0 2px 5px rgba(24, 43, 61, 0.07)`): Large staged workspaces.
- **Panel haze** (`0 4px 15px rgba(26, 49, 63, 0.045)`): Quiet separation for primary sheets.
- **Clipped-paper offset** (`3px 4px 0 rgba(31, 68, 77, 0.07)`): Map nodes, findings, and initiatives.
- **Report lift** (`0 17px 40px rgba(24, 43, 61, 0.14)`): The report document against the application canvas.

### Named Rules
**The Paper Before Shadow Rule.** Establish depth with tone, border, and overlap; add shadow only when a sheet must detach from its field.

## Shapes

Containers are square or nearly square. Stamps and plotted cards use 2px corners; controls use 3–4px corners; circles are reserved for people, step markers, status points, and geographic-style pins. Dashed rules, cropped borders, crosshairs, and fine grids supply survey geometry without ornamental rounding.

**The Plotted Circle Rule.** A circle must encode a point, person, progress, or measured zone; it is not a generic container shape.

## Components

### Buttons
- **Shape:** Compact rectangular controls with 3px corners and a 38px minimum height.
- **Primary:** Deep teal, white, 15px horizontal padding, and a small structural shadow.
- **Hover / Focus:** Primary darkens; all controls receive a 3px translucent teal focus outline with 2px offset.
- **Secondary / Ghost:** Mineral white with a coordinate-line border, or borderless teal text for low-emphasis routes.

### Chips
- **Style:** Tiny square stamps with 2px corners, compact padding, and uppercase or mono notation.
- **State:** Soft teal indicates validated/selected; soft ochre indicates review/value; soft red indicates risk.

### Cards / Containers
- **Corner Style:** Square sheets; 0–2px radius.
- **Background:** Mineral paper over a cool mineral canvas.
- **Shadow Strategy:** Flat at rest, panel haze for major sheets, clipped-paper offset for plotted objects.
- **Border:** A 1px coordinate line is the default separator.
- **Internal Padding:** 12–18px for operating panels; 34px page gutters on desktop.

### Inputs / Fields
- **Style:** Cool paper or white fill, 1px border, and 0–4px corners.
- **Focus:** White fill, teal border, and a restrained translucent teal halo.
- **Disabled:** Preserve shape and reduce opacity rather than changing semantics.

### Navigation
- **Style:** Deep blueprint fixed rail with compact pale labels. Hover introduces a faint teal wash; active state adds both the wash and a 2px teal registration line. Below 1080px it becomes a modal drawer with a dark scrim.

### Operating Map
Faint 18–24px grids, dashed ochre contours, registration crosses, connecting routes, and offset map nodes turn functions into inspectable terrain. Nodes move only 2px on hover; value zones breathe slowly and stop under reduced-motion preferences.

### Assessment Rail
Seven connected circular markers retain the methodology sequence. Completed steps are teal, the current step is ochre with a soft halo, and future steps remain paper with coordinate-line borders.

### Secure Access Dossier
The authentication surface is a deliberate threshold into the operating instrument rather than a generic centred login card. A deep blueprint field uses a single ochre contour and measured five-stage baseline; the adjoining mineral field contains one bordered account sheet with sign-in and workspace-creation modes. Loading, unavailable, invitation, and credential errors remain in the same composition so system state never causes a visual reset.

### Shared Workspace Register
Authenticated records use an outlined register with a teal live mark, organisation identity, explicit record count, and horizontally structured assessment strips. Creation expands inside the register instead of opening an unrelated modal. Shared production records and synthetic demonstration records must always carry separate labels, containers, and persistence language.

## Do's and Don'ts

### Do:
- **Do** stage complex work as maps, ledgers, rails, and survey sheets.
- **Do** preserve colour semantics from activity evidence through roadmap and report.
- **Do** use grids, registration marks, coordinates, and clipped-paper offsets as quiet recurring evidence.
- **Do** retain visible focus, reduced-motion handling, and print-specific report behaviour.
- **Do** identify the persistence boundary before showing shared and synthetic records together.

### Don't:
- **Don't** replace the surveyed landscape with interchangeable rounded card grids.
- **Don't** use accent colours as broad decorative fills or change their evidence meaning.
- **Don't** round sheets, tables, controls, and plotted markers into one undifferentiated silhouette.
- **Don't** collapse dense operating models until their relationships become unreadable.
- **Don't** style synthetic demonstration data as if it were an organisation-owned production record.
