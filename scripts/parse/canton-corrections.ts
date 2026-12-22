/**
 * Corrections to the NGI's canton boundaries, for a law that moved an area from one canton to
 * another and that the NGI hasn't drawn yet. The law is what counts: until the NGI catches up,
 * the build moves the area itself.
 *
 * Each correction names a sub-municipality (deelgemeente, the former municipality before the
 * 1977 mergers) or a whole municipality, whose outline is kept in scripts/parse/corrections/, made from Statbel's
 * statistical sectors by `pnpm build:correction-areas`. The part of that outline that lies in the
 * `from` canton moves to the `to` canton, so the cantons still cover Belgium once, without gaps or
 * overlaps. Where the NGI's line and Statbel's differ by a few metres, the cut leaves slivers of
 * the `from` canton behind along the area; those go with it.
 *
 * Once the NGI's `from` canton no longer holds the area, the correction does nothing. When the
 * `to` canton holds it, the build says the correction can be removed; when it doesn't, the NGI
 * drew the area somewhere else, and the build stops.
 *
 * A correction with a `since` is for a law that applies from a day the boundaries cover: both
 * cantons get a version until the day before, with the area in the `from` canton, and one from
 * that day on, with the area in the `to` canton. The NGI's file has one of the two, and the build
 * makes the other, so such a correction stays when the NGI catches up (canton-changes.ts does the
 * same for the cantons themselves).
 */
import { readFileSync } from 'node:fs'
import polygonClipping from 'polygon-clipping'

import { area, signedArea } from './boundaries.ts'
import type { MultiPolygonRings, Position } from './geopackage.ts'
import { dated, dayBefore } from './retire.ts'
import type { CantonBoundary, MultiPolygon } from './types.ts'

/** Where the outlines of the sub-municipalities come from */
export const STATBEL_SECTORS =
    'https://statbel.fgov.be/sites/default/files/files/opendata/Statistische%20sectoren/sh_statbel_statistical_sectors_3812_20260101.geojson.zip'
export interface CantonCorrection {
    /** The canton the NGI still draws the area in */
    from: string
    /** The canton the law puts it in */
    to: string
    /** The first day the law applies, for a day the boundaries cover (cantonBoundariesCoverage) */
    since?: string
    /**
     * What moved: the code Statbel gives the sub-municipality (`cd_sub_munty`, '44021L') or the
     * whole municipality (its REFNIS code, '37002'), and its name
     */
    place: { code: string; name: string }
    /** The law that moved it, and where to read it */
    law: { title: string; url: string }
    /** The day the outline was made from STATBEL_SECTORS, and the law last checked */
    retrieved: string
}

export const CANTON_CORRECTIONS: readonly CantonCorrection[] = [
    {
        // Bijvoegsel art. 1, afdeling 6, 13° and 14°, as amended by art. 90, 3° and 4°, of the
        // law of 15 May 2024 on the digitalisation of justice (in force on 1 January 2025): the
        // words "de deelgemeente Mariakerke," leave the second canton and "De deelgemeente
        // Mariakerke, het" opens the third
        from: 'gent-2',
        to: 'gent-3',
        place: { code: '44021L', name: 'Mariakerke' },
        law: {
            title: 'Wet van 15 mei 2024, art. 90',
            url: 'https://www.ejustice.just.fgov.be/eli/wet/2024/05/15/2024004698/justel',
        },
        retrieved: '2026-11-04',
    },
    {
        // Bijvoegsel art. 1, afdeling 7, 7° and 16°, as amended by art. 2 of the law of
        // 9 December 2026: Dentergem leaves the canton of Tielt for that of Waregem
        from: 'tielt',
        to: 'waregem',
        since: '2027-01-01',
        place: { code: '37002', name: 'Dentergem' },
        law: {
            title: 'Wet van 9 december 2026, art. 2',
            url: 'https://www.ejustice.just.fgov.be/eli/wet/2026/12/09/2026009528/staatsblad',
        },
        retrieved: '2026-12-22',
    },
]

/** The file that holds a place's outline, by its Statbel code */
export const correctionAreaPath = (code: string) =>
    new URL(`corrections/${code}.json`, import.meta.url)

/** A place's outline, as `pnpm build:correction-areas` wrote it */
export function readCorrectionArea(code: string): MultiPolygon {
    return JSON.parse(readFileSync(correctionAreaPath(code), 'utf8')) as MultiPolygon
}

/**
 * A piece the cut leaves of the `from` canton is a sliver, and goes with the area, when it
 * borders the area that moved and is smaller than this fraction of it
 */
const SLIVER = 0.01

/**
 * Below this fraction of the outline in the `from` canton, the NGI may have caught up. Statbel's
 * and the NGI's lines differ by a few metres: for Mariakerke, 0.7% of Statbel's outline lies
 * outside the NGI's Gent 2 while the NGI still draws all of it there.
 */
