/**
 * Is the copy of the annex to the Judicial Code on the sources branch recent? belgica-snapshots
 * fetches it from Justel every week and the sources run copies it (#52): a copy that stops
 * growing newer means one of the two stopped. Run by the freshness workflow, which puts the
 * sources branch's annex/index.json in $ANNEX_INDEX; skipped without it.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { ANNEX_MAX_AGE_DAYS } from '../../scripts/sources/catalog.ts'
import { stale } from '../../scripts/sources/mirror.ts'
import type { Index } from '../../scripts/sources/store.ts'

const path = process.env['ANNEX_INDEX']

describe.skipIf(!path)('the annex snapshot', () => {
    it(`was checked in the last ${ANNEX_MAX_AGE_DAYS} days`, () => {
        const index = JSON.parse(readFileSync(path ?? '', 'utf8')) as Index
        const today = new Date().toISOString().slice(0, 10)
        expect(
            stale(index, { today, maxAgeDays: ANNEX_MAX_AGE_DAYS }),
            'The annex snapshot is out of date: check the weekly run of belgica-snapshots ' +
                '(its Mac mini runner) and the annex line of the sources run (SNAPSHOTS_TOKEN)',
        ).toEqual([])
    })
})
