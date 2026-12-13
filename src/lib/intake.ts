/// <reference types="vite/client" />

const textExtensions = ['txt', 'md', 'csv', 'tsv', 'vtt', 'srt']
const recordings = ['mp4', 'webm', 'mp3', 'm4a', 'wav', 'ogg']
export const INTAKE_ACCEPT = [...textExtensions, 'eml', 'docx', 'xlsx', 'pdf', ...recordings]
  .map((ext) => '.' + ext)
  .join(',')

export type IntakeSection = {
  sourceTitle: string
  sourceType: 'email' | 'teams_transcript' | 'document' | 'workshop'
  contributor: string
  sourceDate: string
  notes: string
  fileName: string
  hash: string
  part: number
  parts: number
}

type Decoded = Pick<IntakeSection, 'sourceTitle' | 'sourceType' | 'contributor' | 'sourceDate' | 'notes'>
type Options = { transcribe?: (file: File) => Promise<string> }
type Result = { sections: IntakeSection[]; duplicates: string[]; errors: string[] }
const maxChars = 1_000_000
const extension = (file: File) => file.name.split('.').pop()?.toLowerCase() ?? ''
const stem = (file: File) => file.name.toLowerCase().replace(/\.[^.]+$/, '')

/** Prefer original paragraph and line boundaries. Leave room for the API's minimum-length final part. */
export function splitEvidenceText(text: string): string[] {
  const parts: string[] = []
  let rest = text.trim()
  while (rest.length > 19_000) {
    const limit = Math.min(19_000, rest.length - 40)
    const split = ['\n\n', '\n', '. ', ' ']
      .map((separator) => rest.lastIndexOf(separator, limit - separator.length) + separator.length)
      .find((index) => index >= 11_000)
    let end = split ?? limit
    if (/[\uD800-\uDBFF]/.test(rest[end - 1])) end--
    if (rest.slice(end).trim().length < 20) end = Math.max(1, rest.slice(0, end).trimEnd().length - 40)
    if (/[\uD800-\uDBFF]/.test(rest[end - 1])) end--
    const part = rest.slice(0, end).trim()
    if (part) parts.push(part)
    rest = rest.slice(end).trimStart()
  }
  if (rest) parts.push(rest)
  return parts
}

async function digest(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function htmlText(html: string) {
  // Parse as inert tokens. Email tracking images, styles and links never reach the DOM.
  const { Parser } = await import('htmlparser2')
  const hidden = new Set(['style', 'script', 'head', 'template'])
  let ignored = 0
  const out: string[] = []
  const parser = new Parser({
    onopentag(name) {
      if (hidden.has(name)) ignored++
      if (!ignored && name === 'br') out.push('\n')
    },
    ontext(text) {
      if (!ignored) out.push(text)
    },
    onclosetag(name) {
      if (hidden.has(name)) ignored = Math.max(0, ignored - 1)
      if (!ignored && /^(p|div|li|tr|blockquote|h[1-6])$/.test(name)) out.push('\n')
      if (!ignored && /^(td|th)$/.test(name)) out.push('\t')
    },
  })
  parser.end(html)
  return out.join('').trim()
}

async function emailBody(file: File): Promise<Decoded> {
  const { default: PostalMime } = await import('postal-mime')
  const message = await PostalMime.parse(await file.arrayBuffer(), { maxNestingDepth: 32, maxPartCount: 250 })
  const from = message.from ?? message.sender
  const address = from?.address && from.name ? '<' + from.address + '>' : from?.address
  return {
    sourceType: 'email',
    sourceTitle: message.subject?.trim() || file.name,
    contributor: [from?.name, address].filter(Boolean).join(' '),
    sourceDate: message.date?.match(/^\d{4}-\d{2}-\d{2}T/)?.[0].slice(0, 10) ?? '',
    notes: message.text?.trim() || (await htmlText(message.html ?? '')),
  }
}

async function loadPdfReader() {
  // Only Vite's browser build needs a worker URL. Node needs PDF.js's legacy DOM polyfills.
  if (import.meta.env?.SSR === false) {
    const [{ GlobalWorkerOptions, getDocument }, { default: worker }] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ])
    GlobalWorkerOptions.workerSrc = worker
    return getDocument
  }
  return (await import('pdfjs-dist/legacy/build/pdf.mjs')).getDocument
}

async function pdfText(file: File): Promise<string> {
  const getDocument = await loadPdfReader()
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    useWorkerFetch: false,
    useWasm: false,
    useSystemFonts: true,
    disableFontFace: true,
    stopAtErrors: true,
  })
  try {
    const doc = await task.promise
    if (doc.numPages > 400) throw new Error('Split the PDF into documents of at most 400 pages.')
    let text = ''
    const empty: number[] = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      const lines = content.items
        .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : ''))
        .join('')
        .trim()
      if (!lines) empty.push(i)
      else text += '[Page ' + i + ']\n' + lines + '\n\n'
      page.cleanup()
      if (text.length > maxChars) throw new Error('Split this PDF into smaller documents.')
    }
    if (!text) throw new Error('No readable text. Run text recognition on the PDF before importing.')
    if (empty.length) text += '[Pages without extractable text: ' + empty.join(', ') + ']'
    return text
  } finally {
    await task.destroy()
  }
}

