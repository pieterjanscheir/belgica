/**
 * Laws that move municipalities between cantons from a given day on: the cantons they change get
 * a version until the day before and one from that day on, so a lookup for a day before the
 * change still finds the canton as it was, and one for a day after it finds the new canton even
 * while Justel's text of the annex is behind (#161).
 *
 * Justel adds a law to the annex's text weeks or months after its publication, and possibly
 * before its entry into force, so the text says what the cantons were or will be, not since when.
 * Each change below gives the affected cantons before and after the law. The annex must agree
 * with one of the two, for every canton of the change: that side is taken from the annex, the
 * other from the list. An annex that agrees with neither stops the build: a later law changed the
 * canton again, and a person has to read it.
 *
 * A change stays in the list for good: the annex on Justel only has the text in force, and this
 * is where the build knows the earlier version from.
 */
import type { Bilingual, Canton } from '../../src/territory.ts'
import type { Validity } from '../../src/time.ts'
import { dated, dayBefore } from './retire.ts'

/** A canton's area on one side of a change */
export interface CantonArea {
    municipalities: Canton['municipalities']
    /** The text of the annex, as in the canton's `territory` */
    territory: Bilingual
}

export interface CantonChange {
    /** The first day the law applies */
    from: string
    /** The law: its numac in the Official Journal, its title, where to read it and when it was read */
    law: { numac: string; title: string; url: string; retrieved: string }
    /** The cantons it changes, by id */
    cantons: Record<string, { before: CantonArea; after: CantonArea }>
}

const whole = (...ids: string[]) =>
    ids.map((municipality) => ({ municipality })) as Canton['municipalities']

export const CANTON_CHANGES: readonly CantonChange[] = [
    {
        // Art. 2: in annex art. 1, section 7, Dentergem (37002) leaves item 7 (Tielt) and is
        // inserted in item 16 (Waregem). Art. 3: in force on 1 January 2027
        from: '2027-01-01',
        law: {
            numac: '2026009528',
            title: 'Wet van 9 december 2026, art. 2',
            url: 'https://www.ejustice.just.fgov.be/eli/wet/2026/12/09/2026009528/staatsblad',
            retrieved: '2026-12-22',
        },
        cantons: {
            tielt: {
                before: {
                    municipalities: whole('37002', '37011', '37020', '37021', '37022'),
                    territory: {
                        nl: 'De stad Tielt en de gemeenten Ardooie, Dentergem, Pittem en Wingene',
                        fr: "La ville de Tielt et les communes d'Ardooie, de Dentergem, de Pittem et de Wingene",
                    },
                },
                after: {
                    municipalities: whole('37011', '37020', '37021', '37022'),
                    territory: {
                        nl: 'De stad Tielt en de gemeenten Ardooie, Pittem en Wingene',
                        fr: "La ville de Tielt et les communes d'Ardooie, de Pittem et de Wingene",
                    },
                },
            },
            waregem: {
                before: {
                    municipalities: whole('34013', '34040', '37010', '37017'),
                    territory: {
                        nl: 'De steden Harelbeke en Waregem en de gemeenten Oostrozebeke en Wielsbeke',
                        fr: "Les villes de Harelbeke et de Waregem et les communes d'Oostrozebeke et de Wielsbeke",
                    },
                },
                after: {
                    municipalities: whole('34013', '34040', '37002', '37010', '37017'),
                    territory: {
                        nl: 'De steden Harelbeke en Waregem en de gemeenten Dentergem, Oostrozebeke en Wielsbeke',
                        fr: "Les villes de Harelbeke et de Waregem et les communes de Dentergem, d'Oostrozebeke et de Wielsbeke",
                    },
                },
            },
        },
    },
]

const sameArea = (a: Canton['municipalities'], b: Canton['municipalities']) => {
    const key = (list: Canton['municipalities']) =>
        list
            .map((m) => `${m.municipality}${m.partial ? ' partial' : ''}`)
            .sort()
            .join()
    return key(a) === key(b)
}

/**
 * The cantons read from the annex, with two versions of each canton a change names. `notes` says
 * which side the annex has; with `problems`, the build has to stop.
 */
export function applyCantonChanges(
    cantons: readonly Canton[],
    changes: readonly CantonChange[] = CANTON_CHANGES,
): { cantons: Canton[]; notes: string[]; problems: string[] } {
    const byId = new Map(cantons.map((canton) => [canton.id as string, canton]))
    const versions = new Map<string, Canton[]>()
    const notes: string[] = []
    const problems: string[] = []
    for (const { from, law, cantons: areas } of changes) {
        const sides = new Set<'before' | 'after'>()
        for (const [id, { before, after }] of Object.entries(areas)) {
            const canton = byId.get(id)
            if (!canton) {
                problems.push(`${law.title}: no canton "${id}" in the annex`)
                continue
            }
            // The annex has one text per canton, so it can't tell more than one change apart
            if (versions.has(id)) {
                problems.push(`${law.title}: another change names canton ${id} too`)
                continue
            }
            const side =
                sameArea(canton.municipalities, before.municipalities) ? 'before'
                : sameArea(canton.municipalities, after.municipalities) ? 'after'
                : undefined
            if (!side) {
                problems.push(
                    `${law.title}: the annex gives canton ${id} neither its municipalities from ` +
                        `before ${from} nor those from after it`,
                )
                continue
            }
            sides.add(side)
            const version = (area: CantonArea, validity: Validity) =>
                dated({ ...canton, ...area }, validity)
            const annex = { municipalities: canton.municipalities, territory: canton.territory }
            // The annex's text may not have the change yet: the new version cites the law itself
            const source = { url: law.url, retrieved: law.retrieved }
            versions.set(id, [
                version(side === 'before' ? annex : before, { validTo: dayBefore(from) }),
                {
                    ...version(side === 'after' ? annex : after, { validFrom: from }),
                    sources: [...(canton.sources ?? []), source],
                },
            ])
        }
        if (sides.size > 1)
            problems.push(`${law.title}: the annex includes the change for some cantons only`)
        else
            for (const side of sides)
                notes.push(
                    `${law.title} (from ${from}): ` +
                        (side === 'after' ? 'the annex includes it' : (
                            "the annex doesn't include it yet, the new areas come from the law"
                        )),
                )
    }
    return { cantons: cantons.flatMap((c) => versions.get(c.id) ?? [c]), notes, problems }
}
