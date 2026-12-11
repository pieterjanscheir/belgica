import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { annex, annexUrl, type Mirror } from '../../scripts/sources/catalog.ts'
import {
    copy,
    copyMirror,
    githubReader,
    type Read,
    ReadError,
    stale,
} from '../../scripts/sources/mirror.ts'
import { type Entry, fileFor, normalize, Snapshots } from '../../scripts/sources/store.ts'

const NL = annexUrl('nl')
const FR = annexUrl('fr')
const HTML = 'text/html; charset=ISO-8859-1'

/** A page as Justel serves it: Windows-1252, so `é` is one byte */
const page = (text: string) => Buffer.from(`<html><body>${text}</body></html>`, 'latin1')

const entryFor = (url: string, body: Buffer, checked = '2026-12-08'): Entry => ({
    url,
    status: 200,
    contentType: HTML,
    file: fileFor(url, HTML),
    sha256: createHash('sha256').update(normalize(body, HTML)).digest('hex'),
    retrieved: '2026-12-01',
    checked,
})

/** A repository with belgica-snapshots' layout: `justel-annex/index.json` and its pages */
function repository(pages: Record<string, Buffer>, edit = (entries: Entry[]) => entries) {
    const files = new Map<string, Buffer>()
    const entries = edit(Object.entries(pages).map(([url, body]) => entryFor(url, body)))
    for (const entry of entries) {
        const body = pages[entry.url]
        if (body) files.set(`justel-annex/${entry.file}`, body)
    }
    files.set(
        'justel-annex/index.json',
        Buffer.from(JSON.stringify({ source: 'justel-annex', entries })),
    )
    const asked: string[] = []
    const read: Read = (path) => {
        asked.push(path)
        const body = files.get(path)
        return body ? Promise.resolve(body) : Promise.reject(new ReadError(`no ${path}`))
    }
    return { read, files, asked }
}

const NL_PAGE = page('Art. M1. tekstbijwerking tot 28-05-2024')
const FR_PAGE = page('Art. M1. é')
const both = { [NL]: NL_PAGE, [FR]: FR_PAGE }

let root: string
let lines: string[]
beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mirror-'))
    lines = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
        lines.push(line)
    })
    vi.spyOn(console, 'error').mockImplementation((line: string) => {
        lines.push(line)
    })
})
afterEach(() => {
    vi.restoreAllMocks()
})

describe('the annex mirror', () => {
    it('is the two pages of the annex in belgica-snapshots', () => {
        expect(annex).toMatchObject({
            name: 'annex',
            repository: 'pieterjanscheir/belgica-snapshots',
            path: 'justel-annex',
        })
        expect(annex.urls).toEqual([
            'https://www.ejustice.just.fgov.be/cgi_loi/article.pl?language=nl&lg_txt=n&cn_search=1967101007&caller=list',
            'https://www.ejustice.just.fgov.be/cgi_loi/article.pl?language=fr&lg_txt=f&cn_search=1967101007&caller=list',
        ])
    })
})