const CAUGHT_UP = 0.01

/**
 * The fraction of the outline the `to` canton must hold before the build says the NGI has
 * caught up; less, and the NGI drew the area somewhere else, which the build reports
 */
const ARRIVED = 1 - 5 * CAUGHT_UP

/** The size of a cell of the grid restoreVertices finds points with, in degrees */
const CELL = 0.001

/**
 * How far from an edge a point may lie and still be on it, in degrees: far below the 7 decimals
 * the coordinates are rounded to, so it only absorbs the error of the arithmetic
 */
const ON_EDGE = 1e-10

/**
 * Puts back the points of `originals` that lie on an edge of the cut polygons. polygon-clipping
 * drops a point that lies exactly on the line between its neighbours, but the canton next door
 * keeps it, and the two borders no longer meet point for point: joined, they leave a sliver
 * (for Mariakerke, a metre at Gent 2's border with Oudenaarde). The coordinates are rounded to
 * 7 decimals before the cut, so a dropped point lies on the edge to within ON_EDGE; a point next
 * to an edge is no reason to bend it.
 */
export function restoreVertices(
    originals: readonly MultiPolygon[],
): (polygons: MultiPolygonRings) => MultiPolygonRings {
    const grid = new Map<string, Position[]>()
    const cell = (x: number, y: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`
    for (const geometry of originals)
        for (const polygon of rings(geometry))
            for (const ring of polygon)
                for (const point of ring) {
                    const key = cell(point[0], point[1])
                    const points = grid.get(key)
                    if (points) points.push(point)
                    else grid.set(key, [point])
                }
    /** The points strictly inside the edge from p to q, from p to q */
    const between = (p: Position, q: Position): Position[] => {
        const found: { point: Position; t: number }[] = []
        const seen = new Set<string>()
        const [dx, dy] = [q[0] - p[0], q[1] - p[1]]
        const length = dx * dx + dy * dy
        if (length === 0) return []
        const [x0, x1] = [Math.min(p[0], q[0]), Math.max(p[0], q[0])]
        const [y0, y1] = [Math.min(p[1], q[1]), Math.max(p[1], q[1])]
        for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
            for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++)
                for (const point of grid.get(`${i},${j}`) ?? []) {
                    const [ex, ey] = [point[0] - p[0], point[1] - p[1]]
                    const cross = dx * ey - dy * ex
                    if (cross * cross > ON_EDGE * ON_EDGE * length) continue
                    const t = (ex * dx + ey * dy) / length
                    const key = `${point[0]},${point[1]}`
                    if (t <= 0 || t >= 1 || seen.has(key)) continue
                    seen.add(key)
                    found.push({ point, t })
                }
        return found.sort((a, b) => a.t - b.t).map(({ point }) => point)
    }
    return (polygons) =>
        polygons.map((polygon) =>
            polygon.map((ring) =>
                ring.flatMap((point, i) => {
                    const next = ring[i + 1]
                    return next ? [point, ...between(point, next)] : [point]
                }),
            ),
        )
}

/** Below this area, in square degrees, a hole is an error of the arithmetic: about 0.01 m² */
const NO_AREA = 1e-12

/** Without the holes that hold nothing, which the union leaves where two lines meet */
const withoutEmptyHoles = (polygons: MultiPolygonRings): MultiPolygonRings =>
    polygons.map((polygon) =>
        polygon.filter((ring, i) => i === 0 || Math.abs(signedArea(ring)) / 2 > NO_AREA),
    )

const percent = (share: number) => `${(share * 100).toFixed(1)}%`

const rings = (geometry: MultiPolygon) => geometry.coordinates as MultiPolygonRings
const multiPolygon = (polygons: MultiPolygonRings): MultiPolygon => ({
    type: 'MultiPolygon',
    coordinates: polygons,
})

/**
 * The boundaries with every correction that still applies made, and a line for each: what moved,
 * or that a correction can go. `toGeoJson` turns the result into the file's form.
 */
export function applyCorrections(
    boundaries: readonly CantonBoundary[],
    corrections: readonly CantonCorrection[] = CANTON_CORRECTIONS,
    readArea: (code: string) => MultiPolygon = readCorrectionArea,
): { boundaries: CantonBoundary[]; notes: string[]; problems: string[] } {
    const byId = new Map(boundaries.map((b) => [b.id, b]))
    const notes: string[] = []
    const problems: string[] = []
    for (const correction of corrections) {
        const { from, to, place } = correction
        const label = `${place.name} (${from} → ${to}, ${correction.law.title})`
        const source = byId.get(from)
        const target = byId.get(to)
        // A canton without a boundary is reported as missing already
        if (!source || !target) continue
        const outline = readArea(place.code)
        const moved = polygonClipping.intersection(rings(source.geometry), rings(outline))
        const movedArea = area(multiPolygon(moved))
        const share = movedArea / area(outline)
        if (share < CAUGHT_UP) {
            const arrived =
                area(
                    multiPolygon(
                        polygonClipping.intersection(rings(target.geometry), rings(outline)),
                    ),
                ) / area(outline)
            if (arrived < ARRIVED)
                problems.push(
                    `${label}: the NGI no longer draws it in ${from} (${percent(share)} left), ` +
                        `but ${to} holds only ${percent(arrived)} of it; check where the NGI ` +
                        'put it',
                )
            else
                notes.push(
                    `${label}: the NGI now draws it in ${to} (${percent(arrived)}, ` +
                        `${percent(share)} left in ${from}); remove the correction from ` +
                        'scripts/parse/canton-corrections.ts',
                )
            continue
        }
        const rest = polygonClipping.difference(rings(source.geometry), rings(outline))
        // Bordering the area that moved: merged with it, the sliver adds no polygon of its own
        const borders = (polygon: MultiPolygonRings[number]) =>
            polygonClipping.union(moved, [polygon]).length <= moved.length
        const isSliver = (polygon: MultiPolygonRings[number]) =>
            area(multiPolygon([polygon])) < SLIVER * movedArea && borders(polygon)
        const slivers = rest.filter(isSliver)
        const kept = rest.filter((polygon) => !isSliver(polygon))
        if (kept.length === 0) {
            problems.push(`${label}: nothing of ${from} would be left`)
            continue
        }
        // The law, then where the outline comes from, after the NGI's file
        const sources = (boundary: CantonBoundary) => [
            ...boundary.sources,
            { url: correction.law.url, retrieved: correction.retrieved },
            { url: STATBEL_SECTORS, retrieved: correction.retrieved },
        ]
        // The neighbours share the cantons' points, so the cut puts back those it dropped
        const restore = restoreVertices([source.geometry, target.geometry])
        byId.set(from, {
            ...source,
            geometry: multiPolygon(restore(withoutEmptyHoles(kept))),
            sources: sources(source),
        })
        byId.set(to, {
            ...target,
            geometry: multiPolygon(
                restore(
                    withoutEmptyHoles(
                        polygonClipping.union(rings(target.geometry), moved, ...slivers),
                    ),
                ),
            ),
            sources: sources(target),
        })
        notes.push(
            `${label}: moved ${percent(share)} of the area, ` + `the NGI still draws it in ${from}`,
        )
    }
    return { boundaries: boundaries.map((b) => byId.get(b.id) ?? b), notes, problems }
}

/**
 * The boundaries with two versions of each canton that a correction with a `since` names: the
 * area in the `from` canton until the day before, in the `to` canton from that day on. Whichever
 * of the two the NGI draws, `applyCorrections` makes the other, in one direction or the reverse.
 */
export function applyDatedCorrections(
    boundaries: readonly CantonBoundary[],
    corrections: readonly CantonCorrection[],
    readArea: (code: string) => MultiPolygon = readCorrectionArea,
): { boundaries: CantonBoundary[]; notes: string[]; problems: string[] } {
    const versions = new Map<string, CantonBoundary[]>()
    const notes: string[] = []
    const problems: string[] = []
    for (const correction of corrections) {
        const { from, to, since, place, law } = correction
        if (since === undefined) continue
        const label = `${place.name} (${from} → ${to} on ${since}, ${law.title})`
        // The NGI's file has one shape per canton, so it can't tell more than one change apart
        if (versions.has(from) || versions.has(to)) {
            problems.push(`${label}: another dated correction names ${from} or ${to} too`)
            continue
        }
        const after = applyCorrections(boundaries, [correction], readArea)
        const before = applyCorrections(
            boundaries,
            [{ ...correction, from: to, to: from }],
            readArea,
        )
        const failed = [...after.problems, ...before.problems]
        if (failed.length > 0) {
            problems.push(...failed)
            continue
        }
        for (const id of [from, to]) {
            const old = before.boundaries.find((b) => b.id === id)
            const now = after.boundaries.find((b) => b.id === id)
            // A canton without a boundary is reported as missing already
            if (!old || !now) continue
            versions.set(id, [
                dated(old, { validTo: dayBefore(since) }),
                dated(now, { validFrom: since }),
            ])
        }
        const moved = after.boundaries.some((b, i) => b !== boundaries[i])
        notes.push(`${label}: the NGI ${moved ? 'still' : 'now'} draws it in ${moved ? from : to}`)
    }
    return { boundaries: boundaries.flatMap((b) => versions.get(b.id) ?? [b]), notes, problems }
}
