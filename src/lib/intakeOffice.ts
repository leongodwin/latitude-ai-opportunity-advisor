import { unzipSync } from 'fflate'
import { SaxesParser } from 'saxes'

type Attributes = Record<string, string>
type Visitor = {
  start?: (name: string, attributes: Attributes) => void
  text?: (value: string) => void
  end?: (name: string) => void
}

function visit(data: Uint8Array, visitor: Visitor) {
  const parser = new SaxesParser({ xmlns: false })
  const local = (name: string) => name.slice(name.lastIndexOf(':') + 1)
  parser.on('doctype', () => {
    throw new Error('Unsupported document type declaration.')
  })
  parser.on('opentag', (tag) => visitor.start?.(local(tag.name), tag.attributes))
  parser.on('text', (text) => visitor.text?.(text))
  parser.on('cdata', (text) => visitor.text?.(text))
  parser.on('closetag', (tag) => visitor.end?.(local(tag.name)))
  parser.write(new TextDecoder('utf-8', { fatal: true }).decode(data)).close()
}

function documentText(data: Uint8Array) {
  if (!data) throw new Error('Missing Word document body.')
  let text = ''
  let reading = false
  let deleted = 0
  visit(data, {
    start(name) {
      if (name === 'del' || name === 'moveFrom') deleted++
      if (deleted) return
      if (name === 't') reading = true
      if (name === 'tab') text += '\t'
      if (name === 'br' || name === 'cr') text += '\n'
    },
    text(value) {
      if (reading && !deleted) text += value
    },
    end(name) {
      if (name === 'del' || name === 'moveFrom') deleted--
      if (name === 't') reading = false
      if (!deleted && name === 'p') text += '\n'
    },
  })
  return text.trim()
}

function readSharedStrings(data?: Uint8Array) {
  const strings: string[] = []
  if (!data) return strings
  let value = ''
  let reading = false
  visit(data, {
    start(name) {
      if (name === 'si') value = ''
      if (name === 't') reading = true
    },
    text(text) {
      if (reading) value += text
    },
    end(name) {
      if (name === 't') reading = false
      if (name === 'si') strings.push(value)
    },
  })
  return strings
}

function workbookText(files: Record<string, Uint8Array>) {
  if (!files['xl/workbook.xml']) throw new Error('Missing Excel workbook.')
  const strings = readSharedStrings(files['xl/sharedStrings.xml'])
  const paths = new Map<string, string>()
  const sheets: Array<{ title: string; path: string }> = []
  if (files['xl/_rels/workbook.xml.rels'])
    visit(files['xl/_rels/workbook.xml.rels'], {
      start(name, attrs) {
        if (name !== 'Relationship' || attrs.TargetMode === 'External') return
        const target = attrs.Target.replace(/^\/?(?:xl\/)?/, 'xl/')
        if (/^xl\/worksheets\/[^/]+\.xml$/.test(target)) paths.set(attrs.Id, target)
      },
    })
  visit(files['xl/workbook.xml'], {
    start(name, attrs) {
      if (name !== 'sheet' || ['hidden', 'veryHidden'].includes(attrs.state)) return
      const path = paths.get(attrs['r:id']) ?? 'xl/worksheets/sheet' + attrs.sheetId + '.xml'
      if (!files[path]) throw new Error('Unable to read sheet ' + attrs.name + '. Export it as CSV.')
      sheets.push({ title: attrs.name, path })
    },
  })
  // Do not execute spreadsheet formulas. Distinguish saved results from explicit inputs.
  let output = ''
  for (const sheet of sheets) {
    let body = ''
    let address = ''
    let type = ''
    let value = ''
    let formula = false
    let active = false
    let hidden = false
    visit(files[sheet.path], {
      start(name, attrs) {
        if (name === 'row') hidden = ['1', 'true'].includes(attrs.hidden)
        if (name === 'c') {
          address = attrs.r || ''
          type = attrs.t
          value = ''
          formula = false
        }
        if (name === 'f') formula = true
        if (name === 'v' || name === 't') active = true
      },
      text(text) {
        if (active) value += text
      },
      end(name) {
        if (name === 'v' || name === 't') active = false
        if (hidden) return
        if (name === 'row' && body.endsWith('\t')) body += '\n'
        if (name !== 'c' || (!value && !formula)) return
        if (type === 's' && value) {
          const shared = strings[Number(value)]
          if (shared === undefined) throw new Error('Missing Excel string at ' + address)
          value = shared
        }
        if (type === 'b' && value) value = value === '1' ? 'TRUE' : 'FALSE'
        if (formula) value = value ? value + ' (saved formula result)' : '[formula result unavailable]'
        body += (address ? address + ' = ' : '') + value + '\t'
        if (body.length + output.length > 1_000_000)
          throw new Error('Split this spreadsheet into smaller documents.')
      },
    })
    if (body) output += '[Sheet: ' + sheet.title + ']\n' + body.trim() + '\n\n'
  }
  return output.trim()
}

export function decodeOffice(bytes: Uint8Array, ext: 'docx' | 'xlsx') {
  let budget = 32 * 1024 * 1024
  const files = unzipSync(bytes, {
    filter(entry) {
      const selected =
        ext === 'docx'
          ? entry.name === 'word/document.xml'
          : /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(
              entry.name,
            )
      if (!selected) return false
      budget -= entry.originalSize
      if (budget < 0) throw new Error('Expanded document exceeds 32 MB. Export a smaller section.')
      return true
    },
  })
  return ext === 'docx' ? documentText(files['word/document.xml']) : workbookText(files)
}
