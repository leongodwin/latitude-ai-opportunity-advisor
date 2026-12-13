/** Use only exact substrings of the linked source. A narrative response is not necessarily a quotation. */
export function locateEvidenceQuote(
  text: string | null | undefined,
  response: string,
  proposed?: string | null,
) {
  if (!text || typeof text !== 'string') return null
  for (const candidate of [response, proposed]) {
    if (typeof candidate !== 'string' || !candidate.trim()) continue
    const offset = text.indexOf(candidate)
    if (offset >= 0) return { text: candidate, offset }
  }
  return null
}

/** Resolve an existing validation link without inventing a destination for an
 * absent or superseded record. */
export function linkedEvidenceReference(records: { id?: string | null }[], id?: string | null) {
  if (!id) return null
  const index = records.findIndex(record => record.id === id)
  return index === -1 ? null : evidenceReference(id, index + 1)
}

/** Number before filtering so a case never points to another case's entry in the appendix. */
export function caseReferences<T extends { id?: string | null; opportunityId?: string | null }>(
  records: T[],
  id?: string | null,
) {
  return records.flatMap((item, index) =>
    id && item.opportunityId === id
      ? [{ item, number: index + 1, reference: evidenceReference(item.id, index + 1) }] : [],
  )
}
/** Permanent validation IDs survive sorting, filtering and report refreshes.
 * Fold every UUID byte into a compact, case-insensitive reference for display.
 * Legacy snapshots without an ID can only be numbered within their own register. */
export function evidenceReference(id: string | null | undefined, number: number) {
  if (!id || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) {
    return 'E' + String(number).padStart(3, '0')
  }
  const hex = id.replaceAll('-', '')
  let hash = 0xcbf29ce484222325n
  for (let i = 0; i < hex.length; i += 2) {
    const byte = BigInt(parseInt(hex.slice(i, i + 2), 16))
    hash = BigInt.asUintN(64, (hash ^ byte) * 0x100000001b3n)
  }
  return 'E-' + BigInt.asUintN(50, hash).toString(32).toUpperCase().padStart(10, '0')
}
