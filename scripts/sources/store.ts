/**
 * Snapshots of the official sources, one directory per source:
 *
 *     <root>/<source>/index.json         what was fetched, when, and a content hash
 *     <root>/<source>/<host>/<path>      the response body, as received
 *
 * A page is only rewritten when its content changes. Pages carry volatile markup (session
 * tokens, generated element ids), so the hash is taken over the normalized main content: a
 * fetch that finds the same content leaves the snapshot, and its `retrieved` date, as they were.
 *
 * A failed fetch (an error status) never replaces a good snapshot: the entry keeps it and
 * records the failure, and the fetch reports it. A page a complete, successful walk no longer
 * reaches is dropped from the index, with its file, so the parsers only see what the source
 * still lists. Nothing is written until `save`, so an interrupted walk changes nothing.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export interface Entry {
    url: string
    /** The URL after redirects, when different */
    finalUrl?: string
    status: number
    contentType: string
    /** Path of the snapshot, relative to the source's directory */
    file: string
    /** SHA-256 of the normalized content */
    sha256: string
    /** When this content was first fetched (ISO date) */
    retrieved: string
    /** When the URL was last fetched (ISO date) */
    checked: string
    /** The last fetch failed: the snapshot is from `retrieved`, not from `checked` */
    failure?: { status: number; checked: string }
}

/** What a fetch did to a URL's snapshot */
export type PutResult = 'changed' | 'unchanged' | 'failed'

export interface Index {
    source: string
    entries: Entry[]
}

/** The longest name of a file or a folder, on the file systems the snapshots are kept on */
const MAX_NAME_BYTES = 255

/**
 * The file a URL is stored in: host and path, with the query folded into the name. Always a
 * file below the host's folder: the URL parser resolves the `..` segments it sees, but decoding
 * the path can bring out more (an encoded slash), so a URL whose decoded path has one is
 * refused, as is one with a backslash or a host that isn't a name, and one that needs a name
 * longer than a file system takes.
 */
export function fileFor(url: string, contentType: string): string {
    const u = new URL(url)
    const decoded = decodeURIComponent(u.pathname)
    if (decoded.includes('\\') || decoded.split('/').includes('..') || /^\.*$/.test(u.host))
        throw new Error(`No snapshot file for this path on ${u.host}: it leaves the host's folder`)
    let path = decoded.replace(/\/$/, '/index')
    if (u.search) path += '_' + u.search.slice(1).replace(/[^\w.-]+/g, '_')
    path = path.replace(/[^\w./-]+/g, '_')
    const ext = contentType.includes('html') ? '.html' : ''
    const file = join(u.host, path.endsWith(ext) ? path : path + ext)
    // A name the file system won't take would only fail once the snapshots are being saved
    if (file.split(/[\\/]/).some((name) => Buffer.byteLength(name) > MAX_NAME_BYTES))
        throw new Error(`No snapshot file for this path on ${u.host}: a name in it is too long`)
    return file
}

/**
 * `file` joined to `dir`, after checking it stays inside: index.json is read back from the
 * sources branch, so a path in it is checked before anything is read, written or removed
 */
export function inside(dir: string, file: string): string {
    const rel = relative(resolve(dir), resolve(dir, file))
    if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel))
        throw new Error(`Snapshot path outside ${dir}: ${JSON.stringify(file)}`)
    return join(dir, file)
}

/**
 * Hidden form fields that get a new value on every request, whatever the page says: Drupal's form
 * id, its captcha, the page the visitor came from, and etaamb's stamp. The whole field goes: a
 * generated id can be in its other attributes too (data-drupal-selector="form-<id>").
 *
 * belgica-snapshots hashes the annex with its own copy of `normalize`, and mirror.ts checks those
 * hashes with this one: a field its pages have can only be added in both.
 */
const VOLATILE_FIELDS =
    /<input\b[^>]*\sname="(?:form_build_id|captcha_sid|captcha_token|http_referer|priv_stamp)"[^>]*>/gi
/** The captcha's image: its address has the captcha's id and the time */
const CAPTCHA_IMAGE = /<img\b[^>]*\ssrc="[^"]*\/image-captcha-generate\/[^"]*"[^>]*>/gi
/**
 * The latest news on a court's home page, the last block of its main content. It isn't about the
 * court's details, no parser reads it, and items of the same day swap places between two fetches.
 * The court's own notices (court_home__flash) stay in.
 */
const COURT_NEWS = /<div\b[^>]*\sclass="[^"]*\bcourt_home__news\b[^"]*"[^>]*>[\s\S]*(?=<\/main>)/i

/** Main content without volatile markup, for change detection */
export function normalize(body: Buffer, contentType: string): Buffer {
    if (!contentType.includes('html')) return body
    const html = body.toString('utf8')
    const main = /<main\b[\s\S]*<\/main>/i.exec(html)?.[0] ?? html
    return Buffer.from(
        main
            .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, '')
            .replace(/\s(?:class|id)="[^"]*(?:js-view-dom-id|form-build-id|token)[^"]*"/g, '')
            .replace(VOLATILE_FIELDS, '')
            .replace(CAPTCHA_IMAGE, '')
            .replace(COURT_NEWS, '')
            .replace(/\s+/g, ' '),
    )
}

/** The content hash of a page: SHA-256 of what `normalize` leaves */
const hash = (body: Buffer, contentType: string) =>
    createHash('sha256').update(normalize(body, contentType)).digest('hex')

/** A source's index as it is on disk, with every file it names held to the source's directory */
function readIndex(dir: string): Index {
    const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as Index
    for (const entry of index.entries) inside(dir, entry.file)
    return index
}

