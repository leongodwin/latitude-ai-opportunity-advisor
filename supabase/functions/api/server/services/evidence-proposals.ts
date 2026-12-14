import type { AcceleratorProposalInput } from './accelerators.ts'

export interface EvidenceProposalTarget {
  targetType: 'process' | 'activity' | 'opportunity'
  targetId: string
  title: string
}

export interface EvidenceProposalExistingRecord {
  id: string
  targetType: 'process' | 'activity' | 'opportunity'
  targetId: string
  response: string
  outcome: string
  status: string
}

export interface EvidenceSuggestion {
  targetType: 'process' | 'activity' | 'opportunity'
  targetName: string
  sourceQuote: string
  sourceOffsetStart?: number
  sourceOffsetEnd?: number
  chunkIndex?: number
  response: string
  question?: string
  confidence: 'low' | 'medium' | 'high'
  rationale?: string
}

const positiveSignals = ['yes', 'does', 'has', 'uses', 'approved', 'confirm', 'confirmed', 'automated', 'standard']
const negativeSignals = ['no', 'not', 'never', 'manual', 'spreadsheet', 'missing', 'without', 'lack', 'lacks']

function splitPassages(notes: string) {
  const passages: Array<{ text: string; start: number; end: number; chunkIndex: number }> = []
  const matcher = /[^.!?\r\n]+[.!?]?/g
  let match: RegExpExecArray | null
  while ((match = matcher.exec(notes))) {
    const text = match[0].trim().replace(/^[-*•]\s*/, '')
    if (text.length >= 12 && !text.endsWith('?') && !/^Question\s*[—:]/i.test(text)) {
      passages.push({
        text,
        start: match.index,
        end: match.index + match[0].length,
        chunkIndex: passages.length,
      })
    }
  }
  return passages.slice(0, 80)
}

function words(text: string) {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 4)
}

function scoreTarget(passage: string, target: EvidenceProposalTarget) {
  const lowerPassage = passage.toLowerCase()
  const lowerTitle = target.title.toLowerCase()
  if (lowerPassage.includes(lowerTitle)) return 100
  const targetWords = new Set(words(lowerTitle))
  return words(lowerPassage).filter((word) => targetWords.has(word)).length
}

function findTarget(
  targetName: string,
  targetType: EvidenceSuggestion['targetType'],
  targets: EvidenceProposalTarget[],
) {
  const exact = targets.find((target) =>
    target.targetType === targetType
    && target.title.trim().toLowerCase() === targetName.trim().toLowerCase(),
  )
  if (exact) return exact
  const scored = targets
    .filter((target) => target.targetType === targetType)
    .map((target) => ({ target, score: scoreTarget(targetName, target) }))
    .sort((left, right) => right.score - left.score)
  return scored[0]?.score ? scored[0].target : null
}

function targetQuestion(target: EvidenceProposalTarget) {
  if (target.targetType === 'opportunity') {
    return `What evidence from the workshop supports or challenges "${target.title}"?`
  }
  return `What did the workshop notes confirm about "${target.title}"?`
}

function polarity(text: string) {
  const lower = text.toLowerCase()
  const positive = positiveSignals.some((signal) => lower.includes(signal))
  const negative = negativeSignals.some((signal) => lower.includes(signal))
  return { positive, negative }
}

function extractNumbers(text: string) {
  return (text.match(/\b\d+(?:[.,]\d+)?\b/g) ?? []).map((value) => value.replace(/,/g, ''))
}

export function detectEvidenceConflicts(
  passage: string,
  records: EvidenceProposalExistingRecord[],
) {
  const incomingPolarity = polarity(passage)
  const incomingNumbers = extractNumbers(passage)
  return records.flatMap((record) => {
    const currentPolarity = polarity(record.response)
    const currentNumbers = extractNumbers(record.response)
    const polarityConflict =
      (incomingPolarity.positive && currentPolarity.negative)
      || (incomingPolarity.negative && currentPolarity.positive)
    const numberConflict =
      incomingNumbers.length > 0
      && currentNumbers.length > 0
      && incomingNumbers.some((value) => !currentNumbers.includes(value))
    if (!polarityConflict && !numberConflict) return []
    return [{
      validationId: record.id,
      reason: polarityConflict
        ? 'This passage appears to contradict an already validated or confirmed record.'
        : 'This passage cites a different numeric claim than an already validated or confirmed record.',
      existingResponse: record.response,
      existingOutcome: record.outcome,
      incomingNumbers,
      existingNumbers: currentNumbers,
      permittedDecisions: ['keep_existing', 'supersede', 'competing', 'split'],
    }]
  })
}

