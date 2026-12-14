/**
 * Copies a source's snapshots from another repository, for a source belgica doesn't fetch itself
 * (catalog.ts, `mirrors`). The other repository keeps them in the same format (its copy of
 * store.ts): `<path>/index.json` and the pages as received. They're copied as they are, with the
 * dates they were retrieved and checked, into `<root>/<name>/`, so the parsers read them like
 * any other snapshots.
 *
 * Nothing is written until everything is read and checked: the index names exactly the pages
 * the mirror is for, every file stays inside its directory, and every page matches its hash.
 * A mirror that can't be read, or doesn't pass, keeps the last copy and says so ("kept the last
 * snapshots"), as a source that can't be read for now does. Without a token it does the same: a
 * fork has no access to a private repository.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { Mirror } from './catalog.ts'
import { describeError } from './http.ts'
import { type Entry, type Index, inside, normalize } from './store.ts'

/** Reads a file of the mirror's repository, by its path there */
export type Read = (path: string) => Promise<Buffer>

/** Thrown for a file of the mirror's repository that can't be read */
export class ReadError extends Error {}

/** Why GitHub may refuse a file, for the message */
const hints: Record<number, string> = {
    401: 'the token was refused: check that SNAPSHOTS_TOKEN is whole (a value pasted cut off gives a 401) and hasn’t expired',
    403: 'the token may not read it: check that SNAPSHOTS_TOKEN has Contents read on the repository',
    404: 'not found, or the token may not see the repository: check SNAPSHOTS_TOKEN’s repository access',
}

/**
 * Reads files from a GitHub repository's branch, with a token: the branch's tree once, then each
 * file's blob. Not the contents API: it re-encodes a page that isn't UTF-8 (Justel's are
 * Windows-1252) as UTF-8, and the page would no longer match its hash. A blob comes back as it
 * was committed.
 */
export function githubReader(
    repository: string,
    token: string,
    { ref = 'main', fetchFn = fetch }: { ref?: string; fetchFn?: typeof fetch } = {},
): Read {
    const api = async (path: string, what: string, accept: string) => {
        const res = await fetchFn(`https://api.github.com/repos/${repository}/${path}`, {
            headers: {
                accept,
                authorization: `Bearer ${token}`,
                'user-agent': 'belgica-sources',
                'x-github-api-version': '2022-11-28',
            },
            signal: AbortSignal.timeout(60_000),
        })
        if (res.status !== 200) {
            const hint = hints[res.status]
            throw new ReadError(
                `${repository}: HTTP ${res.status} for ${what}${hint ? ` (${hint})` : ''}`,
            )
        }
        return Buffer.from(await res.arrayBuffer())
    }
    let tree: Promise<Map<string, string>> | undefined
    return async (path) => {
        tree ??= api(
            `git/trees/${encodeURIComponent(ref)}?recursive=1`,
            `the tree of ${ref}`,
            'application/vnd.github+json',
        ).then((body) => {
            const { tree: items } = JSON.parse(body.toString('utf8')) as {
                tree: { path: string; type: string; sha: string }[]
            }
            return new Map(items.filter((i) => i.type === 'blob').map((i) => [i.path, i.sha]))
        })
        const sha = (await tree).get(path)
        if (sha === undefined) throw new ReadError(`${repository}: no ${path} on ${ref}`)
        return api(`git/blobs/${sha}`, path, 'application/vnd.github.raw+json')
    }
}

const sha256 = (body: Buffer, contentType: string) =>
    createHash('sha256').update(normalize(body, contentType)).digest('hex')

/** The index of the last copy, if there is one */
function lastIndex(dir: string): Index | undefined {
    const path = join(dir, 'index.json')
    if (!existsSync(path)) return undefined
    const index = JSON.parse(readFileSync(path, 'utf8')) as Index
    for (const entry of index.entries) inside(dir, entry.file)
    return index
}

/** How many good snapshots the last copy has */
export function kept(mirror: Mirror, root: string): number {
    return lastIndex(join(root, mirror.name))?.entries.filter((e) => e.status === 200).length ?? 0
}

/**
 * Copies the mirror's snapshots into `<root>/<name>/`, after checking them all. Returns how many
 * pages changed, and the oldest date a page was checked on.
 */
