import { Buffer } from 'node:buffer'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { ChartExhibit } from '../lib/chart-contract.ts'
import { effortAxes } from '../lib/effort-chart.ts'
import { radarColours } from '../lib/maturity-charts.ts'
import { confidenceColour, forecastColumns } from './pack-exhibits.ts'
import { compositionColours } from '../lib/composition-chart.ts'

export type ChartSheet = { sheet: number; name: string; chart: ChartExhibit }
const common = 'http://schemas.openxmlformats.org/'
const drawing = common + 'drawingml/2006/'
const rel = common + 'officeDocument/2006/relationships'
const xml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const relationships = (type: string, path: string) =>
  `<Relationships xmlns="${common}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${path}"/></Relationships>`

function source(sheet: ChartSheet, col: number, first: number, last: number, text = false) {
  const tag = text ? 'str' : 'num'
  const name = String.fromCharCode(66 + col)
  const range = `'${sheet.name}'!$${name}$${first + 8}:$${name}$${last + 8}`
  const rows = sheet.chart.rows.slice(first, last + 1)
  return `<c:${tag}Ref><c:f>${range}</c:f><c:${tag}Cache>${text ? '' : '<c:formatCode>General</c:formatCode>'}<c:ptCount val="${rows.length}"/>${rows
    .map((row, i) => (row[col] == null ? '' : `<c:pt idx="${i}"><c:v>${xml(String(row[col]))}</c:v></c:pt>`))
    .join('')}</c:${tag}Cache></c:${tag}Ref>`
}
function axis(id: number, max?: number, split = false, vertical = false) {
  const tag = max !== undefined ? 'valAx' : 'catAx'
  const scale = max ? `<c:max val="${max}"/><c:min val="0"/>` : ''
  const position = (id === 1) !== vertical ? 'b' : 'l'
  const percent = max === 1 && !split ? '<c:numFmt formatCode="0%" sourceLinked="0"/>' : ''
  return `<c:${tag}><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/>${scale}</c:scaling><c:delete val="0"/><c:axPos val="${position}"/><c:majorGridlines/>${percent}<c:tickLblPos val="low"/><c:crossAx val="${3 - id}"/><c:crosses val="autoZero"/>${split && max ? `<c:majorUnit val="${max / 2}"/>` : ''}</c:${tag}>`
}
function series(index: number, label: string) {
  return `<c:idx val="${index}"/><c:order val="${index}"/><c:tx><c:v>${xml(label)}</c:v></c:tx>`
}
const axes = '<c:axId val="1"/><c:axId val="2"/>'

function chartBody(sheet: ChartSheet) {
  const { chart } = sheet
  const last = chart.rows.length - 1
  if (chart.kind === 'realisation') {
    const bars = [1, 2, 3, 5]
      .map((column, i) => {
        if (chart.rows.every((row) => row[column] == null)) return ''
        const colour = ['925509', 'C0A774', '0C7169', '7C3E7B'][i]
        return `<c:ser>${series(i, chart.columns[column])}<c:spPr><a:solidFill><a:srgbClr val="${colour}"/></a:solidFill></c:spPr><c:cat>${source(sheet, 0, 0, last, true)}</c:cat><c:val>${source(sheet, column, 0, last)}</c:val></c:ser>`
      })
      .filter(Boolean)
    const line = `<c:lineChart><c:grouping val="standard"/><c:ser>${series(bars.length, chart.columns[4])}<c:spPr><a:ln w="25400"><a:solidFill><a:srgbClr val="5063A4"/></a:solidFill></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/></c:marker><c:cat>${source(sheet, 0, 0, last, true)}</c:cat><c:val>${source(sheet, 4, 0, last)}</c:val><c:smooth val="0"/></c:ser>${axes}</c:lineChart>`
    return `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${bars.join('')}${axes}</c:barChart>${line}${axis(1)}${axis(2, 0)}`
  }
  if (chart.kind === 'adoption') {
    const data = `<c:ser>${series(0, chart.columns[1])}<c:spPr><a:ln w="25400"><a:solidFill><a:srgbClr val="0C7169"/></a:solidFill></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="5"/></c:marker><c:xVal>${source(sheet, 0, 0, last)}</c:xVal><c:yVal>${source(sheet, 1, 0, last)}</c:yVal><c:smooth val="0"/></c:ser>`
    return `<c:scatterChart><c:scatterStyle val="lineMarker"/>${data}${axes}</c:scatterChart>${axis(1, 1)}${axis(2, 0)}`
  }
  if (chart.kind === 'confidence' || chart.kind === 'tornado' || chart.kind === 'composition') {
    const tornado = chart.kind === 'tornado'
    const stacked = chart.kind !== 'confidence'
    const cols = chart.kind === 'composition' ? forecastColumns : tornado ? [1, 2] : [3, 2, 4]
    const data = cols
      .map((column, i) => {
        const colour =
          chart.kind === 'composition'
            ? compositionColours[column - 1].slice(1)
            : tornado
              ? ['5063A4', '0C7169'][i]
              : ['A42E51', '5063A4', '0C7169'][i]
        return `<c:ser>${series(i, chart.columns[column])}<c:spPr><a:solidFill><a:srgbClr val="${colour}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/><c:cat>${source(sheet, 0, 0, last, true)}</c:cat><c:val>${source(sheet, column, 0, last)}</c:val></c:ser>`
      })
      .join('')
    const style = stacked ? 'stacked' : 'clustered'
    return `<c:barChart><c:barDir val="bar"/><c:grouping val="${style}"/>${data}<c:gapWidth val="50"/><c:overlap val="${stacked ? 100 : 0}"/>${axes}</c:barChart>${axis(1, undefined, false, true)}${axis(2, 0, false, true)}`
  }
  if (chart.kind === 'radar') {
    const data = chart.columns
      .slice(1)
      .map((name, i) => {
        if (chart.rows.every((r) => r[i + 1] == null)) return ''
        const line = `<a:solidFill><a:srgbClr val="${radarColours[i]}"/></a:solidFill>`
        return `<c:ser>${series(i, name)}<c:spPr><a:ln w="25400">${line}</a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${line}</c:spPr></c:marker><c:cat>${source(sheet, 0, 0, 3, true)}</c:cat><c:val>${source(sheet, i + 1, 0, 3)}</c:val></c:ser>`
      })
      .join('')
    return `<c:radarChart><c:radarStyle val="marker"/>${data}${axes}</c:radarChart>${axis(1)}${axis(2, 5)}`
  }
  if (chart.kind === 'effort') {
    const limits = effortAxes(chart.rows)
    const data = chart.rows
      .map(([name, days, value, cost, confidence], i) => {
        if (days == null || value == null || typeof cost !== 'number' || cost <= 0) return ''
        const colour = confidenceColour(confidence)
        return `<c:ser>${series(i, String(name))}<c:spPr><a:solidFill><a:srgbClr val="${colour}"/></a:solidFill></c:spPr><c:xVal>${source(sheet, 1, i, i)}</c:xVal><c:yVal>${source(sheet, 2, i, i)}</c:yVal><c:bubbleSize>${source(sheet, 3, i, i)}</c:bubbleSize></c:ser>`
      })
      .join('')
    if (data)
      return `<c:bubbleChart>${data}<c:bubbleScale val="65"/><c:sizeRepresents val="area"/>${axes}</c:bubbleChart>${axis(1, limits.days, true)}${axis(2, limits.value, true)}`
  }
  return ''
}

