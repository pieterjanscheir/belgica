/**
 * The terms of the Judicial Code a writ or a remedy depends on: how long before the hearing a
 * summons has to be served, and how long a party has for opposition, appeal and cassation. The
 * lengths as the law sets them, not a deadline calculator: when a term starts, whose residence
 * extends it and what a special law changes depend on the case.
 */
import proceduralTermsData from '../data/procedural-terms.json'
import type {
    AbroadExtension,
    AbroadExtensionId,
    ProceduralTerm,
    ProceduralTermId,
    ProceduralTerms,
} from './schemas/procedural-terms'
import { pickVersion, versionsById, type Coverage, type OnDay } from './time'

export type {
    AbroadExtension,
    AbroadExtensionId,
    ProceduralTerm,
    ProceduralTermId,
    ProceduralTermLength,
    ProceduralTerms,
} from './schemas/procedural-terms'
export type { Coverage, OnDay, Validity } from './time'

/**
 * The procedural terms describe the law from 9 June 2018: the day the last change to one of the
 * articles the file is taken from came into force (art. 1051, by the law of 25 May 2018), by
 * the amendment notes on Justel. The lengths are older than that, but the file doesn't hold the
 * earlier texts. Lookups for an earlier day throw a `RangeError`.
 */
export const proceduralTermsCoverage: Coverage = { from: '2018-06-09' }

const DATASET = 'procedural terms'

// The data is validated against the zod schemas in ./schemas (test/schema.test.ts)
/** The terms and the extensions of art. 55, as the Judicial Code sets them */
export const proceduralTerms = proceduralTermsData as Readonly<ProceduralTerms>

// Copies, nested values included: a caller changing one doesn't change the data for the next
const copyTerm = (term: ProceduralTerm): ProceduralTerm => ({
    ...term,
    name: { ...term.name },
    length: { ...term.length },
    sources: term.sources.map((source) => ({ ...source })),
})
const copyExtension = (extension: AbroadExtension): AbroadExtension => ({
    ...extension,
    residence: { ...extension.residence },
    sources: extension.sources.map((source) => ({ ...source })),
})

// The lookups read their own copies: `Readonly` is shallow, so a caller can still change a
// record of the exported `proceduralTerms`, and that must not change what a lookup answers
const termsById = versionsById(proceduralTerms.terms.map(copyTerm))
const extensionsById = versionsById(proceduralTerms.abroadExtensions.map(copyExtension))

/** A term by its id: its length, its article and whether art. 55 and art. 50 extend it */
export function getProceduralTerm(id: ProceduralTermId): ProceduralTerm
/**
 * A term by its id, as on a given day (today by default). `undefined` for an unknown id or one
 * not in force that day. A day before the data's coverage throws a `RangeError`.
 */
export function getProceduralTerm(id: string, options?: OnDay): ProceduralTerm | undefined
export function getProceduralTerm(id: string, options?: OnDay): ProceduralTerm | undefined {
    const term = pickVersion(termsById.get(id), options, proceduralTermsCoverage, DATASET)
    return term && copyTerm(term)
}

/**
 * One case of art. 55 by its id: the days a term is extended by for a party without domicile,
 * residence or elected domicile in Belgium. Which case a country falls under isn't in the data:
 * the article names the United Kingdom and, for the rest, no countries.
 */
export function getAbroadExtension(id: AbroadExtensionId): AbroadExtension
/**
 * One case of art. 55 by its id, as on a given day (today by default). `undefined` for an
 * unknown id or one not in force that day. A day before the data's coverage throws a
 * `RangeError`.
 */
export function getAbroadExtension(id: string, options?: OnDay): AbroadExtension | undefined
export function getAbroadExtension(id: string, options?: OnDay): AbroadExtension | undefined {
    const extension = pickVersion(extensionsById.get(id), options, proceduralTermsCoverage, DATASET)
    return extension && copyExtension(extension)
}
