// Whole-year schedule as a spreadsheet (.xlsx) for Google Sheets, Excel or
// printing.
//  - One tab per month, split into the two pay cut-offs (1-15 and 16-end).
//    Each tab prints on exactly one landscape page, so a month is never split
//    across pages, in Excel or in Google Sheets.
//  - "Daily": one row per date with every crew member's shift and, beside it,
//    who is on each shift (AM / PM / NT / off). Filterable,
//    with a page break before each month.
//  - "Daily Codes": the Daily layout using the original rotation codes, with
//    a separate column for shifts carried over from the previous day.
//  - One matching rotation-code tab per month, with the same pay cut-offs.
// Weeks run Sunday to Saturday (like the dashboard calendar). Sundays are red
// and each week starts with a heavier divider line.

import { CREW, LEGEND, MONTHS, WEEKDAY_HEADERS, addDays, dayInfo } from './schedule.js'
import { Capacitor } from '@capacitor/core'
import { Workbook, XLSX_MIME, colName, dateSerial } from './xlsx.js'

// Print-friendly versions of the dashboard's shift colours (light fill, dark text).
export const SHEET_COLORS = {
  am: { fill: 'DBEEFB', text: '075985' },
  pm: { fill: 'FEF3C7', text: '92400E' },
  nt: { fill: 'EDE9FE', text: '5B21B6' },
  ot: { fill: 'FFEDD5', text: '9A3412' },
  off: { fill: 'FDECEC', text: 'B91C1C' },
}

export const CUTOFFS = [
  [1, 15],
  [16, 31],
]
const SLOTS = 16 // widest cut-off (16-31)

const daysInMonth = (year, m) => new Date(year, m + 1, 0).getDate()

const dayMeta = (date) => ({
  date,
  day: date.getDate(),
  weekday: WEEKDAY_HEADERS[date.getDay()],
  sunday: date.getDay() === 0,
  saturday: date.getDay() === 6,
})

/** Month-by-month roster for `year`, each month split into its two cut-offs. */
export function yearRoster(year) {
  return MONTHS.map((name, m) => {
    const last = daysInMonth(year, m)
    const cutoffs = CUTOFFS.map(([from, max], n) => {
      const to = Math.min(max, last)
      const days = Array.from({ length: to - from + 1 }, (_, i) => dayMeta(new Date(year, m, from + i)))
      const crew = CREW.map((p) => {
        const cells = days.map(({ date }) => {
          const info = dayInfo(date, p.id)
          return { code: info.code, key: info.shift.key, short: info.shift.short, carry: info.carry }
        })
        const count = (fn) => cells.filter(fn).length
        return {
          id: p.id,
          name: p.short,
          cells,
          workDays: count((c) => c.code !== '0'),
          nights: count((c) => c.code === '39'),
          overtime: count((c) => c.code === '13*'),
        }
      })
      return { n: n + 1, label: `${name.slice(0, 3)} ${from}–${to}`, from, to, days, crew }
    })
    return { name, month: m, cutoffs }
  })
}

// The Daily sheet shows the shift that starts today and any overnight carry.
export function dailyText(info) {
  const s = info.shift
  const main = info.works ? `${s.short} ${s.range}` : 'OFF'
  return info.carry ? `${main} (${info.carryShift.short} until 6AM)` : main
}

// Shift columns group the crew by shift start, not by overnight coverage.
// OT starts at 2PM and is listed alongside PM, with its separate end time.
export const SHIFT_COLUMNS = [
  { key: 'am', title: 'AM 6AM–2PM', codes: ['4'] },
  { key: 'pm', title: 'PM / OT starts 2PM', codes: ['13', '13*'] },
  { key: 'nt', title: 'NT 10PM–6AM', codes: ['39'] },
  { key: 'off', title: 'Day off', codes: ['0'] },
]

const CODE_COLUMNS = LEGEND.map(({ key, code, range }) => ({
  key,
  codes: [code],
  title: range ? `${code} · ${range}` : `${code} · Day off`,
}))

