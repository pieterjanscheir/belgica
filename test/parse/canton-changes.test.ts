import { describe, expect, it } from 'vitest'

import {
    applyCantonChanges,
    CANTON_CHANGES,
    type CantonArea,
    type CantonChange,
} from '../../scripts/parse/canton-changes.ts'
import type { Canton } from '../../src/territory.ts'

const area = (text: string, ...ids: string[]) =>
    ({
        municipalities: ids.map((municipality) => ({ municipality })),
        territory: { nl: text, fr: text },
    }) as CantonArea

const canton = (id: string, { municipalities, territory }: CantonArea) =>
    ({
        id,
        arrondissement: 'west-vlaanderen',
        name: { nl: id, fr: id },
        municipalities,
        territory,
    }) as Canton

const change: CantonChange = {
    from: '2027-01-01',
    law: { numac: '1', title: 'A law', url: 'https://example.org/law', retrieved: '2026-12-22' },
    cantons: {
        a: { before: area('1, 2', '1', '2'), after: area('1', '1') },
        b: { before: area('3', '3'), after: area('2, 3', '2', '3') },
    },
}
const sources = [{ url: 'https://example.org/law', retrieved: '2026-12-22' }]
const other = canton('c', area('4', '4'))
const old = [canton('a', area('1, 2', '1', '2')), other, canton('b', area('3', '3'))]
const updated = [canton('a', area('1', '1')), other, canton('b', area('2, 3', '2', '3'))]

describe('applyCantonChanges', () => {
    it.each([
        ["doesn't include the law yet", old, /doesn't include it yet/],
        ['includes the law', updated, /the annex includes it$/],
    ])('gives the same versions whether the annex %s', (_, cantons, note) => {
        const result = applyCantonChanges(cantons, [change])
        expect(result.problems).toEqual([])
        expect(result.notes).toEqual([expect.stringMatching(note)])
        expect(result.cantons).toEqual([
            { ...old[0], validTo: '2026-12-31' },
            { ...updated[0], validFrom: '2027-01-01', sources },
            other,
            { ...old[2], validTo: '2026-12-31' },
            { ...updated[2], validFrom: '2027-01-01', sources },
        ])
        // The validity right after the id, as in every dataset
        expect(Object.keys(result.cantons[0] ?? {}).slice(0, 2)).toEqual(['id', 'validTo'])
    })

    it("takes the annex's own wording for the side the annex has", () => {
        const reworded = [canton('a', area('1 and 2', '1', '2')), canton('b', area('3', '3'))]
        const { cantons } = applyCantonChanges(reworded, [change])
        expect(cantons.map((c) => c.territory.nl)).toEqual(['1 and 2', '1', '3', '2, 3'])
    })

    it('keeps the sources a canton already has', () => {
        const german = { url: 'https://example.org/german', retrieved: '2026-10-21' }
        const [a, ...rest] = old as [Canton, ...Canton[]]
        const { cantons } = applyCantonChanges([{ ...a, sources: [german] }, ...rest], [change])
        expect(cantons[0]?.sources).toEqual([german])
        expect(cantons[1]?.sources).toEqual([german, ...sources])
    })

    it('stops when the annex has neither side, one of each, or no such canton', () => {
        const problems = (cantons: Canton[], changes = [change]) =>
            applyCantonChanges(cantons, changes).problems
        expect(problems([canton('a', area('9', '9')), canton('b', area('3', '3'))])).toEqual([
            expect.stringMatching(/gives canton a neither/),
        ])
        expect(problems([canton('a', area('1', '1')), canton('b', area('3', '3'))])).toEqual([
            expect.stringMatching(/for some cantons only/),
        ])
        expect(problems([canton('a', area('1', '1'))])).toEqual([
            expect.stringMatching(/no canton "b"/),
        ])
        expect(problems(old, [change, change])).toHaveLength(2)
    })
})

describe('the changes', () => {
    it('move municipalities without losing or doubling one', () => {
        for (const { cantons, law } of CANTON_CHANGES) {
            const ids = (side: 'before' | 'after') =>
                Object.values(cantons)
                    .flatMap((c) => c[side].municipalities.map((m) => m.municipality))
                    .sort()
            expect(ids('after'), law.title).toEqual(ids('before'))
        }
    })
})
