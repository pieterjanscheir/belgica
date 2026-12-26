import { describe, expect, it } from 'vitest'

import { builtDay, changeDays, missedDays } from '../scripts/dated-changes.ts'
import cantons from '../data/cantons.json'

describe('changeDays', () => {
    it('takes the day a record starts, and the day after its last', () => {
        const data = [
            { id: 'a', validTo: '2026-12-31' },
            { id: 'b', periods: [{ validFrom: '2027-03-01' }] },
            { id: 'c' },
        ]
        expect([...changeDays(data)]).toEqual(['2027-01-01', '2027-03-01'])
    })

    it('finds the day Dentergem moves to the canton of Waregem', () => {
        expect(changeDays(cantons)).toContain('2027-01-01')
    })
})

describe('missedDays', () => {
    const days = ['2027-01-01', '2026-07-01']

    it('is empty before the change, and for a site built on the day itself', () => {
        expect(missedDays(days, '2026-12-23', '2026-12-31')).toEqual([])
        expect(missedDays(days, '2027-01-01', '2027-01-01')).toEqual([])
    })

    it('has the change on the day itself, and later while the site is still the old one', () => {
        expect(missedDays(days, '2026-12-23', '2027-01-01')).toEqual(['2027-01-01'])
        expect(missedDays(days, '2026-12-23', '2027-01-05')).toEqual(['2027-01-01'])
    })
})

describe('builtDay', () => {
    it("reads the docs map's day and the explorer's", () => {
        expect(builtDay({ built: '2026-12-23' })).toBe('2026-12-23')
        expect(builtDay({ builtOn: '2026-12-23' })).toBe('2026-12-23')
    })

    it('refuses a file without one', () => {
        expect(() => builtDay({})).toThrow('No build day')
        expect(() => builtDay({ built: 'soon' })).toThrow('YYYY-MM-DD')
    })
})
