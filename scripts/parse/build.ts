/**
 * Rebuilds the scraped datasets in data/ from the snapshots of the official sources.
 *
 *     node scripts/parse/build.ts        # reads $SOURCES_DIR, or .sources/
 *
 * Prints what it couldn't read. Fails, and writes nothing, when a page can't be placed (a court
 * without a canton, an unknown kind of court), a canton or an arrondissement has no court or no
 * boundary in the NGI's file, a postal code points at an unknown municipality or a municipality has no postal
 * code: those need a person. Signs that the cantons may have changed, which `pnpm build:cantons`
 * has to pick up by hand, are printed as "canton signal:" lines (canton-signals.ts, and
 * annex-amendments.ts for the laws that change the annex).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

import type { ProceduralIndemnities } from '../../src/procedural-indemnities.ts'
import type { Canton, Municipality } from '../../src/territory.ts'
import { Snapshots } from '../sources/store.ts'
import {
    buildArrondissementBoundaries,
    buildCantonBoundaries,
    stringifyBoundaries,
} from './boundaries.ts'
import { annexSignals, readAnnexAmendments, readAnnexVersion } from './annex-amendments.ts'
import { cantonSignals } from './canton-signals.ts'
import { buildCourtLocations } from './court-locations.ts'
import { buildConsumerPriceIndex } from './consumer-price-index.ts'
import { addIndexations, buildIndexations } from './cpi.ts'
import { buildCourts } from './courts.ts'
import { buildHousesOfJustice, buildPrisons } from './places.ts'
import { buildPoliceZones } from './police-zones.ts'
import { buildPostalCodes, linkMunicipalities, municipalityResolver } from './postal-codes.ts'
import { buildRegionsAndProvinces, readRefnisRows } from './refnis.ts'
import { carryOver, walkDay, type Dated } from './retire.ts'
import type {
    ArrondissementBoundary,
    CantonBoundary,
    Court,
    CourtLocation,
    HouseOfJustice,
    PoliceZone,
    Prison,
} from './types.ts'

const root = process.env['SOURCES_DIR'] ?? '.sources'

// First: the laws that change the annex need none of the builders below, so one of them
// stopping the build doesn't keep them out of the cantons issue
for (const line of annexSignals({ ...readAnnexAmendments(root), version: readAnnexVersion() }))
    console.warn(`canton signal: ${line}`)

const municipalities = JSON.parse(
    readFileSync('data/municipalities.json', 'utf8'),
) as Municipality[]
const { postalCodes, problems: postalCodeProblems } = buildPostalCodes(root, municipalities)

// Every address links to its municipality through its postal code (#28)
const resolve = municipalityResolver(postalCodes, municipalities)
const { courts: builtCourts, report } = buildCourts(root)
const { records: freshCourts, unresolved: courtAddresses } = linkMunicipalities(
    builtCourts,
    resolve,
)
const built = { prisons: buildPrisons(root), houses: buildHousesOfJustice(root) }
const { records: freshPrisons, unresolved: prisonAddresses } = linkMunicipalities(
    built.prisons.prisons,
    resolve,
)
const { records: freshHouses, unresolved: houseAddresses } = linkMunicipalities(
    built.houses.houses,
    resolve,
)
const prisonProblems = built.prisons.problems
const houseProblems = built.houses.problems
const { boundaries: freshBoundaries, report: boundaryReport } = buildCantonBoundaries(root)
const { boundaries: freshArrondissementBoundaries, report: arrondissementReport } =
    buildArrondissementBoundaries(root, freshBoundaries)
const cantons = JSON.parse(readFileSync('data/cantons.json', 'utf8')) as Canton[]
const { locations: freshLocations, report: locationReport } = buildCourtLocations(
    root,
    cantons,
    freshCourts,
)
const { zones: freshPoliceZones, problems: policeZoneProblems } = buildPoliceZones(
    root,
    municipalities.map((m) => m.id),
)
// The procedural indemnity is built by hand, but a new indexation follows from Statbel's index
const indemnities = JSON.parse(
    readFileSync('data/procedural-indemnities.json', 'utf8'),
) as ProceduralIndemnities
const indexations = buildIndexations(root, indemnities)
for (const line of indexations.notes) console.warn(line)
for (const i of indexations.due)
    console.warn(`indexation: from ${i.from}, index ${i.index} reached ${i.threshold}`)
// The index itself, in the bases 2004, 2013 and 2025, from Statbel's open-data file
const consumerPriceIndex = buildConsumerPriceIndex(root)
for (const line of consumerPriceIndex.notes) console.warn(line)
// Their validity comes from Statbel's register itself, so they aren't carried over below
const { regions, provinces } = buildRegionsAndProvinces(root)

// A record a source no longer lists is retired with a validTo, never deleted (retire.ts)
const previous = <T extends Dated>(file: string): T[] =>
    existsSync(`data/${file}.json`) ?
        (JSON.parse(readFileSync(`data/${file}.json`, 'utf8')) as T[])
    :   []
const day = (source: string) => walkDay(new Snapshots(root, source).entries())
const courts = carryOver(previous<Court>('courts'), freshCourts, day('courts'))
// A page that changes shape loses its details without an error (the court of appeal of Ghent did
// on 5 December 2026): the data pull request says so
const version = (c: Court) => `${c.id}|${c.validFrom ?? ''}`
const before = new Map(previous<Court>('courts').map((c) => [version(c), c]))
for (const court of courts) {
    const old = before.get(version(court))
    const lost = [
        ...(old?.address && !court.address ? ['address'] : []),
        ...(old && old.contacts.length > 0 && court.contacts.length === 0 ? ['contacts'] : []),
        ...(old?.openingHoursText && !court.openingHoursText ? ['opening hours'] : []),
    ]
    if (lost.length > 0) console.warn(`unreadable: ${court.id} lost its ${lost.join(', ')}`)
}
const prisons = carryOver(previous<Prison>('prisons'), freshPrisons, day('prisons'))
const houses = carryOver(
    previous<HouseOfJustice>('houses-of-justice'),
    freshHouses,
    day('houses-of-justice'),
)
const boundaries = carryOver(
    previous<CantonBoundary>('canton-boundaries'),
    freshBoundaries,
    day('ngi'),
)
const arrondissementBoundaries = carryOver(
    previous<ArrondissementBoundary>('arrondissement-boundaries'),
    freshArrondissementBoundaries,
    day('ngi'),
)
const locations = carryOver(previous<CourtLocation>('court-locations'), freshLocations, day('ngi'))
const policeZones = carryOver(
    previous<PoliceZone>('police-zones'),
    freshPoliceZones,
    day('police-zones'),
)
for (const line of [...prisonProblems, ...houseProblems]) console.warn(`unreadable: ${line}`)
for (const line of [...courtAddresses, ...prisonAddresses, ...houseAddresses])
    console.warn(`unreadable: ${line}`)
for (const line of locationReport.moved) console.warn(`no location: ${line}`)
for (const line of boundaryReport.corrections ?? []) console.warn(`correction: ${line}`)
for (const line of cantonSignals({
    previousBoundaries: previous<CantonBoundary>('canton-boundaries'),
    boundaries: freshBoundaries,
    refnis: readRefnisRows(root).rows,
    municipalities,
}))
    console.warn(`canton signal: ${line}`)

const problems = [
    ...postalCodeProblems,
    ...report.unmatched,
    ...report.conflicts,
    ...report.cantonsWithoutCourt.map((id) => `canton ${id} has no court`),
    ...report.eclisWithoutCourt.map((id) => `the ECLI table has ${id}, the sources don't`),
    ...report.courtsWithoutJurisdiction.map(
        (id) => `${id} is on the portal, but not in the law table`,
    ),
    ...report.jurisdictionsWithoutCourt.map((id) => `the law table has ${id}, the sources don't`),
    ...report.divisionAreasWithoutCourt.map(
        (id) => `the division areas have ${id}, the sources don't`,
    ),
    ...boundaryReport.unmatched,
    ...boundaryReport.missing.map((id) => `canton ${id} has no boundary in the NGI's file`),
    ...arrondissementReport.unmatched,
    ...arrondissementReport.missing.map(
        (id) => `arrondissement ${id} has no boundary in the NGI's file`,
    ),
    ...locationReport.unmatched,
    ...policeZoneProblems,
    ...indexations.problems,
    ...consumerPriceIndex.problems,
]
for (const line of report.unreadable) console.warn(`unreadable: ${line}`)
const withoutAddress = courts.filter((c) => !c.address).map((c) => c.id)
console.warn(`${courts.length} courts; without a single address: ${withoutAddress.join(', ')}`)

if (problems.length > 0) {
    for (const line of problems) console.error(line)
    process.exit(1)
}
const write = (file: string, data: unknown) => {
    writeFileSync(`data/${file}.json`, JSON.stringify(data, null, 2) + '\n')
}
write('courts', courts)
write('prisons', prisons)
write('houses-of-justice', houses)
write('postal-codes', postalCodes)
writeFileSync('data/canton-boundaries.json', stringifyBoundaries(boundaries))
writeFileSync('data/arrondissement-boundaries.json', stringifyBoundaries(arrondissementBoundaries))
write('court-locations', locations)
write('police-zones', policeZones)
write('regions', regions)
write('provinces', provinces)
if (consumerPriceIndex.data) write('consumer-price-index', consumerPriceIndex.data)
if (indexations.due.length > 0) {
    const file = 'data/procedural-indemnities.json'
    writeFileSync(file, await addIndexations(readFileSync(file, 'utf8'), indexations.due, file))
}