// ExcelJS does not write native charts. Add each drawing to its dedicated, relation-free
// worksheet and reference numeric cells directly so editing the sheet updates the chart.
export function addWorkbookCharts(workbook: Buffer, sheets: ChartSheet[]) {
  const entries = unzipSync(workbook)
  // ExcelJS emits font properties in writer order. Put the individual
  // properties used in this pack in the sequence accepted by Office readers.
  const order = ['b','i','strike','outline','shadow','condense','extend','u','vertAlign',
    'sz','color','name','family','charset','scheme']
  const rank = (tag: string) => order.indexOf(tag.match(/^<(\w+)/)?.[1] ?? '')
  const styles = 'xl/styles.xml'
  entries[styles] = strToU8(strFromU8(entries[styles]).replace(/<font>([\s\S]*?)<\/font>/g, (original, body: string) => {
    const properties = body.match(/<\w+[^>]*\/>/g)
    if (!properties || properties.join('') !== body || properties.some(tag=>rank(tag)<0)) return original
    return '<font>'+properties.sort((a,b)=>rank(a)-rank(b)).join('')+'</font>'
  }))
  let manifest = strFromU8(entries['[Content_Types].xml'])
  for (const sheet of sheets) {
    const body = chartBody(sheet)
    if (!body) continue
    const n = sheet.sheet,
      path = `xl/worksheets/sheet${n}.xml`
    const first = 8 + sheet.chart.rows.length
    const anchor = (col: number, row: number) =>
      `<xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff>`
    const chart = `xl/charts/chart${n}.xml`,
      drawingPath = `xl/drawings/drawing${n}.xml`
    entries[path] = strToU8(strFromU8(entries[path]).replace('</worksheet>', '<drawing r:id="rId1"/></worksheet>'))
    entries[`xl/worksheets/_rels/sheet${n}.xml.rels`] = strToU8(
      relationships('drawing', '../drawings/drawing' + n + '.xml'),
    )
    entries[`xl/drawings/_rels/drawing${n}.xml.rels`] = strToU8(
      relationships('chart', '../charts/chart' + n + '.xml'),
    )
    entries[drawingPath] = strToU8(
      `<xdr:wsDr xmlns:xdr="${drawing}spreadsheetDrawing" xmlns:a="${drawing}main" xmlns:r="${rel}" xmlns:c="${drawing}chart"><xdr:twoCellAnchor><xdr:from>${anchor(1, first)}</xdr:from><xdr:to>${anchor(sheet.chart.columns.length + 1, first + 19)}</xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="${sheet.name}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${drawing}chart"><c:chart r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`,
    )
    entries[chart] = strToU8(
      `<c:chartSpace xmlns:c="${drawing}chart" xmlns:a="${drawing}main"><c:chart><c:autoTitleDeleted val="1"/><c:plotArea><c:layout/>${body}</c:plotArea><c:legend><c:legendPos val="r"/></c:legend><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`,
    )
    for (const [part, type] of [
      [chart, 'drawingml.chart'],
      [drawingPath, 'drawing'],
    ]) {
      manifest = manifest.replace(
        '</Types>',
        `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/></Types>`,
      )
    }
  }
  entries['[Content_Types].xml'] = strToU8(manifest)
  return Buffer.from(zipSync(entries, { level: 1 }))
}