export async function copyMirror(
    mirror: Mirror,
    read: Read,
    root: string,
): Promise<{ changed: number; checked: string }> {
    const dir = join(root, mirror.name)
    const index = JSON.parse((await read(`${mirror.path}/index.json`)).toString('utf8')) as Index
    if (!Array.isArray(index.entries)) throw new Error(`${mirror.path}/index.json has no entries`)
    const listed = index.entries.map((e) => e.url).sort()
    const expected = [...mirror.urls].sort()
    if (JSON.stringify(listed) !== JSON.stringify(expected))
        throw new Error(
            `${mirror.path}/index.json lists ${listed.join(', ') || 'nothing'}, not ${expected.join(', ')}`,
        )
    const bodies = new Map<string, Buffer>()
    for (const entry of index.entries) {
        inside(dir, entry.file)
        const body = await read(`${mirror.path}/${entry.file}`)
        if (sha256(body, entry.contentType) !== entry.sha256)
            throw new Error(`${mirror.path}/${entry.file} doesn't match its hash in index.json`)
        bodies.set(entry.file, body)
    }
    // Checked: now write, the pages first and the index last
    const before = new Map((lastIndex(dir)?.entries ?? []).map((e) => [e.url, e]))
    const entries: Entry[] = [...index.entries].sort((a, b) => a.url.localeCompare(b.url))
    mkdirSync(dir, { recursive: true })
    for (const [file, body] of bodies) {
        const path = inside(dir, file)
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, body)
    }
    const files = new Set(entries.map((e) => e.file))
    for (const old of before.values())
        if (!files.has(old.file)) rmSync(inside(dir, old.file), { force: true })
    writeFileSync(
        join(dir, 'index.json'),
        JSON.stringify({ source: mirror.name, entries }, null, 4) + '\n',
    )
    const changed = entries.filter((e) => before.get(e.url)?.sha256 !== e.sha256).length
    const checked = entries.map((e) => e.checked).sort()[0] ?? ''
    return { changed, checked }
}

/**
 * Copies a mirror for fetch.ts. Without `read` (no token), or when the copy fails, the last copy
 * stays and the run says so; that only fails the run when there's no copy to keep and a token
 * was given, since then the token itself needs a look.
 */
export async function copy(mirror: Mirror, root: string, read?: Read): Promise<boolean> {
    const from = `${mirror.repository}/${mirror.path}`
    if (!read) {
        console.log(
            `${mirror.name}: kept the last snapshots of ${kept(mirror, root)} pages under ${from}: SNAPSHOTS_TOKEN isn't set`,
        )
        return true
    }
    try {
        const { changed, checked } = await copyMirror(mirror, read, root)
        console.log(
            `${mirror.name}: ${changed} changed, ${mirror.urls.length - changed} unchanged, copied from ${from} (checked ${checked})`,
        )
        return true
    } catch (error) {
        const count = kept(mirror, root)
        console.log(
            `${mirror.name}: kept the last snapshots of ${count} pages under ${from}: ${describeError(error)}`,
        )
        if (count === 0) {
            console.error(`${mirror.name}: no copy to keep; snapshots left as they were`)
            return false
        }
        return true
    }
}

/**
 * What's too old in a mirror's copy: each page whose last good check (`checked`; a failed one is
 * in `failure`) is more than `maxAgeDays` before `today`, or that has no good snapshot at all
 */
export function stale(
    index: Index,
    { today, maxAgeDays }: { today: string; maxAgeDays: number },
): string[] {
    const out: string[] = []
    for (const entry of index.entries) {
        if (entry.status !== 200) {
            out.push(`${entry.url}: no good snapshot (HTTP ${entry.status})`)
            continue
        }
        const days = Math.floor((Date.parse(today) - Date.parse(entry.checked)) / 86_400_000)
        if (days > maxAgeDays) {
            const failed = entry.failure ? `, and failed on ${entry.failure.checked}` : ''
            out.push(
                `${entry.url}: last checked on ${entry.checked}, ${days} days ago (more than ${maxAgeDays})${failed}`,
            )
        }
    }
    if (index.entries.length === 0) out.push('no pages in the copy')
    return out
}