export function buildDeterministicEvidenceSuggestions(args: {
  notes: string
  targets: EvidenceProposalTarget[]
}) {
  const passages = splitPassages(args.notes)
  return passages.flatMap((passage) => {
    const matches = args.targets
      .map((target) => ({ target, score: scoreTarget(passage.text, target) }))
      .filter((item) => item.score > 0)
      .sort((left, right) => right.score - left.score)
    const best = matches[0]
    if (!best) return []
    const second = matches[1]
    if (best.score < 2 && best.score < 100) return []
    if (second && second.score === best.score && best.score < 100) return []
    return [{
      targetType: best.target.targetType,
      targetName: best.target.title,
      sourceQuote: passage.text.slice(0, 1000),
      sourceOffsetStart: passage.start,
      sourceOffsetEnd: passage.end,
      chunkIndex: passage.chunkIndex,
      response: passage.text,
      question: targetQuestion(best.target),
      confidence: best.score >= 100 ? 'high' : best.score >= 2 ? 'medium' : 'low',
      rationale: best.score >= 100
        ? 'Matched an explicit assessment record name in the workshop passage.'
        : 'Matched distinctive terms in the workshop passage; review before linking.',
    } satisfies EvidenceSuggestion]
  })
}

export function buildEvidenceProposalItems(args: {
  suggestions: EvidenceSuggestion[]
  targets: EvidenceProposalTarget[]
  existingRecords: EvidenceProposalExistingRecord[]
  sourceReference: string
  sourceArtifactId?: string | null
  observedOn?: string | null
  sourceText?: string
  evidenceType?: 'document' | 'interview' | 'workshop'
  generationMode?: 'ai_assisted' | 'deterministic_fallback'
}) {
  const proposals: AcceleratorProposalInput[] = []
  const seen = new Set<string>()
  for (const suggestion of args.suggestions) {
    // Generated quotes must occur in the captured source. Offsets are computed locally.
    if (args.sourceText !== undefined) {
      const start = args.sourceText.indexOf(suggestion.sourceQuote)
      if (!suggestion.sourceQuote.trim() || start < 0) continue
      suggestion.sourceOffsetStart = start
      suggestion.sourceOffsetEnd = start + suggestion.sourceQuote.length
    }
    const target = findTarget(suggestion.targetName, suggestion.targetType, args.targets)
    if (!target) continue
    const itemKey = `evidence:${target.targetType}:${target.targetId}:${suggestion.sourceQuote.slice(0, 80).toLowerCase()}`
    if (seen.has(itemKey)) continue
    seen.add(itemKey)
    const conflicts = detectEvidenceConflicts(
      suggestion.response,
      args.existingRecords.filter((record) =>
        record.targetType === target.targetType && record.targetId === target.targetId,
      ),
    )
    proposals.push({
      kind: 'evidence_link',
      itemKey,
      title: `Link source evidence to ${target.title}`,
      summary: suggestion.rationale || 'Review this linked evidence before it becomes part of the shared record.',
      targetType: 'validation',
      operation: 'create',
      proposedChanges: {
        subjectType: target.targetType,
        knowledgeItemId: target.targetType === 'opportunity' ? null : target.targetId,
        opportunityId: target.targetType === 'opportunity' ? target.targetId : null,
        question: suggestion.question || targetQuestion(target),
        response: suggestion.response,
        outcome: 'review',
        evidenceType: args.evidenceType ?? 'workshop',
        sourceReference: args.sourceReference,
        sourceArtifactId: args.sourceArtifactId ?? null,
        sourceExcerpt: suggestion.sourceQuote,
        sourceOffsetStart: suggestion.sourceOffsetStart ?? null,
        sourceOffsetEnd: suggestion.sourceOffsetEnd ?? null,
        chunkIndex: suggestion.chunkIndex ?? null,
        confidence: suggestion.confidence,
        provenance: 'ai_assisted',
        status: 'open',
        observedOn: args.observedOn ?? null,
        conflictDecision: conflicts.length ? 'keep_existing' : null,
      },
      conflicts,
      metadata: {
        linkedTargetTitle: target.title,
        sourceQuote: suggestion.sourceQuote,
        sourceOffsetStart: suggestion.sourceOffsetStart ?? null,
        sourceOffsetEnd: suggestion.sourceOffsetEnd ?? null,
        chunkIndex: suggestion.chunkIndex ?? null,
        completionFeedback: {
          processedPassageLimit: args.generationMode === 'ai_assisted' ? null : 80,
          generationMode: args.generationMode ?? 'deterministic_fallback',
          sourceQuoteVerified: args.sourceText !== undefined,
        },
      },
      group: {
        key: `source:${args.sourceArtifactId ?? args.sourceReference}`,
        role: 'evidence',
        strategy: 'ordered_atomic',
        companionKey: itemKey,
      },
      fields: [
        {
          fieldPath: 'response',
          proposedValue: suggestion.response,
          confidence: suggestion.confidence,
          sourceArtifactId: args.sourceArtifactId ?? null,
          sourceQuote: suggestion.sourceQuote,
          provenance: {
            targetType: target.targetType,
            targetId: target.targetId,
            sourceOffsetStart: suggestion.sourceOffsetStart ?? null,
            sourceOffsetEnd: suggestion.sourceOffsetEnd ?? null,
            chunkIndex: suggestion.chunkIndex ?? null,
          },
        },
      ],
    })
  }
  return proposals
}
