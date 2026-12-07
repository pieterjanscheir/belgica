import { z } from 'zod'
import { bilingualSchema, sourceRefSchema, validityShape } from './common.ts'

/** The terms on file: three for appearing at a hearing, three for bringing a remedy */
export const proceduralTermIdSchema = z.enum([
    'summons',
    'summons-summary-proceedings',
    'appearance-on-appeal',
    'opposition',
    'appeal',
    'cassation',
])
/** The terms on file: three for appearing at a hearing, three for bringing a remedy */
export type ProceduralTermId = z.infer<typeof proceduralTermIdSchema>

/** How long a term runs: a number of days, or of months (counted as art. 54 Judicial Code says) */
export const proceduralTermLengthSchema = z.strictObject({
    amount: z.int().min(1),
    unit: z.enum(['days', 'months']),
})
/** How long a term runs: a number of days, or of months (counted as art. 54 Judicial Code says) */
export type ProceduralTermLength = z.infer<typeof proceduralTermLengthSchema>

/** One term of the Judicial Code: its length, and whether art. 55 and art. 50 extend it */
export const proceduralTermSchema = z.strictObject({
    id: proceduralTermIdSchema,
    /**
     * 'appearance': the time that has to lie between the service (or notification) of the writ
     * and the hearing. 'remedy': the time to bring the remedy, from the service or notification
     * of the decision, on pain of forfeiture (art. 860, second paragraph).
     */
    type: z.enum(['appearance', 'remedy']),
    /**
     * The term in the words of its article, in Dutch and French. Art. 1035 only says 'termijn
     * van dagvaarding' / 'délai de citation': there the procedure is added.
     */
    name: bilingualSchema,
    /** The article of the Judicial Code that sets the term, as cited in Dutch: 'art. 707' */
    article: z.string(),
    length: proceduralTermLengthSchema,
    /**
     * Whether the term is longer, by the days of art. 55, for a party without domicile,
     * residence or elected domicile in Belgium. Which party, and when it doesn't apply, is in the
     * term's own article (and art. 709 for the summons).
     */
    extendedAbroad: z.boolean(),
    /**
     * Whether a term that starts and ends in the judicial holidays runs until the fifteenth day
     * of the new judicial year, 15 September (art. 50, second paragraph)
     */
    extendedOverJudicialHolidays: z.boolean(),
    /**
     * The parts of the Judicial Code on Justel the record is taken from: the part with the
     * term's own article, and part I for art. 50 and 55
     */
    sources: z.array(sourceRefSchema).min(1),
    ...validityShape,
})
/** One term of the Judicial Code: its length, and whether art. 55 and art. 50 extend it */
export type ProceduralTerm = z.infer<typeof proceduralTermSchema>

/** The three cases of art. 55, by where the party lives */
export const abroadExtensionIdSchema = z.enum([
    'neighbouring-country-or-united-kingdom',
    'other-european-country',
    'other-continent',
])
/** The three cases of art. 55, by where the party lives */
export type AbroadExtensionId = z.infer<typeof abroadExtensionIdSchema>

/** One case of art. 55: where the party lives, and the days its terms are extended by */
export const abroadExtensionSchema = z.strictObject({
    id: abroadExtensionIdSchema,
    /** Where the party lives, in the words of art. 55, in Dutch and French */
    residence: bilingualSchema,
    /** The days added to the term */
    days: z.int().min(1),
    /** Part I of the Judicial Code on Justel, which holds art. 55 */
    sources: z.array(sourceRefSchema).min(1),
    ...validityShape,
})
/** One case of art. 55: where the party lives, and the days its terms are extended by */
export type AbroadExtension = z.infer<typeof abroadExtensionSchema>

/** The procedural terms data file: the terms and the extensions of art. 55 */
export const proceduralTermsSchema = z.strictObject({
    description: z.string(),
    /** The articles of the Judicial Code the file is taken from */
    legalBasis: z.string(),
    terms: z.array(proceduralTermSchema).length(6),
    abroadExtensions: z.array(abroadExtensionSchema).length(3),
})
/** The procedural terms data file: the terms and the extensions of art. 55 */
export type ProceduralTerms = z.infer<typeof proceduralTermsSchema>
