import { Buffer } from 'node:buffer'
import { zipSync } from 'fflate'
import { z } from 'zod'
import { exportFileName, exportFormats, type ExportFormat, type ExportPack } from '../lib/export-pack.ts'

const options = z.object({
  client: z.string().trim().min(1).max(160).optional(),
  accent: z.string().regex(/^#[a-fA-F0-9]{6}$/).default('#086B65'),
  expectedVersion: z.number().int().positive(),
})

export const exportSchema = z.discriminatedUnion('format', [
  options.extend({ format: z.enum(exportFormats) }).strict(),
  options.extend({
    format: z.literal('zip'),
    formats: z.array(z.enum(exportFormats)).min(1).max(exportFormats.length)
      .refine(items => new Set(items).size === items.length, 'Choose each deliverable only once.'),
  }).strict(),
])

async function render(pack: ExportPack, format: ExportFormat): Promise<Buffer> {
  if (format === 'xlsx') return (await import('./pack-xlsx.ts')).buildPackWorkbook(pack)
  if (format === 'pptx' || format === 'appendix') {
    return (await import('./pack-pptx.ts')).buildPackSlides(pack, format === 'pptx' ? 'board' : 'full')
  }
  return (await import('./pack-pdf.ts')).buildPackPdf(pack, format)
}

export async function buildPackExport(pack: ExportPack, input: z.infer<typeof exportSchema>): Promise<Buffer> {
  if (input.format !== 'zip') return render(pack, input.format)

  // Render from the same authorised snapshot, one document at a time to limit
  // peak memory. A failed renderer must never leave a partial archive.
  const files: Record<string, Uint8Array> = {}
  for (const format of input.formats) {
    files[exportFileName(format, pack)] = await render(pack, format)
  }
  // PDF and Office files are already compressed.
  const archive = zipSync(files, { level: 0 })
  return Buffer.from(archive.buffer, archive.byteOffset, archive.byteLength)
}
