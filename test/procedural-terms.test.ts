import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { abroadExtensionIdSchema, proceduralTermIdSchema } from '../src/schemas'
import {
    getAbroadExtension,
    getProceduralTerm,
    proceduralTerms,
    proceduralTermsCoverage,
    type ProceduralTermId,
} from '../src/procedural-terms'

const { terms, abroadExtensions } = proceduralTerms

/**
 * The sentences of the Judicial Code the file is taken from, copied from Justel on 2026-12-06
 * (part I, numac 1967101052, text updated to 02-04-2026; part IV, numac 1967101055, text updated
 * to 27-10-2026), without Justel's amendment marks. Copied, never derived from the data, so the
 * tests below check each value against the words of the law.
 */
const CODE: Record<ProceduralTermId, { nl: string; fr: string; abroad: string }> = {
    summons: {
        nl: 'De gewone termijn van dagvaarding voor hen die hun woon- of verblijfplaats hebben in België, is acht dagen.',
        fr: 'Le délai ordinaire des citations pour ceux qui ont leur domicile ou leur résidence en Belgique est de huitaine.',
        // Art. 709
        abroad: 'Voor hen die noch woonplaats, noch verblijfplaats noch gekozen woonplaats hebben in België, wordt de termijn verlengd zoals bepaald is in artikel 55, behalve wanneer de dagvaarding aan hun persoon in België is betekend.',
    },
    'summons-summary-proceedings': {
        nl: 'De termijn van dagvaarding bedraagt ten minste twee dagen.',
        fr: 'Le délai de citation est au moins de deux jours.',
        abroad: 'Heeft de verweerder geen woon- of verblijfplaats of geen gekozen woonplaats in België, dan wordt de termijn verlengd overeenkomstig artikel 55.',
    },
    'appearance-on-appeal': {
        nl: 'De gewone termijn van verschijning in hoger beroep voor hen die hun woonplaats of verblijfplaats in België hebben, is vijftien dagen.',
        fr: 'Le délai ordinaire de comparution en appel pour ceux qui ont leur domicile ou leur résidence en Belgique, est de quinze jours.',
        abroad: 'In de andere gevallen wordt de termijn verlengd zoals bepaald in artikel 55.',
    },
    opposition: {
        nl: 'Onder voorbehoud van termijnen die worden bepaald in supranationale en internationale bepalingen, is de termijn om verzet aan te tekenen één maand te rekenen vanaf de betekening van het vonnis of de kennisgeving ervan overeenkomstig artikel 792, tweede en derde lid.',
        fr: "Sous réserve des délais prévus dans des dispositions impératives supranationales et internationales, le délai d'opposition est d'un mois, à partir de la signification du jugement ou de la notification de celui-ci faite conformément à l'article 792, alinéa 2 et 3.",
        abroad: 'Heeft de niet verschenen partij geen woon- of verblijfplaats of geen gekozen woonplaats in België, dan wordt de termijn van verzet verlengd overeenkomstig artikel 55.',
    },
    appeal: {
        nl: 'Onder voorbehoud van termijnen die worden voorzien in supranationale en internationale bepalingen, is de termijn om hoger beroep aan te tekenen één maand, te rekenen vanaf de betekening van het vonnis of de kennisgeving ervan overeenkomstig artikel 792, tweede en derde lid.',
        fr: "Sous réserve des délais prévus dans des dispositions impératives supranationales et internationales, le délai pour interjeter appel est d'un mois à partir de la signification du jugement ou de la notification de celui-ci faite conformément à l'article 792, alinéa 2 et 3.",
        abroad: 'Heeft een van de partijen aan wie of op wier verzoek het vonnis is betekend, geen woon- of verblijfplaats of geen gekozen woonplaats in België, dan wordt de termijn van hoger beroep verlengd overeenkomstig artikel 55.',
    },
    cassation: {
        nl: 'Behoudens wanneer de wet een kortere termijn bepaalt, is de termijn om zich in cassatie te voorzien drie maanden te rekenen van de dag waarop de bestreden beslissing is betekend of van de dag van de kennisgeving ervan overeenkomstig artikel 792, tweede en derde lid.',
        fr: "Hormis les cas où la loi établit un délai plus court, le délai pour introduire le pourvoi en cassation est de trois mois à partir du jour de la signification de la décision attaquée ou de la notification de celle-ci faite conformément à l'article 792, alinéa 2 et 3.",
        abroad: 'Indien de eiser geen woon- of verblijfplaats of geen gekozen woonplaats heeft in België, wordt de in het eerste lid bepaalde termijn verlengd overeenkomstig artikel 55.',
    },
}

/** Art. 50, second paragraph */
const ARTICLE_50 =
    'Indien de termijn van hoger beroep of verzet voorzien in de artikelen 1048 en 1051 en 1253quater, c) en d) binnen de gerechtelijke vakantie begint te lopen en ook verstrijkt, wordt hij verlengd tot de vijftiende dag van het nieuw gerechtelijk jaar.'

