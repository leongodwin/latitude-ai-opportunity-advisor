import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { parseEvidenceFiles, splitEvidenceText } from '../../src/lib/intake'
import { MAX_RECORDING_BYTES, transcribeRecording } from './intake-transcribe'

function office(name: string, files: Record<string, string>) {
  return new File(
    [zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])))],
    name,
  )
}

test('local recording transcription rejects remote references, oversized media and missing configuration', async () => {
  const saved = process.env.LATITUDE_WHISPER_MODEL
  try {
    delete process.env.LATITUDE_WHISPER_MODEL
    await assert.rejects(transcribeRecording(Buffer.from('https://invalid.test/recording')), { status: 400 })
    const media = Buffer.alloc(MAX_RECORDING_BYTES + 1)
    media.write('RIFF....WAVE')
    await assert.rejects(transcribeRecording(media), { status: 413 })
    await assert.rejects(transcribeRecording(media.subarray(0, 12)), { status: 503 })
  } finally {
    if (saved === undefined) delete process.env.LATITUDE_WHISPER_MODEL
    else process.env.LATITUDE_WHISPER_MODEL = saved
  }
})

test('intake preserves source names, removes duplicates and isolates corrupt files', async () => {
  const source = 'Function,Incidents\r\nSupport,27\r\nSales,12'
  const { sections, duplicates, errors } = await parseEvidenceFiles([
    new File([source], 'claims.csv'),
    new File(['corrupt'], 'broken.docx'),
    new File([source.replaceAll('\r', '')], 'duplicate.txt'),
    new File(['short'], 'short.md'),
  ])
  assert.deepEqual(duplicates, ['duplicate.txt'])
  assert.equal(errors.length, 2)
  assert.equal(sections.length, 1)
  assert.equal(sections[0].fileName, 'claims.csv')
  assert.equal(sections[0].notes, source.replaceAll('\r', ''))
  assert.match(sections[0].hash, /^[a-f0-9]{64}$/)
})

test('long transcripts keep original voices, timestamps and stable part identities', async () => {
  const cue =
    '00:00:01.000 --> 00:00:05.500\n<v A. Reviewer>Operations use three invoice approval stages.</v>'
  const file = new File(['WEBVTT\n\n' + (cue + '\n\n').repeat(510)], 'session.vtt')
  const { sections, errors } = await parseEvidenceFiles([file, new File([], 'session.mp4')])
  assert.deepEqual(errors, [])
  assert.equal(sections.length, 3)
  assert.equal(sections[0].contributor, 'A. Reviewer')
  assert.equal(sections[0].sourceTitle, 'session.mp4 · session.vtt [1/3]')
  assert.equal(sections[0].sourceType, 'teams_transcript')
  assert.equal(
    sections
      .map((s) => s.notes)
      .join('\n\n')
      .match(/Operations/g)?.length,
    510,
  )
  assert.equal(new Set(sections.map((s) => s.hash)).size, 3)
  assert.ok(sections.every((s) => s.notes.length <= 19_000))
  const unbroken = 'a'.repeat(18_999) + '🌍' + 'b'.repeat(19_060)
  const parts = splitEvidenceText(unbroken)
  assert.equal(parts.join(''), unbroken)
  assert.ok(parts.every((part) => part.length <= 19_000 && part.length >= 20 && !part.endsWith('\ud83c')))
  assert.equal((await parseEvidenceFiles([new File([], 'other.mp3')])).errors.length, 1)
  const optedIn = await parseEvidenceFiles([new File([], 'other.mp3')], { transcribe: async () => cue })
  assert.equal(optedIn.sections[0].notes, cue)
})

test('EML decodes HTML and quoted printable, retaining sender and date without rendering markup', async () => {
  const mail = [
    'From: Helen <helen@example.test>',
    'Subject: =?UTF-8?Q?Case_=C2=A32000?=',
    'Date: Fri, 11 Dec 2026 10:30:00 +0000',
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    '<html><head><style>hidden title</style></head><body><p>Our unit cost is =C2=A310 per case &amp; nominal.</p>',
    '<script>hidden text</script><img src=3D"https://invalid.test/"></body></html>',
  ].join('\r\n')
  const { sections, errors } = await parseEvidenceFiles([new File([mail], 'source.eml')])
  assert.deepEqual(errors, [])
  assert.equal(sections[0].sourceTitle, 'Case £2000')
  assert.equal(sections[0].contributor, 'Helen <helen@example.test>')
  assert.equal(sections[0].sourceDate, '2026-12-11')
  assert.equal(sections[0].notes, 'Our unit cost is £10 per case & nominal.')
})

test('Word extracts visible runs and omits deleted text. Excel identifies sheets, cell addresses and saved formulas', async () => {
  const word = office('report.docx', {
    'word/document.xml':
      '<w:document><w:p><w:r><w:t>We need </w:t></w:r><w:t>help &amp; support.</w:t><w:del><w:t>Deleted!</w:t></w:del></w:p></w:document>',
  })
  const excel = office('baseline.xlsx', {
    'xl/workbook.xml':
      '<workbook><sheets><sheet name="Baseline" sheetId="7" r:id="rId3"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="rId3" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Volume</t></si></sst>',
    'xl/worksheets/sheet1.xml':
      '<worksheet><sheetData><row><c t="s" r="A1"><v>0</v></c><c r="B1"><f>10+15</f><v>25</v></c></row><row><c r="A2" t="inlineStr"><is><t>Unknown</t></is></c><c r="B2"><f>1+1</f></c></row></sheetData></worksheet>',
  })
  const { sections, errors } = await parseEvidenceFiles([word, excel])
  assert.deepEqual(errors, [])
  assert.equal(sections[0].notes, 'We need help & support.')
  assert.match(sections[1].notes, /Sheet: Baseline/)
  assert.match(sections[1].notes, /A1 = Volume\tB1 = 25 \(saved formula result\)/)
  assert.match(sections[1].notes, /A2 = Unknown\tB2 = \[formula result unavailable\]/)
})

test('PDF imports selectable source text with its page number', async () => {
  const stream = 'BT /F1 12 Tf 30 200 Td (We review 500 cases each week.) Tj ET'
  const records = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  let index = 'xref\n0 6\n0000000000 65535 f \n'
  for (const [i, value] of records.entries()) {
    index += String(pdf.length).padStart(10, '0') + ' 00000 n \n'
    pdf += i + 1 + ' 0 obj\n' + value + '\nendobj\n'
  }
  pdf += index + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + pdf.length + '\n%%EOF'
  const { sections, errors } = await parseEvidenceFiles([new File([pdf], 'audit.pdf')])
  assert.deepEqual(errors, [])
  assert.equal(sections[0].notes, '[Page 1]\nWe review 500 cases each week.')
})
