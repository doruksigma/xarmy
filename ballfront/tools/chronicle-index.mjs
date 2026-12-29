// Regenerate with node --import tsx tools/chronicle-index.mjs
import { writeFile } from 'node:fs/promises'
import { chronicles } from '../src/chronicle-data.ts'
import { categories } from '../src/chronicle-types.ts'

const calendar = [...chronicles].sort((a, b) => a.at - b.at)
const europe = (rows) => rows.filter((e) => e.scope === 'both').length
const types = { report: 'Haber', decision: 'Karar', agreement: 'Onay' }
const lines = [
  '# Ballfront · 1936–1945 sefer takvimi',
  '',
  'Dünya haritasında ' +
    calendar.length +
    ' kayıt var. Bunların ' +
    europe(calendar) +
    ' tanesi Avrupa haritasında da yer alıyor.',
  'İki haritada da oyuncular ve yapay zekâ aynı seferde karar verir. Tarihler tarihsel bağlamı gösterir. Muharebe haberleri için sahadaki durumun da uygun olması gerekir.',
  '',
  'Karar, bir tarafın inisiyatifini gösterir. Onay, ilgili tarafların rızasını gerektirir. Haber, haritada kendiliğinden toprak kazandırmaz.',
]
for (let y = 1936; y <= 1945; y++) {
  const year = calendar.filter((e) => e.when.startsWith(String(y)))
  lines.push(
    '',
    '## ' + y + ' · Dünya ' + year.length + ' / Avrupa ' + europe(year),
    '',
    '| Tarih | Harita | Olay | Kategori | Tür | Kimlik |',
    '| --- | --- | --- | --- | --- | --- |',
  )
  for (const e of year) {
    const fields = [
      e.when + (e.end ? ' – ' + e.end : ''),
      e.scope === 'both' ? 'İkisi' : 'Dünya',
      e.tr,
      e.id.startsWith('anti-') ? 'İş birliği paktı' : categories[e.kind][0],
      types[e.choice],
      '`' + e.id + '`',
    ]
    lines.push('| ' + fields.map((item) => item.replaceAll('|', '&#124;')).join(' | ') + ' |')
  }
}
await writeFile(new URL('./CHRONICLE.md', import.meta.url), lines.join('\n') + '\n')