/** Art. 55 */
const ARTICLE_55 = {
    nl: [
        '1° vijftien dagen, wanneer de partij in een aangrenzend land of in het Verenigd Koninkrijk van Groot-Brittannië verblijft;',
        '2° dertig dagen, wanneer zij in een ander land van Europa verblijft;',
        '3° tachtig dagen, wanneer zij in een ander werelddeel verblijft.',
    ],
    fr: [
        '1° de quinze jours, lorsque la partie réside dans un pays limitrophe ou dans le Royaume-Uni de Grande-Bretagne;',
        "2° de trente jours, lorsqu'elle réside dans un autre pays d'Europe;",
        "3° de quatre-vingts jours, lorsqu'elle réside dans une autre partie du monde.",
    ],
}

/** How the code writes each length */
const WORDS: Record<string, { nl: string; fr: string }> = {
    '2 days': { nl: 'twee dagen', fr: 'deux jours' },
    '8 days': { nl: 'acht dagen', fr: 'huitaine' },
    '15 days': { nl: 'vijftien dagen', fr: 'quinze jours' },
    '30 days': { nl: 'dertig dagen', fr: 'trente jours' },
    '80 days': { nl: 'tachtig dagen', fr: 'quatre-vingts jours' },
    '1 months': { nl: 'één maand', fr: 'un mois' },
    '3 months': { nl: 'drie maanden', fr: 'trois mois' },
}

describe('data/procedural-terms.json', () => {
    it('has every term and every extension once, in the order of the ids', () => {
        expect(terms.map((t) => t.id)).toEqual(proceduralTermIdSchema.options)
        expect(abroadExtensions.map((e) => e.id)).toEqual(abroadExtensionIdSchema.options)
    })

    it.each(terms.map((t) => [t.id, t] as const))(
        '%s has the length its article gives, in Dutch and French',
        (id, term) => {
            const words = WORDS[`${term.length.amount} ${term.length.unit}`]
            expect(words, id).toBeDefined()
            expect(CODE[id].nl).toContain(words?.nl)
            expect(CODE[id].fr).toContain(words?.fr)
        },
    )

    it.each(terms.map((t) => [t.id, t] as const))(
        '%s is named in the words of its article',
        (id, term) => {
            // Art. 1035 names no procedure: the data adds it
            const added = id === 'summons-summary-proceedings'
            expect(CODE[id].nl).toContain(
                added ? term.name.nl.replace(' in kort geding', '') : term.name.nl,
            )
            expect(CODE[id].fr).toContain(
                added ? term.name.fr.replace(' en référé', '') : term.name.fr,
            )
        },
    )

    it('cites the article each sentence is in', () => {
        expect(Object.fromEntries(terms.map((t) => [t.id, t.article]))).toEqual({
            summons: 'art. 707',
            'summons-summary-proceedings': 'art. 1035, tweede lid, en 1040',
            'appearance-on-appeal': 'art. 1062',
            opposition: 'art. 1048',
            appeal: 'art. 1051',
            cassation: 'art. 1073',
        })
    })

    it('marks a term as extended abroad when its article sends to art. 55', () => {
        for (const term of terms)
            expect(CODE[term.id].abroad.includes('artikel 55'), term.id).toBe(term.extendedAbroad)
    })

    it('extends over the judicial holidays the terms art. 50 names: opposition and appeal', () => {
        for (const term of terms) {
            const number = term.article.replace('art. ', '')
            expect(ARTICLE_50.includes(number), term.id).toBe(term.extendedOverJudicialHolidays)
        }
        expect(terms.filter((t) => t.extendedOverJudicialHolidays).map((t) => t.id)).toEqual([
            'opposition',
            'appeal',
        ])
    })

    it('has the appearance terms in days and the remedy terms in months', () => {
        for (const term of terms)
            expect(term.length.unit, term.id).toBe(term.type === 'appearance' ? 'days' : 'months')
    })

    it('has the three extensions of art. 55, in its words', () => {
        abroadExtensions.forEach((extension, i) => {
            const words = WORDS[`${extension.days} days`]
            expect(ARTICLE_55.nl[i]).toContain(words?.nl)
            expect(ARTICLE_55.fr[i]).toContain(words?.fr)
            expect(ARTICLE_55.nl[i]).toContain(extension.residence.nl)
            expect(ARTICLE_55.fr[i]).toContain(extension.residence.fr)
        })
        expect(abroadExtensions.map((e) => e.days)).toEqual([15, 30, 80])
    })
})

describe('provenance', () => {
    const PART_I = 'https://www.ejustice.just.fgov.be/eli/wet/1967/10/10/1967101052/justel'
    const PART_IV = 'https://www.ejustice.just.fgov.be/eli/wet/1967/10/10/1967101055/justel'

    it('gives every term the part with its article, and part I for art. 50 and 55', () => {
        for (const term of terms)
            expect(term.sources, term.id).toEqual([
                { url: PART_IV, retrieved: '2026-12-06' },
                { url: PART_I, retrieved: '2026-12-06' },
            ])
    })

    it('gives every extension part I, which holds art. 55', () => {
        for (const extension of abroadExtensions)
            expect(extension.sources, extension.id).toEqual([
                { url: PART_I, retrieved: '2026-12-06' },
            ])
    })
})