/** One row per date of `year`. */
export function yearDaily(year, { codes = false } = {}) {
  const columns = codes ? CODE_COLUMNS : SHIFT_COLUMNS
  const rows = []
  for (let date = new Date(year, 0, 1); date.getFullYear() === year; date = addDays(date, 1)) {
    const infos = CREW.map((p) => dayInfo(date, p.id))
    rows.push({
      ...dayMeta(date),
      cells: infos.map((info) => ({ key: info.shift.key, text: codes ? info.code : dailyText(info) })),
      // names per shift column, e.g. ['Rodel', 'Dennis, Rodelio (OT)', 'George', '']
      byShift: columns.map((col) =>
        CREW.filter((p) => col.codes.includes(infos[p.id].code))
          .map((p) => p.short + (!codes && infos[p.id].code === '13*' ? ' (OT)' : ''))
          .join(', '),
      ),
      ...(codes && {
        carry: CREW.filter((p) => infos[p.id].carry)
          .map((p) => {
            const code = LEGEND.find((s) => s.key === infos[p.id].carryShift.key).code
            return `${p.short} (${code})`
          })
          .join(', '),
      }),
    })
  }
  return rows
}

// ---------- styling ----------

const GRID = 'CBD5E1'
const INK = '0F172A'
const MUTED = '64748B'
const HEAD = '1E293B'
const SUN_RED = 'DC2626'
const SUN_TEXT = 'B91C1C'
const SUN_FILL = 'FEE2E2'
const SAT_FILL = 'E2E8F0'
const WEEK_LINE = { style: 'medium', color: '334155' }

const headStyle = { bold: true, fill: HEAD, color: 'FFFFFF', border: HEAD, align: 'center' }
const shiftStyle = (key, extra) => ({
  fill: SHEET_COLORS[key].fill,
  color: SHEET_COLORS[key].text,
  bold: true,
  border: GRID,
  align: 'center',
  ...extra,
})
// heavier line on the left of every Sunday column = start of a new week
const weekEdge = (day) => (day?.sunday ? { edges: { left: WEEK_LINE } } : {})

// ---------- month tabs ----------

const COL_TOTALS = 1 + SLOTS // Days, Night, OT
const LAST_COL = COL_TOTALS + 2
const BLOCK_FIRST = 4 // first cut-off block starts on this row (0-based)
const BLOCK = 2 + CREW.length + 1 // header + weekday row + crew rows + spacer

