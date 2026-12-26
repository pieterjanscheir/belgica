/**
 * Which days since a site was built changed the data: a record that starts applying that day, or
 * that ended the day before. The explorer and the documentation's map are static and show the
 * records of the day they're built, so such a day needs a new build although nothing was merged
 * (#245).
 *
 *     node scripts/dated-changes.ts <url>
 *
 * The URL is a JSON file the site publishes with the day it was built (`built` or `builtOn`).
 * Prints the days, one per line; nothing when the site is up to date. Comparing with what's
 * online, not with yesterday, makes a late or failed run catch up by itself. Runs without
 * `pnpm install`: Vercel calls it before that (site/scripts/ignore-build.sh).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { toDay } from '../src/time.ts'

const DATA = new URL('../data/', import.meta.url)

function nextDay(day: string): string {
    const date = new Date(`${day}T00:00:00Z`)
    date.setUTCDate(date.getUTCDate() + 1)
    return date.toISOString().slice(0, 10)
}

/** The days on which a record in `data` starts to apply or no longer does, at any depth */
export function changeDays(data: unknown, days = new Set<string>()): Set<string> {
    if (Array.isArray(data)) for (const item of data) changeDays(item, days)
    else if (typeof data === 'object' && data !== null)
        for (const [key, value] of Object.entries(data)) {
            if (key === 'validFrom' && typeof value === 'string') days.add(value)
            // The last day it applies: the change is the day after
            else if (key === 'validTo' && typeof value === 'string') days.add(nextDay(value))
            else changeDays(value, days)
        }
    return days
}

/** The change days after the day a site was built, up to and including today */
export function missedDays(days: Iterable<string>, built: string, today: string): string[] {
    return [...days].filter((day) => built < day && day <= today).sort()
}

/** The day a site was built, from the JSON it publishes */
export function builtDay(json: unknown): string {
    const { built, builtOn } = (json ?? {}) as { built?: unknown; builtOn?: unknown }
    const day = built ?? builtOn
    if (typeof day !== 'string') throw new Error('No build day (built or builtOn) in the file')
    return toDay(day)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const url = process.argv[2]
    if (!url) throw new Error('Usage: node scripts/dated-changes.ts <url>')
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
    const built = builtDay(await res.json())
    const days = new Set<string>()
    for (const file of readdirSync(DATA).filter((f) => f.endsWith('.json')))
        changeDays(JSON.parse(readFileSync(new URL(file, DATA), 'utf8')), days)
    const missed = missedDays(days, built, toDay(new Date()))
    console.error(`${url} was built on ${built}: ${missed.length || 'no'} dated changes since`)
    for (const day of missed) console.log(day)
}