export class Store {
    readonly #dir: string
    readonly #index: Index
    readonly #byUrl = new Map<string, Entry>()
    /** The index as this run found it, for keep() */
    readonly #previous = new Map<string, Entry>()
    readonly #seen = new Set<string>()
    readonly #pending = new Map<string, Buffer>()
    readonly #today = new Date().toISOString().slice(0, 10)

    constructor(root: string, source: string) {
        this.#dir = join(root, source)
        this.#index =
            existsSync(join(this.#dir, 'index.json')) ?
                readIndex(this.#dir)
            :   { source, entries: [] }
        for (const entry of this.#index.entries) {
            this.#byUrl.set(entry.url, entry)
            this.#previous.set(entry.url, entry)
        }
    }

    /**
     * Keeps the last snapshots of every URL under `prefix` as they were, undoing what this run
     * fetched there: for a part of a source that can't be read for now, so its records stay
     * as they were instead of being retired. Returns how many good snapshots were kept: a URL
     * whose last snapshot is an error has nothing to keep.
     */
    keep(prefix: string): number {
        let kept = 0
        for (const [url, entry] of [...this.#byUrl]) {
            if (!url.startsWith(prefix)) continue
            this.#pending.delete(entry.file)
            const previous = this.#previous.get(url)
            if (previous) {
                this.#byUrl.set(url, previous)
                this.#seen.add(url)
                if (previous.status === 200) kept++
            } else {
                this.#byUrl.delete(url)
                this.#seen.delete(url)
            }
        }
        return kept
    }

    /**
     * The body of the last good snapshot of `url` from before this run, as the walk found it:
     * for a page kept with keep(), so the walk can still follow the links it had
     */
    last(url: string): Buffer | undefined {
        const previous = this.#previous.get(url)
        if (previous?.status !== 200) return undefined
        const path = inside(this.#dir, previous.file)
        return existsSync(path) ? readFileSync(path) : undefined
    }

    /**
     * The hash of an entry's page as `normalize` reads it now. The one in the index can be from
     * before a change to `normalize`: then it differs for a page that didn't change, whose
     * `retrieved` date has to stay.
     */
    #stored(entry: Entry): string | undefined {
        const path = inside(this.#dir, entry.file)
        const body =
            this.#pending.get(entry.file) ?? (existsSync(path) ? readFileSync(path) : undefined)
        return body && hash(body, entry.contentType)
    }

    /** Records a response */
    put(
        url: string,
        res: { url: string; status: number; contentType: string; body: Buffer },
    ): PutResult {
        this.#seen.add(url)
        const previous = this.#byUrl.get(url)
        if (res.status !== 200 && previous?.status === 200) {
            this.#byUrl.set(url, {
                ...previous,
                failure: { status: res.status, checked: this.#today },
            })
            return 'failed'
        }
        const sha256 = hash(res.body, res.contentType)
        const changed =
            previous?.status !== res.status ||
            (previous.sha256 !== sha256 && this.#stored(previous) !== sha256)
        const file = previous?.file ?? fileFor(url, res.contentType)
        if (changed) this.#pending.set(file, res.body)
        this.#byUrl.set(url, {
            url,
            ...(res.url === url ? {} : { finalUrl: res.url }),
            status: res.status,
            contentType: res.contentType,
            file,
            sha256,
            retrieved: changed ? this.#today : previous.retrieved,
            checked: this.#today,
        })
        if (res.status !== 200) return 'failed'
        return changed ? 'changed' : 'unchanged'
    }

    /**
     * Writes the snapshots and the index. With `prune`, URLs this run didn't reach are dropped,
     * with their files: only after a complete walk in which nothing failed, since a failed list
     * page hides every page it links to.
     */
    save({ prune }: { prune: boolean }): void {
        // Every path is checked before anything is written or removed, so a bad one in the
        // index stops the save without leaving it half done
        const writes = [...this.#pending].map(
            ([file, body]) => [inside(this.#dir, file), body] as const,
        )
        const entries = [...this.#byUrl.values()]
            .filter((e) => !prune || this.#seen.has(e.url))
            .sort((a, b) => a.url.localeCompare(b.url))
        const kept = new Set(entries.map((e) => e.file))
        const removals = [...this.#byUrl.values()]
            .filter((e) => prune && !this.#seen.has(e.url) && !kept.has(e.file))
            .map((e) => inside(this.#dir, e.file))
        for (const e of entries) inside(this.#dir, e.file)
        mkdirSync(this.#dir, { recursive: true })
        for (const [path, body] of writes) {
            mkdirSync(dirname(path), { recursive: true })
            writeFileSync(path, body)
        }
        for (const path of removals) rmSync(path, { force: true })
        writeFileSync(
            join(this.#dir, 'index.json'),
            JSON.stringify({ source: this.#index.source, entries }, null, 4) + '\n',
        )
    }
}

/** Reads snapshots back, for the parsers */
export class Snapshots {
    readonly #dir: string
    readonly #byUrl: Map<string, Entry>

    constructor(root: string, source: string) {
        this.#dir = join(root, source)
        this.#byUrl = new Map(readIndex(this.#dir).entries.map((e) => [e.url, e]))
    }

    entries(): Entry[] {
        return [...this.#byUrl.values()]
    }

    entry(url: string): Entry | undefined {
        return this.#byUrl.get(url)
    }

    /** The body of a successfully fetched URL */
    text(url: string): string | undefined {
        const entry = this.#byUrl.get(url)
        if (entry?.status !== 200) return undefined
        return readFileSync(inside(this.#dir, entry.file), 'utf8')
    }

    path(url: string): string | undefined {
        const entry = this.#byUrl.get(url)
        return entry?.status === 200 ? inside(this.#dir, entry.file) : undefined
    }
}