function addMonthSheet(wb, year, month, { codes = false } = {}) {
  const name = codes ? `${month.name.slice(0, 3)} Codes` : month.name
  const ws = wb.addSheet(name)
  const set = (row, col, value, style) => {
    if (!codes) return ws.set(row, col, value, style)
    const plain = { ...style, color: '202020' }
    delete plain.fill
    if (plain.border) plain.border = 'CFCFCF'
    if (plain.edges) {
      plain.edges = Object.fromEntries(
        Object.entries(plain.edges).map(([edge, line]) => [edge, { ...line, color: '858585' }]),
      )
    }
    return ws.set(row, col, value, plain)
  }

  ws.width(0, 13)
  for (let c = 1; c <= SLOTS; c++) ws.width(c, 6.4)
  for (let c = COL_TOTALS; c <= LAST_COL; c++) ws.width(c, 7)

  set(0, 0, `${month.name} ${year}`, { bold: true, size: 16, color: INK }).height(0, 28)
  set(0, 6, codes ? 'Shift Codes' : 'Shift Schedule', { bold: true, size: 11, color: MUTED, align: 'right' })
  ws.merge(0, 0, 0, 5).merge(0, 6, 0, LAST_COL)

  // legend: one coloured box per shift, 3 day-columns wide each
  set(1, 0, 'Legend', { bold: true, color: MUTED })
  LEGEND.forEach((s, i) => {
    const c = 1 + i * 3
    const text = codes ? (s.range ? `${s.code}  ${s.range}` : '0  No new shift') : s.key === 'off' ? 'OFF  Day off' : s.key === 'ot' ? `OT  ${s.range} overtime` : `${s.short}  ${s.range}`
    for (let k = 0; k < 3; k++) set(1, c + k, k ? null : text, shiftStyle(s.key, { size: 9 }))
    ws.merge(1, c, 1, c + 2)
  })
  set(1, 16, 'Sun', { bold: true, size: 9, fill: SUN_FILL, color: SUN_TEXT, border: GRID, align: 'center' })
  set(1, 17, '= Sunday, new week', { italic: true, size: 9, color: MUTED })
  ws.merge(1, 17, 1, LAST_COL)
  ws.height(1, 20)
  set(2, 0, codes ? '39 (night) and 13* (overtime) finish at 6 AM the next day.' : 'Night (10PM) and overtime (2PM) both finish at 6AM the next day.', { italic: true, size: 9, color: MUTED })
  ws.merge(2, 0, 2, LAST_COL)
  ws.height(3, 8)

  month.cutoffs.forEach((cut, i) => {
    const r = BLOCK_FIRST + i * BLOCK

    // header: cut-off label, day numbers (Sundays in red), totals
    set(r, 0, cut.label, { ...headStyle, align: 'left' })
    set(r + 1, 0, cut.n === 1 ? '1st cut-off' : '2nd cut-off', {
      italic: true, size: 8, color: MUTED, fill: 'F1F5F9', border: GRID,
    })
    for (let s = 0; s < SLOTS; s++) {
      const day = cut.days[s]
      const c = 1 + s
      set(r, c, day ? day.day : null, { ...headStyle, ...(day?.sunday ? { fill: SUN_RED, border: SUN_RED } : {}), ...weekEdge(day) })
      const wd = !day
        ? { fill: 'F8FAFC', border: GRID }
        : day.sunday
          ? { bold: true, fill: SUN_FILL, color: SUN_TEXT }
          : day.saturday
            ? { bold: true, fill: SAT_FILL, color: INK }
            : { fill: 'F1F5F9', color: MUTED }
      set(r + 1, c, day ? day.weekday : null, { size: 9, border: GRID, align: 'center', ...wd, ...weekEdge(day) })
    }
    ;['Days', 'Night', 'OT'].forEach((t, k) => {
      set(r, COL_TOTALS + k, t, { ...headStyle, size: 9 })
      set(r + 1, COL_TOTALS + k, null, { fill: 'F1F5F9', border: GRID })
    })
    ws.height(r, 20).height(r + 1, 18)

    cut.crew.forEach((p, k) => {
      const row = r + 2 + k
      set(row, 0, p.name, { bold: true, color: INK, border: GRID })
      for (let s = 0; s < SLOTS; s++) {
        const day = cut.days[s]
        const cell = p.cells[s]
        if (cell) set(row, 1 + s, codes ? cell.code : cell.short, shiftStyle(cell.key, weekEdge(day)))
        else set(row, 1 + s, null, { fill: 'F8FAFC', border: GRID })
      }
      ;[p.workDays, p.nights, p.overtime].forEach((v, t) =>
        set(row, COL_TOTALS + t, v, { bold: t === 0, color: t === 0 ? INK : MUTED, border: GRID, align: 'center' }),
      )
      ws.height(row, 24)
    })
    ws.height(r + BLOCK - 1, 14)
  })

  ws.print = {
    landscape: true,
    fitWidth: true,
    onePage: true,
    footer: `&LShift Schedule ${year}&R${name} ${year}`,
  }
}

// ---------- daily list ----------

