import { describe, expect, it } from 'vitest'

import {
    consumerPriceIndex,
    getAverageIndex,
    getIndex,
    getLatestIndexMonth,
    type CpiBase,
} from '../src/consumer-price-index'
import { proceduralIndemnities } from '../src/procedural-indemnities'

const { months } = consumerPriceIndex

describe('the consumer price index data', () => {
    it('has every month from January 2000, without gaps, in every base', () => {
        expect(months[0]?.month).toBe('2000-01')
        for (const [i, record] of months.entries()) {
            const previous = months[i - 1]
            if (!previous) continue
            const [y = 0, m = 0] = previous.month.split('-').map(Number)
            const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
            expect(record.month).toBe(next)
        }
        for (const month of months)
            expect(Object.keys(month.cpi).sort()).toEqual(['2004', '2013', '2025'])
    })

    it('has two decimals at most, as Statbel publishes the index', () => {
        for (const { cpi, health } of months)
            for (const value of [...Object.values(cpi), ...Object.values(health ?? {})])
                expect(Math.abs(value * 100 - Math.round(value * 100))).toBeLessThan(1e-6)
    })

    it('gives the starting index of the bailiffs’ tariff: 128.73 (KB 30 November 1976, art. 5)', () => {
        // "het gemiddeld indexcijfer der consumptieprijzen voor de periode augustus-september-
        // oktober-november 2023, namelijk 128,73 (Basis 2013)"
        expect(getAverageIndex('2023-08', '2023-11', '2013')?.toFixed(2)).toBe('128.73')
    })

    it('agrees with the indexations of the procedural indemnity, in base 2004', () => {
        // Each indexation by the formula takes the index of the month before it took effect
        for (const i of proceduralIndemnities.indexations) {
            if (i.method !== 'formula') continue
            const [y = 0, m = 0] = i.from.split('-').map(Number)
            const before = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
            expect(getIndex(before, '2004')).toBe(i.index)
        }
    })
})

describe('getIndex', () => {
    it('gives the index of a month in a base, or the health index', () => {
        expect(getIndex('2023-11', '2013')).toBe(128.89)
        expect(getIndex('2023-11', '2013', 'health')).toBe(128.55)
        expect(getIndex('2023-11', '2004')).toBe(157.76)
    })

    it('gives null for a month not on file', () => {
        expect(getIndex('1999-12', '2013')).toBeNull()
        expect(getIndex('2999-01', '2013')).toBeNull()
    })

    it('throws on a month that isn’t YYYY-MM or a base not on file', () => {
        expect(() => getIndex('2023-13', '2013')).toThrow(RangeError)
        expect(() => getIndex('2023-1', '2013')).toThrow(RangeError)
        expect(() => getIndex('2023-11', '1996' as CpiBase)).toThrow(
            /bases are 2004, 2013 and 2025/,
        )
    })
})

describe('getAverageIndex', () => {
    it('averages exactly, without rounding', () => {
        // 135.35, 134.95, 135.44 and 136.20: 135.485, halfway, so a law's own rounding decides
        expect(getAverageIndex('2025-08', '2025-11', '2013')).toBe(135.485)
        expect(getAverageIndex('2023-11', '2023-11', '2013')).toBe(128.89)
    })

    it('gives null when a month isn’t on file, and throws on a range backwards', () => {
        expect(getAverageIndex('1999-11', '2000-02', '2013')).toBeNull()
        expect(() => getAverageIndex('2023-11', '2023-08', '2013')).toThrow(RangeError)
        expect(() => getAverageIndex('2023-08', '2023-11', '2000' as CpiBase)).toThrow(RangeError)
    })

    it('runs over a year end', () => {
        const dec = getIndex('2023-12', '2013') ?? Number.NaN
        const jan = getIndex('2024-01', '2013') ?? Number.NaN
        expect(getAverageIndex('2023-12', '2024-01', '2013')).toBeCloseTo((dec + jan) / 2, 6)
    })
})

describe('getLatestIndexMonth', () => {
    it('is the last month on file', () => {
        expect(getLatestIndexMonth()).toBe(months.at(-1)?.month)
    })
})