describe('coverage', () => {
    // The last change Justel notes on one of the articles: art. 1051, by the law of
    // 25 May 2018 (W 2018-05-25/02, art. 41), in force on 9 June 2018
    it('starts the day the last change to one of the articles came into force', () => {
        expect(proceduralTermsCoverage.from).toBe('2018-06-09')
    })

    it('matches datapackage.json', () => {
        const { resources } = JSON.parse(readFileSync('datapackage.json', 'utf8')) as {
            resources: { name: string; temporalCoverage?: { start: string } }[]
        }
        expect(resources.find((r) => r.name === 'procedural-terms')?.temporalCoverage?.start).toBe(
            proceduralTermsCoverage.from,
        )
    })

    it('has no record that starts or ends: each applied since before the coverage', () => {
        for (const record of [...terms, ...abroadExtensions]) {
            expect(record.validFrom, record.id).toBeUndefined()
            expect(record.validTo, record.id).toBeUndefined()
        }
    })
})

describe('getProceduralTerm', () => {
    it('finds a term by its id', () => {
        expect(getProceduralTerm('summons').length).toEqual({ amount: 8, unit: 'days' })
        expect(getProceduralTerm('appeal')).toMatchObject({
            type: 'remedy',
            article: 'art. 1051',
            length: { amount: 1, unit: 'months' },
            extendedAbroad: true,
            extendedOverJudicialHolidays: true,
        })
        expect(getProceduralTerm('cassation').length).toEqual({ amount: 3, unit: 'months' })
    })

    it('gives undefined for an unknown id', () => {
        expect(getProceduralTerm('third-party-opposition' as string)).toBeUndefined()
    })

    it('finds a term as on a day in the coverage', () => {
        expect(getProceduralTerm('appeal', { on: '2020-03-02' })?.length.amount).toBe(1)
        expect(getProceduralTerm('appeal', { on: proceduralTermsCoverage.from })?.id).toBe('appeal')
    })

    it('throws a RangeError for a day before the coverage, or a day that is not one', () => {
        expect(() => getProceduralTerm('appeal', { on: '2018-06-08' })).toThrow(RangeError)
        expect(() => getProceduralTerm('appeal', { on: '2020-3-2' })).toThrow(RangeError)
    })

    it("answers from its own copy: changing the exported data doesn't change a lookup", () => {
        const summons = proceduralTerms.terms[0]
        expect(summons?.id).toBe('summons')
        if (!summons) return
        const { amount } = summons.length
        try {
            summons.length.amount = 1
            expect(getProceduralTerm('summons').length.amount).toBe(8)
        } finally {
            summons.length.amount = amount
        }
    })

    it("returns copies: changing one doesn't change the next call", () => {
        const term = getProceduralTerm('summons')
        term.length.amount = 1
        term.name.nl = 'x'
        term.sources.length = 0
        expect(getProceduralTerm('summons').length.amount).toBe(8)
        expect(getProceduralTerm('summons').name.nl).toBe('gewone termijn van dagvaarding')
        expect(getProceduralTerm('summons').sources).toHaveLength(2)
    })
})

describe('getAbroadExtension', () => {
    it('finds a case of art. 55 by its id', () => {
        expect(getAbroadExtension('neighbouring-country-or-united-kingdom').days).toBe(15)
        expect(getAbroadExtension('other-european-country').days).toBe(30)
        expect(getAbroadExtension('other-continent').days).toBe(80)
    })

    it('gives undefined for an unknown id', () => {
        expect(getAbroadExtension('france' as string)).toBeUndefined()
    })

    it('finds a case as on a day, and throws a RangeError before the coverage', () => {
        expect(getAbroadExtension('other-continent', { on: '2020-03-02' })?.days).toBe(80)
        expect(() => getAbroadExtension('other-continent', { on: '2018-06-08' })).toThrow(
            RangeError,
        )
    })

    it("answers from its own copy: changing the exported data doesn't change a lookup", () => {
        const first = proceduralTerms.abroadExtensions[0]
        expect(first?.id).toBe('neighbouring-country-or-united-kingdom')
        if (!first) return
        const { days } = first
        try {
            first.days = 1
            expect(getAbroadExtension('neighbouring-country-or-united-kingdom').days).toBe(15)
        } finally {
            first.days = days
        }
    })

    it("returns copies: changing one doesn't change the next call", () => {
        const extension = getAbroadExtension('other-continent')
        extension.residence.fr = 'x'
        extension.sources.length = 0
        expect(getAbroadExtension('other-continent').residence.fr).toBe(
            'dans une autre partie du monde',
        )
        expect(getAbroadExtension('other-continent').sources).toHaveLength(1)
    })
})
