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

export type {
    AbroadExtension,
    AbroadExtensionId,
    ProceduralTerm,
    ProceduralTermId,
    ProceduralTermLength,
    ProceduralTerms,
} from './schemas/procedural-terms'

// The data is validated against the zod schemas in ./schemas (test/schema.test.ts)
/** The terms and the extensions of art. 55, as the Judicial Code sets them */
export const proceduralTerms = proceduralTermsData as Readonly<ProceduralTerms>

const termsById = new Map(proceduralTerms.terms.map((term) => [term.id, term]))
const extensionsById = new Map(proceduralTerms.abroadExtensions.map((e) => [e.id, e]))

// Copies, names included: a caller changing one doesn't change the data for the next
const copyTerm = (term: ProceduralTerm): ProceduralTerm => ({
    ...term,
    name: { ...term.name },
    length: { ...term.length },
})
const copyExtension = (extension: AbroadExtension): AbroadExtension => ({
    ...extension,
    residence: { ...extension.residence },
})

/** A term by its id: its length, its article and whether art. 55 and art. 50 extend it */
export function getProceduralTerm(id: ProceduralTermId): ProceduralTerm
/** A term by its id; `undefined` for an unknown id */
export function getProceduralTerm(id: string): ProceduralTerm | undefined
export function getProceduralTerm(id: string): ProceduralTerm | undefined {
    const term = termsById.get(id as ProceduralTermId)
    return term && copyTerm(term)
}

/**
 * One case of art. 55 by its id: the days a term is extended by for a party without domicile,
 * residence or elected domicile in Belgium. Which case a country falls under isn't in the data:
 * the article names no countries.
 */
export function getAbroadExtension(id: AbroadExtensionId): AbroadExtension
/** One case of art. 55 by its id; `undefined` for an unknown id */
export function getAbroadExtension(id: string): AbroadExtension | undefined
export function getAbroadExtension(id: string): AbroadExtension | undefined {
    const extension = extensionsById.get(id as AbroadExtensionId)
    return extension && copyExtension(extension)
}