function addDailySheet(wb, year, { codes = false } = {}) {
  const name = codes ? 'Daily Codes' : 'Daily'
  const ws = wb.addSheet(name)
  const rows = yearDaily(year, { codes })
  const columns = codes ? CODE_COLUMNS : SHIFT_COLUMNS
  const header = codes ? 2 : 0

  // left table: one column per person; right table (after a gap column): one column per shift
  const gapCol = 2 + CREW.length
  const shiftCol = gapCol + 1
  const carryCol = shiftCol + columns.length
  const lastCol = codes ? carryCol : carryCol - 1

  ws.width(0, 13).width(1, 6).width(gapCol, 2)
  if (codes) {
    ws.set(0, 0, `Daily Codes · ${year}`, { bold: true, size: 16, color: INK })
      .merge(0, 0, 0, lastCol).height(0, 28)
    ws.set(1, 0, 'Codes show shifts starting that date. 39 and 13* end at 6 AM the next day. 0 means no new shift starts.',
      { italic: true, size: 10, color: MUTED }).merge(1, 0, 1, lastCol).height(1, 18)
    ws.width(carryCol, 33).set(header, carryCol, 'From yesterday (until 6 AM)', headStyle)
  }
  ws.set(header, 0, 'Date', headStyle).set(header, 1, 'Day', headStyle)
  CREW.forEach((p, i) => {
    ws.width(2 + i, codes ? 11 : 29)
    ws.set(header, 2 + i, p.short, headStyle)
  })
  columns.forEach((col, i) => {
    ws.width(shiftCol + i, codes ? 19 : col.key === 'pm' ? 24 : col.key === 'off' ? 19 : 14)
    ws.set(header, shiftCol + i, col.title, shiftStyle(col.key, { border: HEAD, edges: { bottom: { style: 'medium', color: HEAD } } }))
  })
  ws.height(header, 20)

  const breaks = []
  rows.forEach((row, i) => {
    const r = i + header + 1
    const first = row.day === 1
    if (first && i > 0) breaks.push(r - 1) // each month starts on a new printed page
    const edge = row.sunday && !first ? { edges: { top: WEEK_LINE } } : {}
    const tone = row.sunday ? { fill: SUN_FILL, color: SUN_TEXT, bold: true } : row.saturday ? { fill: SAT_FILL } : {}
    ws.set(r, 0, dateSerial(row.date), { border: GRID, numFmt: 'mmm d, yyyy', align: 'left', ...tone, ...(first ? { bold: true } : {}), ...edge })
    ws.set(r, 1, row.weekday, { border: GRID, align: 'center', color: row.saturday ? INK : MUTED, ...tone, ...edge })
    row.cells.forEach((cell, k) => ws.set(r, 2 + k, cell.text, shiftStyle(cell.key, { bold: false, ...edge })))
    row.byShift.forEach((names, k) => {
      const key = columns[k].key
      if (names) ws.set(r, shiftCol + k, names, shiftStyle(key, { bold: key !== 'off', align: 'left', ...edge }))
      else if (codes || key === 'off') ws.set(r, shiftCol + k, '—', { border: GRID, color: MUTED, align: 'center', ...edge })
      // nobody covering a shift: make it stand out
      else ws.set(r, shiftCol + k, 'Nobody', { border: GRID, bold: true, fill: SUN_RED, color: 'FFFFFF', align: 'center', ...edge })
    })
    if (codes) ws.set(r, carryCol, row.carry || '—', { border: GRID, color: row.carry ? INK : MUTED, ...edge })
  })

  ws.freeze = { rows: header + 1, cols: 2 }
  ws.filter = `A${header + 1}:${colName(lastCol)}${rows.length + header + 1}`
  ws.print = {
    landscape: true,
    fitWidth: true,
    titleRows: [header, header],
    breaks,
    footer: `&LShift Schedule ${year} – ${name}&RPage &P of &N`,
  }
}

