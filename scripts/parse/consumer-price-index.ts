/**
 * The consumer price index and the health index, from Statbel's open-data file "CPI All base
 * years": a zip with one text file, `|`-separated, one row per month and base year since 1920,
 * `.` where there is no value. Its columns:
 *
 *     NM_YR|NM_MTH|MS_CPI_IDX|MS_CPI_INFL|MS_WT_CPI|MS_HLTH_IDX|_FREQ_|NM_BASE_YR|…
 *
 * data/consumer-price-index.json keeps the months from FIRST_MONTH in the bases of CpiBase: 2004,
 * which the procedural indemnity uses, 2013, which the bailiffs' tariff uses, and 2025, Statbel's
 * current base. Its base-2004 values are checked against Statbel's bestat view, which the
 * procedural indemnity reads (cpi.ts): a month with two different values stops the build.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import type {
    ConsumerPriceIndex,
    CpiBase,
    CpiMonth,
} from '../../src/schemas/consumer-price-index.ts'
import { STATBEL_CPI, STATBEL_CPI_ALL_BASES } from '../sources/catalog.ts'
import { Snapshots } from '../sources/store.ts'
import { readCpiSeries } from './cpi.ts'
import { zipEntry } from './zip.ts'

/** The first month on file: base 2004's official series starts in 2005, the file reaches back */
export const FIRST_MONTH = '2000-01'
const BASES: readonly CpiBase[] = ['2004', '2013', '2025']
const COLUMNS = ['NM_YR', 'NM_MTH', 'MS_CPI_IDX', 'MS_HLTH_IDX', 'NM_BASE_YR'] as const

/** A value with two decimals, or undefined for '.' and an empty cell */
function value(cell: string | undefined, where: string): number | undefined {
    const text = cell?.trim() ?? ''
    if (text === '' || text === '.') return undefined
    if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`cpi file: ${where} isn't a number: "${text}"`)
    const n = Number(text)
    const rounded = Math.round(n * 100) / 100
    // The file writes 129.12000000: anything beyond two decimals would be a change of format
    if (Math.abs(n - rounded) > 1e-6)
        throw new Error(`cpi file: ${where} has more than two decimals: "${text}"`)
    return rounded
}

const nextMonth = (m: string) => {
    const [y = 0, mm = 0] = m.split('-').map(Number)
    return mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`
}

/**
 * The months from FIRST_MONTH, oldest first, from the text of "CPI All base years". Throws when a
 * column is missing, a cell can't be read, a month has two rows for one base, or a month between
 * the first and the last is missing in a base.
 */
export function readCpiFile(text: string): CpiMonth[] {
    const lines = text
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .filter((l) => l.trim() !== '')
    const header = (lines.shift() ?? '').split('|').map((h) => h.trim())
    const at = Object.fromEntries(COLUMNS.map((c) => [c, header.indexOf(c)])) as Record<
        (typeof COLUMNS)[number],
        number
    >
    const missing = COLUMNS.filter((c) => at[c] < 0)
    if (missing.length > 0) throw new Error(`cpi file: no column ${missing.join(', ')}`)

    const byMonth = new Map<string, CpiMonth>()
    for (const [n, line] of lines.entries()) {
        const cells = line.split('|')
        const base = cells[at.NM_BASE_YR]?.trim() ?? ''
        if (!(BASES as readonly string[]).includes(base)) continue
        const year = Number(cells[at.NM_YR])
        const m = Number(cells[at.NM_MTH])
        if (!Number.isInteger(year) || !Number.isInteger(m) || m < 1 || m > 12)
            throw new Error(`cpi file: line ${n + 2} has no year and month`)
        const month = `${year}-${String(m).padStart(2, '0')}`
        if (month < FIRST_MONTH) continue
        const where = `${month}, base ${base}`
        const cpi = value(cells[at.MS_CPI_IDX], `the index of ${where}`)
        const health = value(cells[at.MS_HLTH_IDX], `the health index of ${where}`)
        // A month Statbel hasn't published yet has a row without values
        if (cpi === undefined && health === undefined) continue
        const record = byMonth.get(month) ?? { month, cpi: {} }
        const b = base as CpiBase
        if (record.cpi[b] !== undefined || record.health?.[b] !== undefined)
            throw new Error(`cpi file: two rows for ${where}`)
        if (cpi !== undefined) record.cpi[b] = cpi
        if (health !== undefined) record.health = { ...record.health, [b]: health }
        byMonth.set(month, record)
    }

    const months = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month))
    if (months.length === 0) throw new Error(`cpi file: no month from ${FIRST_MONTH} on`)
    for (const [i, record] of months.entries()) {
        const previous = months[i - 1]
        if (previous === undefined) continue
        const expected = nextMonth(previous.month)
        if (record.month !== expected) throw new Error(`cpi file: ${expected} is missing`)
    }
    // Every base has every month: a base that stops early would read as no data, not as a gap
    for (const record of months) {
        const without = BASES.filter((b) => record.cpi[b] === undefined)
        if (without.length > 0)
            throw new Error(`cpi file: ${record.month} has no index in base ${without.join(', ')}`)
    }
    return months
}

/** Months whose base-2004 index differs between the file and the bestat view */
export function compareWithView(
    months: readonly CpiMonth[],
    view: readonly { month: string; index: number }[],
): string[] {
    const fromView = new Map(view.map((v) => [v.month, v.index]))
    const problems: string[] = []
    for (const { month, cpi } of months) {
        const other = fromView.get(month)
        if (other === undefined || cpi['2004'] === undefined) continue
        if (Math.abs(other - cpi['2004']) > 0.005)
            problems.push(
                `cpi: ${month} is ${cpi['2004']} in base 2004 in the open-data file, ${other} in the bestat view`,
            )
    }
    return problems
}

/**
 * data/consumer-price-index.json from the snapshots: `data` undefined when there is nothing new to
 * write (no snapshot yet, or the last fetch failed). `problems` stop the build.
 */
export function buildConsumerPriceIndex(root: string): {
    data?: ConsumerPriceIndex
    problems: string[]
    notes: string[]
} {
    if (!existsSync(join(root, 'cpi', 'index.json')))
        return { problems: [], notes: ['cpi file: no snapshot yet'] }
    const snapshots = new Snapshots(root, 'cpi')
    const zip = snapshots.path(STATBEL_CPI_ALL_BASES)
    const entry = snapshots.entry(STATBEL_CPI_ALL_BASES)
    if (zip === undefined || entry === undefined)
        return { problems: [], notes: ['cpi file: the last fetch failed; the data is kept'] }
    let months: CpiMonth[]
    try {
        const text = zipEntry(readFileSync(zip), /\.txt$/i).toString('utf8')
        months = readCpiFile(text)
    } catch (error) {
        return { problems: [String(error instanceof Error ? error.message : error)], notes: [] }
    }
    const viewText = snapshots.text(STATBEL_CPI)
    const problems =
        viewText === undefined ?
            []
        :   compareWithView(months, readCpiSeries(JSON.parse(viewText)).series)
    const notes = [`cpi file: ${months.length} months, the last ${months.at(-1)?.month ?? ''}`]
    if (viewText === undefined) notes.push('cpi file: no bestat view to check base 2004 against')
    return {
        data: {
            description:
                'Consumptieprijsindex en gezondheidsindex (Statbel), per maand vanaf 2000, in de basisjaren 2004, 2013 en 2025.',
            source: { url: STATBEL_CPI_ALL_BASES, retrieved: entry.retrieved },
            months,
        },
        problems,
        notes,
    }
}
