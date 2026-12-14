/**
 * Statbel's consumer price index (consumptieprijsindex, indice des prix à la consommation) and
 * health index (gezondheidsindex, indice santé), per month since 2000, in the base years 2004,
 * 2013 and 2025. Belgian law indexes many amounts by them: the procedural indemnity uses base 2004,
 * the bailiffs' tariff base 2013. A law names its base: an index of one base is never compared
 * with an index of another.
 */
import consumerPriceIndexData from '../data/consumer-price-index.json'
import type { ConsumerPriceIndex, CpiBase } from './schemas/consumer-price-index'

export type { ConsumerPriceIndex, CpiBase, CpiMonth } from './schemas/consumer-price-index'

// The data is validated against the zod schemas in ./schemas (test/schema.test.ts)
/** Every month on file, oldest first, with its source */
export const consumerPriceIndex = consumerPriceIndexData as Readonly<ConsumerPriceIndex>

/** Which index: the consumer price index, or the health index */
export type IndexKind = 'cpi' | 'health'

const byMonth = new Map(consumerPriceIndex.months.map((m) => [m.month, m]))

function checkMonth(month: string): void {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
        throw new RangeError(`Not a month as YYYY-MM: ${JSON.stringify(month)}`)
}

function checkBase(base: string): asserts base is CpiBase {
    if (base !== '2004' && base !== '2013' && base !== '2025')
        throw new RangeError(
            `No index in base ${JSON.stringify(base)}: the bases are 2004, 2013 and 2025`,
        )
}

/**
 * The index of a month (YYYY-MM) in a base year, or `null` when it isn't on file (before 2000, or
 * not published yet). `kind` is 'cpi' (the default) or 'health'.
 *
 * Throws a `RangeError` for a month that isn't YYYY-MM, or a base that isn't on file.
 */
export function getIndex(month: string, base: CpiBase, kind: IndexKind = 'cpi'): number | null {
    checkMonth(month)
    checkBase(base)
    return byMonth.get(month)?.[kind]?.[base] ?? null
}

/** The months from `from` to `to`, both YYYY-MM and included */
function monthsBetween(from: string, to: string): string[] {
    checkMonth(from)
    checkMonth(to)
    if (to < from) throw new RangeError(`${to} is before ${from}`)
    const out: string[] = []
    let [y = 0, m = 0] = from.split('-').map(Number)
    for (let month = from; month <= to;) {
        out.push(month)
        if (m === 12) {
            y += 1
            m = 1
        } else m += 1
        month = `${y}-${String(m).padStart(2, '0')}`
    }
    return out
}

/**
 * The average index of the months from `from` to `to` (YYYY-MM, both included), in a base year,
 * or `null` when one of them isn't on file. Not rounded: laws round the average differently, or
 * not at all, so `getAverageIndex('2025-08', '2025-11', '2013')` is 135.485, not 135.49. The sum
 * is taken in hundredths, so the float noise of adding decimals doesn't creep in.
 *
 * Throws a `RangeError` for a month that isn't YYYY-MM, `to` before `from`, or a base not on file.
 */
export function getAverageIndex(
    from: string,
    to: string,
    base: CpiBase,
    kind: IndexKind = 'cpi',
): number | null {
    checkBase(base)
    const months = monthsBetween(from, to)
    let hundredths = 0
    for (const month of months) {
        const index = byMonth.get(month)?.[kind]?.[base]
        if (index === undefined) return null
        hundredths += Math.round(index * 100)
    }
    // Back to a decimal with at most a few digits: 54194 / 4 / 100 = 135.485
    return Number((hundredths / months.length / 100).toFixed(6))
}

/** The last month on file, YYYY-MM */
export function getLatestIndexMonth(): string {
    // Months are sorted and never empty (the schema and test/data.test.ts)
    const last = consumerPriceIndex.months.at(-1)
    /* v8 ignore start */
    if (!last) throw new Error('No consumer price index on file')
    /* v8 ignore stop */
    return last.month
}