// One sortable date row per day, with the original rotation codes as text.
// As in the source pattern, each code belongs to the day its shift starts.
function addPatternCodesSheet(wb, year) {
  const ws = wb.addSheet('Pattern Codes')
  const lastCol = CREW.length + 1
  const header = 5
  ws.width(0, 16).width(1, 17)
  CREW.forEach((p, i) => ws.width(i + 2, 17))
  ws.set(0, 0, `Pattern Codes · ${year}`, { bold: true, size: 16, color: INK })
    .merge(0, 0, 0, lastCol).height(0, 28)
  LEGEND.forEach((s, i) => ws.set(1, i + 1, s.code, shiftStyle(s.key)))
  ws.set(1, 0, 'Shift code', { bold: true, color: MUTED })
    .set(2, 0, 'Meaning', { bold: true, color: MUTED })
  LEGEND.forEach((s, i) =>
    ws.set(2, i + 1, s.title, shiftStyle(s.key, { size: 9 })),
  )
  ws.set(3, 0, '13* = 2 PM to 6 AM next day. 39 = 10 PM to 6 AM next day.',
    { italic: true, size: 10, color: MUTED })
    .merge(3, 0, 3, lastCol).height(3, 18)
  ws.set(4, 0, '0 means no new shift starts that day; an overnight shift may still be running.',
    { italic: true, size: 10, color: MUTED }).merge(4, 0, 4, lastCol).height(4, 18)
  ws.set(header, 0, 'Date', headStyle).set(header, 1, 'Day', headStyle)
  CREW.forEach((p, i) => ws.set(header, i + 2, p.short, headStyle))
  ws.height(header, 20)

  let r = header + 1
  for (let date = new Date(year, 0, 1); date.getFullYear() === year; date = addDays(date, 1), r++) {
    const { weekday, sunday, saturday } = dayMeta(date)
    const tone = sunday ? { fill: SUN_FILL, color: SUN_TEXT } : saturday ? { fill: SAT_FILL } : {}
    ws.set(r, 0, dateSerial(date), { numFmt: 'mmm d, yyyy', border: GRID, ...tone })
    ws.set(r, 1, weekday, { align: 'center', border: GRID, ...tone })
    CREW.forEach((p, i) => {
      const { code, shift } = dayInfo(date, p.id)
      ws.set(r, i + 2, code, shiftStyle(shift.key))
    })
  }
  ws.freeze = { rows: header + 1, cols: 2 }
  ws.filter = `A${header + 1}:${colName(lastCol)}${r}`
  ws.print = { landscape: true, fitWidth: true, titleRows: [header, header] }
}

/** The whole-year workbook as .xlsx bytes. */
export function buildYearWorkbook(year) {
  const wb = new Workbook()
  const months = yearRoster(year)
  months.forEach((month) => addMonthSheet(wb, year, month))
  addDailySheet(wb, year)
  addPatternCodesSheet(wb, year)
  addDailySheet(wb, year, { codes: true })
  months.forEach((month) => addMonthSheet(wb, year, month, { codes: true }))
  return wb.toBytes()
}

export const yearFileName = (year) => `shift-schedule-${year}.xlsx`

const toBase64 = (bytes) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/**
 * Build the workbook and hand it over. In a browser it downloads; in the
 * Android/iOS app (where web downloads do nothing) it is written to the app
 * cache and opened in the share sheet (save to Files/Drive, open in Sheets...).
 * Resolves to 'downloaded', 'shared' or 'cancelled'.
 */
export async function downloadYearWorkbook(year) {
  const bytes = buildYearWorkbook(year)
  const name = yearFileName(year)

  if (Capacitor.isNativePlatform()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ])
    const { uri } = await Filesystem.writeFile({ path: name, data: toBase64(bytes), directory: Directory.Cache })
    try {
      await Share.share({ title: name, dialogTitle: `Save or open ${name}`, files: [uri] })
      return 'shared'
    } catch (e) {
      if (/cancel/i.test(String(e?.message || e))) return 'cancelled'
      throw e
    }
  }

  const url = URL.createObjectURL(new Blob([bytes], { type: XLSX_MIME }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  return 'downloaded'
}