describe('copyMirror', () => {
    it('copies the pages and the index as they are, under the mirror’s name', async () => {
        const { read } = repository(both)
        expect(await copyMirror(annex, read, root)).toEqual({ changed: 2, checked: '2026-12-08' })
        const snapshots = new Snapshots(root, 'annex')
        expect(readFileSync(snapshots.path(FR) ?? '')).toEqual(FR_PAGE)
        expect(snapshots.entry(NL)).toMatchObject({
            retrieved: '2026-12-01',
            checked: '2026-12-08',
        })
        expect(JSON.parse(readFileSync(join(root, 'annex', 'index.json'), 'utf8'))).toMatchObject({
            source: 'annex',
        })
    })

    it('counts only the pages that changed since the last copy', async () => {
        await copyMirror(annex, repository(both).read, root)
        const next = { ...both, [FR]: page('Art. M1. changé') }
        expect(await copyMirror(annex, repository(next).read, root)).toMatchObject({ changed: 1 })
        expect(new Snapshots(root, 'annex').text(FR)).toContain('chang')
    })

    it('refuses a page that doesn’t match its hash, and writes nothing', async () => {
        const { read, files } = repository(both)
        files.set(`justel-annex/${fileFor(FR, HTML)}`, Buffer.from('<html>re-encoded</html>'))
        await expect(copyMirror(annex, read, root)).rejects.toThrow(/doesn't match its hash/)
        expect(existsSync(join(root, 'annex'))).toBe(false)
    })

    it('refuses an index that lists other pages', async () => {
        const other = { [NL]: NL_PAGE, 'https://www.ejustice.just.fgov.be/other': page('x') }
        await expect(copyMirror(annex, repository(other).read, root)).rejects.toThrow(/lists/)
        await expect(copyMirror(annex, repository({ [NL]: NL_PAGE }).read, root)).rejects.toThrow(
            /lists/,
        )
    })

    it('refuses a file outside the mirror’s directory', async () => {
        const { read } = repository(both, (entries) =>
            entries.map((e) => (e.url === FR ? { ...e, file: '../../escape.html' } : e)),
        )
        await expect(copyMirror(annex, read, root)).rejects.toThrow(/outside/)
        expect(existsSync(join(root, 'annex'))).toBe(false)
    })
})

describe('copy', () => {
    const mirror: Mirror = annex

    it('keeps the last copy without a token, and says so', async () => {
        await copyMirror(mirror, repository(both).read, root)
        expect(await copy(mirror, root)).toBe(true)
        expect(lines).toEqual([
            "annex: kept the last snapshots of 2 pages under pieterjanscheir/belgica-snapshots/justel-annex: SNAPSHOTS_TOKEN isn't set",
        ])
    })

    it('keeps the last copy when the repository can’t be read, and says why', async () => {
        await copyMirror(mirror, repository(both).read, root)
        const refused: Read = () => Promise.reject(new ReadError('HTTP 401 for the tree of main'))
        expect(await copy(mirror, root, refused)).toBe(true)
        expect(lines).toEqual([
            'annex: kept the last snapshots of 2 pages under pieterjanscheir/belgica-snapshots/justel-annex: Error: HTTP 401 for the tree of main',
        ])
        expect(new Snapshots(root, 'annex').entries()).toHaveLength(2)
    })

    it('fails when the repository can’t be read and there is no copy to keep', async () => {
        const refused: Read = () => Promise.reject(new ReadError('HTTP 401'))
        expect(await copy(mirror, root, refused)).toBe(false)
        expect(lines.at(-1)).toBe('annex: no copy to keep; snapshots left as they were')
    })

    it('says what it copied', async () => {
        expect(await copy(mirror, root, repository(both).read)).toBe(true)
        expect(lines).toEqual([
            'annex: 2 changed, 0 unchanged, copied from pieterjanscheir/belgica-snapshots/justel-annex (checked 2026-12-08)',
        ])
    })
})

describe('githubReader', () => {
    const tree = {
        tree: [
            { path: 'justel-annex', type: 'tree', sha: 't1' },
            { path: 'justel-annex/index.json', type: 'blob', sha: 'b1' },
        ],
    }

    it('reads a file’s blob by its path in the branch’s tree, with the token', async () => {
        const asked: [string, Record<string, string>][] = []
        const fetchFn = vi.fn((url: string, init?: RequestInit) => {
            asked.push([url, init?.headers as Record<string, string>])
            const body = url.includes('/git/trees/') ? JSON.stringify(tree) : 'é'
            return Promise.resolve(new Response(body))
        })
        const read = githubReader('owner/repo', 'secret', { fetchFn: fetchFn as typeof fetch })
        expect((await read('justel-annex/index.json')).toString()).toBe('é')
        // The tree is read once
        await read('justel-annex/index.json')
        expect(asked.map(([url]) => url)).toEqual([
            'https://api.github.com/repos/owner/repo/git/trees/main?recursive=1',
            'https://api.github.com/repos/owner/repo/git/blobs/b1',
            'https://api.github.com/repos/owner/repo/git/blobs/b1',
        ])
        expect(asked[1]?.[1]).toMatchObject({
            authorization: 'Bearer secret',
            accept: 'application/vnd.github.raw+json',
        })
    })

    it('says what a 401 may mean', async () => {
        const fetchFn = () => Promise.resolve(new Response('', { status: 401 }))
        const read = githubReader('owner/repo', 'cut', { fetchFn: fetchFn })
        await expect(read('justel-annex/index.json')).rejects.toThrow(
            /HTTP 401 for the tree of main \(the token was refused: check that SNAPSHOTS_TOKEN is whole/,
        )
    })

    it('refuses a path that isn’t in the tree', async () => {
        const fetchFn = () => Promise.resolve(new Response(JSON.stringify(tree)))
        const read = githubReader('owner/repo', 'secret', { fetchFn: fetchFn })
        await expect(read('justel-annex/other.html')).rejects.toThrow(/no justel-annex\/other.html/)
    })
})

describe('stale', () => {
    const entry = (checked: string, extra: Partial<Entry> = {}): Entry => ({
        ...entryFor(NL, NL_PAGE, checked),
        ...extra,
    })
    const options = { today: '2026-12-31', maxAgeDays: 21 }

    it('accepts a copy checked within the limit', () => {
        expect(stale({ source: 'annex', entries: [entry('2026-12-10')] }, options)).toEqual([])
    })

    it('names a page checked longer ago, and its last failure', () => {
        const old = entry('2026-12-01', { failure: { status: 503, checked: '2026-12-29' } })
        expect(stale({ source: 'annex', entries: [old] }, options)).toEqual([
            `${NL}: last checked on 2026-12-01, 30 days ago (more than 21), and failed on 2026-12-29`,
        ])
    })

    it('names a page without a good snapshot, and an empty copy', () => {
        expect(
            stale({ source: 'annex', entries: [entry('2026-12-30', { status: 429 })] }, options),
        ).toEqual([`${NL}: no good snapshot (HTTP 429)`])
        expect(stale({ source: 'annex', entries: [] }, options)).toEqual(['no pages in the copy'])
    })
})