async function decode(file: File, paired: File | undefined, options: Options): Promise<Decoded> {
  const ext = extension(file)
  const result: Decoded = {
    sourceType: 'document',
    sourceTitle: file.name,
    contributor: '',
    sourceDate: '',
    notes: '',
  }
  if (recordings.includes(ext)) {
    if (paired) {
      const transcript = await decode(paired, undefined, options)
      return {
        ...transcript,
        sourceTitle: file.name + ' · ' + paired.name,
        sourceType: transcript.sourceType === 'document' ? 'workshop' : transcript.sourceType,
      }
    }
    if (!options.transcribe)
      throw new Error('Include a .vtt, .srt or .txt transcript with the same base filename.')
    return { ...result, sourceType: 'workshop', notes: await options.transcribe(file) }
  }
  if (file.size > 20 * 1024 * 1024) throw new Error('Split this file into parts of 20 MB or less.')
  if (ext === 'eml') return emailBody(file)
  if (ext === 'pdf') result.notes = await pdfText(file)
  else if (ext === 'docx' || ext === 'xlsx') {
    const { decodeOffice } = await import('./intakeOffice')
    result.notes = decodeOffice(new Uint8Array(await file.arrayBuffer()), ext)
  } else if (textExtensions.includes(ext)) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const encoding =
      bytes[0] === 255 && bytes[1] === 254
        ? 'utf-16le'
        : bytes[0] === 254 && bytes[1] === 255
          ? 'utf-16be'
          : 'utf-8'
    result.notes = new TextDecoder(encoding, { fatal: true }).decode(bytes)
    if (ext === 'vtt' || ext === 'srt') {
      result.sourceType = 'teams_transcript'
      const voices = [...result.notes.matchAll(/<v(?:\.[^\s>]*)?\s+([^>\r\n]+)>/gi)].map((m) => m[1].trim())
      const speakers = [...new Set(voices)].join(', ')
      if (speakers.length <= 240) result.contributor = speakers
    }
  } else throw new Error('Unsupported file format.')
  return result
}

/** Decode locally, keep valid sources when another file fails and suppress exact duplicate sources. */
export async function parseEvidenceFiles(files: File[] | FileList, options: Options = {}): Promise<Result> {
  const batch = Array.from(files)
  const result: Result = { sections: [], duplicates: [], errors: [] }
  const seen = new Set<string>()
  const pairs = new Map<File, File>()
  for (const file of batch.filter((f) => recordings.includes(extension(f)))) {
    const paired = batch.find((f) => stem(file) === stem(f) && ['txt', 'srt', 'vtt'].includes(extension(f)))
    if (paired) pairs.set(file, paired)
  }
  const paired = new Set(pairs.values())
  for (const file of batch) {
    if (paired.has(file)) continue
    try {
      const decoded = await decode(file, pairs.get(file), options)
      const text = decoded.notes.replace(/\r\n?/g, '\n').trim()
      if (text.includes('\0')) throw new Error('Binary content detected. Export the text as UTF-8.')
      if (text.length < 20) throw new Error('Supply at least 20 characters of readable evidence.')
      if (text.length > maxChars)
        throw new Error('Split this source into parts of one million characters or less.')
      const fingerprint = await digest(
        JSON.stringify([decoded.sourceType, decoded.contributor, decoded.sourceDate, text]),
      )
      if (seen.has(fingerprint)) {
        result.duplicates.push(file.name)
        continue
      }
      const chunks = splitEvidenceText(text)
      const sections = await Promise.all(
        chunks.map(async (notes, index) => {
          if (notes.length < 20)
            throw new Error('A section is too short. Remove excess blank space and retry.')
          const suffix = chunks.length > 1 ? ' [' + (index + 1) + '/' + chunks.length + ']' : ''
          return {
            ...decoded,
            notes,
            fileName: file.name,
            part: index + 1,
            parts: chunks.length,
            sourceTitle: decoded.sourceTitle.slice(0, 240 - suffix.length) + suffix,
            contributor: decoded.contributor.slice(0, 240),
            hash: await digest(fingerprint + ':' + index),
          }
        }),
      )
      result.sections.push(...sections)
      seen.add(fingerprint)
    } catch (error) {
      result.errors.push(
        file.name + ' — ' + (error instanceof Error ? error.message : 'Unable to read this file.'),
      )
    }
  }
  return result
}
