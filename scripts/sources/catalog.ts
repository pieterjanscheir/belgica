/**
 * The official sources and how to walk them. Each source fetches its pages through `get`,
 * which stores every response; the parsers in scripts/parse read the snapshots back.
 */
import { DisallowedError, type Response, UnreachableError } from './http.ts'

export type Get = (url: string) => Promise<Response>

/**
 * Keeps the last snapshots under a URL prefix as they were, for a part of a source that can't
 * be read for now: its records stay as they are instead of being retired, and the run says why.
 * Returns how many good snapshots were kept.
 */
export type Keep = (prefix: string, reason: string) => number

/** The body of a page's last good snapshot from before this run, if it has one */
export type Last = (url: string) => Buffer | undefined

export interface Source {
    name: string
    description: string
    /**
     * The only hosts the walk may request, over HTTPS: `get` refuses any other, for a page, a
     * redirect or a robots.txt, and the walk is left as interrupted. So a walk doesn't leave
     * out a link that looks like one of its pages but is elsewhere: a source that moves a page
     * or a file to another host fails until the list says so, instead of going stale unseen.
     */
    hosts: string[]
    fetch: (get: Get, keep: Keep, last?: Last) => Promise<void>
}

const html = (res: Response) => (res.status === 200 ? res.body.toString('utf8') : '')

/** Absolute URLs of the links in a page (or in its <main> element), without fragments */
export function links(page: string, base: string, { mainOnly = false } = {}): string[] {
    const scope = mainOnly ? (/<main\b[\s\S]*<\/main>/i.exec(page)?.[0] ?? '') : page
    const out = new Set<string>()
    for (const [, href = ''] of scope.matchAll(/href="([^"]+)"/g)) {
        try {
            const url = new URL(href.replaceAll('&amp;', '&'), base)
            url.hash = ''
            if (url.protocol === 'https:' || url.protocol === 'http:') out.add(url.href)
        } catch {
            // Not a URL
        }
    }
    return [...out]
}

/** The other-language versions of a page, from its language switcher */
export function translations(page: string, base: string): Map<string, string> {
    const out = new Map<string, string>()
    for (const [tag] of page.matchAll(/<a\b[^>]*\bhreflang="[a-z]{2}"[^>]*>/g)) {
        const lang = /hreflang="([a-z]{2})"/.exec(tag)?.[1]
        const href = /href="([^"]+)"/.exec(tag)?.[1]
        if (lang && href && !out.has(lang)) out.set(lang, new URL(href, base).href)
    }
    return out
}

const PORTAL = 'https://www.tribunaux-rechtbanken.be'

/** The portal's list page of each kind of court, in Dutch; the others come from its switcher */
export const COURT_LISTS = [
    '/nl/rechtbanken/vredegerecht',
    '/nl/rechtbanken/politierechtbank',
    '/nl/rechtbanken/rechtbank-van-eerste-aanleg',
    '/nl/rechtbanken/ondernemingsrechtbank',
    '/nl/rechtbanken/arbeidsrechtbank',
    '/nl/hoven/hof-van-beroep',
    '/nl/hoven/arbeidshof',
    '/nl/hoven/hof-van-assisen',
].map((path) => PORTAL + path)

/** A court's own page on the portal: one path segment after the language */
export const isCourtPage = (url: string) =>
    url.startsWith(PORTAL + '/') && /^\/(nl|fr|de)\/[^/]+$/.test(new URL(url).pathname)

/**
 * The numbered pages a court's contact page links to under itself (…/contact/4852). A contact page
 * can be a menu to them, with nothing on it: that of the court of appeal of Ghent is, since
 * December 2026.
 */
export const contactSubPages = (page: string, contactUrl: string) =>
    links(page, contactUrl, { mainOnly: true })
        .filter((url) => url.startsWith(contactUrl + '/') && /\/contact\/\d+$/.test(url))
        .sort()

const courts: Source = {
    name: 'courts',
    description: 'tribunaux-rechtbanken.be: every court and division, with its contact pages',
    hosts: ['www.tribunaux-rechtbanken.be'],
    async fetch(get, keep) {
        const pages = new Set<string>()
        for (const list of COURT_LISTS) {
            const res = await get(list)
            const page = html(res)
            for (const [lang, url] of translations(page, res.url)) {
                if (lang === 'nl') continue
                const other = html(await get(url))
                for (const link of links(other, url, { mainOnly: true }))
                    if (isCourtPage(link)) pages.add(link)
            }
            for (const link of links(page, res.url, { mainOnly: true }))
                if (isCourtPage(link)) pages.add(link)
        }
        for (const page of [...pages].sort()) {
            await get(page)
            const contact = await get(page + '/contact')
            for (const url of contactSubPages(html(contact), page + '/contact')) {
                try {
                    await get(url)
                } catch (error) {
                    // One of these pages only adds to its court's record: without it, the walk
                    // still saves every other court, and the page keeps its last snapshot
                    if (!(error instanceof DisallowedError || error instanceof UnreachableError))
                        throw error
                    keep(url, error.message)
                }
            }
        }
    },
}

const PRISONS =
    'https://justitie.belgium.be/nl/themas_en_dossiers/gevangenissen/belgische_gevangenissen'

const prisons: Source = {
    name: 'prisons',
    description:
        'justitie.belgium.be: every prison and detention house, in Dutch, French and German',
    // The French and German pages are linked on the Dutch host, which sends them on to the
    // site's name in their language
    hosts: ['justitie.belgium.be', 'justice.belgium.be', 'justiz.belgium.be'],
    async fetch(get) {
        const res = await get(PRISONS)
        // By the page's path, not by what a link to somewhere else carries along
        const pages = links(html(res), res.url).filter((url) =>
            /\/(gevangenissen|detentiehuizen)\/adres_/.test(new URL(url).pathname),
        )
        for (const url of pages.sort()) {
            const page = await get(url)
            for (const [lang, other] of translations(html(page), page.url))
                if (lang !== 'nl') await get(other)
        }
    },
}

const housesOfJustice: Source = {
    name: 'houses-of-justice',
    description:
        'vlaanderen.be (Flemish Community) and maisonsdejustice.be (French Community): every house of justice',
    // maintenance.cfwb.be is where the French Community's sites send their visitors during
    // maintenance: reading it is what tells the walk to keep the last snapshots (below)
    hosts: ['www.vlaanderen.be', 'www.maisonsdejustice.be', 'maintenance.cfwb.be'],
    async fetch(get, keep) {
        await get(
            'https://www.vlaanderen.be/agentschap-justitie-en-handhaving/justitie/justitiehuizen',
        )
        const list = 'https://www.maisonsdejustice.be/menu-de-droite/trouverunemj/'
        const res = await get(list)
        const pages = links(html(res), res.url).filter((url) =>
            url.startsWith(list + 'maison-justice-'),
        )
        // A maintenance page answers 200 without the list, and since the 2026 redesign the list
        // redirects to a contact form: an empty walk would retire them all, so the last
        // snapshots stay until the houses can be read again (#125)
        if (pages.length === 0) {
            // With nothing to keep, an empty walk would still retire them: fail instead
            if (keep(list, `no houses of justice listed on ${res.url}`) === 0)
                throw new Error(`No houses of justice listed on ${res.url}, and none to keep`)
            return
        }
        for (const url of pages.sort()) await get(url)
    },
}

/** The download links on a Statbel open-data page */
async function statbelDownloads(get: Get, page: string, pattern: RegExp): Promise<void> {
    const res = await get(page)
    for (const url of links(html(res), res.url)) if (pattern.test(url)) await get(url)
}

const statbel: Source = {
    name: 'statbel',
    description: 'Statbel open data: REFNIS codes and the population per judicial canton',
    hosts: ['statbel.fgov.be'],
    async fetch(get) {
        await statbelDownloads(get, 'https://statbel.fgov.be/nl/open-data/refnis-code-0', /\.zip$/)
        await statbelDownloads(
            get,
            'https://statbel.fgov.be/nl/open-data/bevolkingscijfers-gerechtelijke-kantons-2',
            /TF_POP_CANTONS_\d{4}\.zip$/,
        )
    },
}

/** Statbel's page on its geographic nomenclatures: REFNIS codes, sub-municipalities, postal codes */
export const STATBEL_GEOGRAPHY =
    'https://statbel.fgov.be/nl/over-statbel/methodologie/classificaties/geografie'

/**
 * Statbel's conversion tables from postal codes to REFNIS codes, one per state of the
 * municipalities: `…_va01012025.xlsx` is valid from 1 January 2025
 */
export const isPostalCodeTable = (url: string) =>
    /\/Conversion(?:%20| )Postal(?:%20| )code_Refnis(?:%20| )code_va\d{8}\.xlsx$/i.test(url)

const postalCodes: Source = {
    name: 'postal-codes',
    description: 'Statbel: the conversion tables from postal codes to REFNIS codes',
    hosts: ['statbel.fgov.be'],
    async fetch(get) {
        const res = await get(STATBEL_GEOGRAPHY)
        for (const url of links(html(res), res.url).sort())
            if (isPostalCodeTable(url)) await get(url)
    },
}

/**
 * The judicial cantons as geometry: the NGI's "Judicial cantons and arrondissements" dataset
 * (Territorial Divisions), GeoPackage in WGS 84, from its geo.be record
 * https://www.geo.be/catalog/details/e1f61c40-623a-11eb-9e7c-186571a04de3. The record also
 * offers Belgian Lambert 2008 and shapefiles; the parser reads this one.
 */
export const NGI_CANTONS =
    'https://ac.ngi.be/remoteclient-open/ngi-standard-open/Vectordata/TerritorialDivisions/TerritorialDivisions-JudicialCanton/e1f61c40-623a-11eb-9e7c-186571a04de3_geopackage+sqlite3_4326.zip'

const ngi: Source = {
    name: 'ngi',
    description:
        'geo.be (National Geographic Institute): the boundaries of the judicial cantons, as a GeoPackage',
    hosts: ['ac.ngi.be'],
    async fetch(get, keep) {
        try {
            await get(NGI_CANTONS)
        } catch (error) {
            // Since November 2026 ac.ngi.be's robots.txt allows only its catalogue (#195). That
            // is known and waits on the NGI's answer: keep the last boundaries, with a warning,
            // rather than fail every run. Anything else, or nothing to keep, still fails.
            if (!(error instanceof DisallowedError)) throw error
            if (keep(NGI_CANTONS, `${error.message} (#195)`) === 0) throw error
        }
    },
}

/**
 * The police zones: FOD Financiën's (AAPD) INSPIRE dataset "Police zones", the zones as the royal
 * decrees of 28 April 2000 set them, CC BY 4.0. Its ATOM feed lists a zipped shapefile per
 * reference date and projection; the walk fetches the latest one in Belgian Lambert 2008. The zip
 * also holds the table of every municipality with its zone, which is what the parser reads.
 */
export const POLICE_ZONES_FEED =
    'https://opendata.fin.belgium.be/download/ATOM/6bcbdf8f-e89f-11ec-be04-9453308970f2-en.xml'

/** A zipped shapefile of the police zones, Belgian Lambert 2008, by its reference date */
export const POLICE_ZONES_ZIP =
    /\/6bcbdf8f-e89f-11ec-be04-9453308970f2_(\d{8})_shp_3812_01000\.zip$/

const policeZones: Source = {
    name: 'police-zones',
    description: 'FOD Financiën (AAPD) open data: the police zones and their municipalities',
    hosts: ['opendata.fin.belgium.be'],
    async fetch(get) {
        const res = await get(POLICE_ZONES_FEED)
        const zips = [...html(res).matchAll(/href="([^"]+)"/g)]
            .map((m) => m[1] ?? '')
            .filter((url) => POLICE_ZONES_ZIP.test(url))
            .sort()
        const latest = zips.at(-1)
        if (!latest) throw new Error(`No police zones file listed on ${res.url}`)
        await get(latest)
    },
}

/**
 * Statbel's monthly consumer price index (base 2004), from its bestat view: what sets off each
 * indexation of the procedural indemnity (art. 8 of the KB of 26 October 2007). Statbel publishes
 * a month's index near its end, and an indexation takes effect on the first day of the next
 * month, so the sources workflow fetches this one every day.
 */
export const STATBEL_CPI =
    'https://bestat.statbel.fgov.be/bestat/api/views/59ce062b-c1d4-4347-bac5-d17440571068/result/JSON'

/**
 * Statbel's open-data file "CPI All base years": the consumer price index and the health index of
 * every month since 1920 in every base year, a zip with one `|`-separated text file. It gives
 * data/consumer-price-index.json its bases 2004, 2013 and 2025 (parse/consumer-price-index.ts).
 * Listed on https://statbel.fgov.be/nl/open-data/consumptieprijsindex-en-gezondheidsindex
 */
export const STATBEL_CPI_ALL_BASES =
    'https://statbel.fgov.be/sites/default/files/files/opendata/Consumptieprijsindex%20en%20gezondheidsindex/CPI%20All%20base%20years.zip'

const cpi: Source = {
    name: 'cpi',
    description:
        'Statbel: the monthly consumer price index, for the procedural indemnity and data/consumer-price-index.json',
    hosts: ['bestat.statbel.fgov.be', 'statbel.fgov.be'],
    async fetch(get) {
        await get(STATBEL_CPI)
        await get(STATBEL_CPI_ALL_BASES)
    },
}

/** etaamb: a copy of the Belgian Official Journal, sorted by publication date */
export const ETAAMB = 'https://etaamb.openjustice.be'

/**
 * How far back the walk reads the Official Journal. The sources run reads it twice a week, so a
 * law stays in the window for many runs; the cantons issue keeps what it found after that.
 */
export const ANNEX_WINDOW_DAYS = 60

/** A day's page on etaamb: everything the Official Journal published that day */
export const etaambDay = (url: string) =>
    /^https:\/\/etaamb\.openjustice\.be\/nl\/pub\/(\d{4})\/(\d{2})\/(\d{2})\.html$/
        .exec(url)
        ?.slice(1, 4)
        .join('-')

/**
 * A law on etaamb, in Dutch: only a law can change the annex to the Judicial Code. etaamb names
 * a page after the kind of text, so a programme law is 'programmawet-van-…' and a special law
 * 'bijzondere-wet-van-…'.
 */
export const isEtaambLaw = (url: string) =>
    /^https:\/\/etaamb\.openjustice\.be\/nl\/[a-z-]*wet-van-[\w-]+_n\d{10}\.html$/.test(url)

/**
 * What a day's page lists as published that day. Its texts link to the older laws they cite,
 * which the walk leaves alone.
 */
export const dayList = (page: string, base: string) =>
    [...page.matchAll(/<a href="([^"]+)" class="doclink day_list"/g)].map(
        ([, href = '']) => new URL(href.replaceAll('&amp;', '&'), base).href,
    )

/** The months (`YYYY/MM`) from `from` to `to`, both ISO dates */
export function months(from: string, to: string): string[] {
    const out: string[] = []
    let [year, month] = from.split('-').map(Number) as [number, number]
    const [lastYear, lastMonth] = to.split('-').map(Number) as [number, number]
    while (year < lastYear || (year === lastYear && month <= lastMonth)) {
        out.push(`${year}/${String(month).padStart(2, '0')}`)
        month++
        if (month > 12) [year, month] = [year + 1, 1]
    }
    return out
}

const etaamb: Source = {
    name: 'etaamb',
    description:
        'etaamb.openjustice.be (a copy of the Belgian Official Journal): the laws of the last 60 days, to notice one that changes the annex to the Judicial Code',
    hosts: ['etaamb.openjustice.be'],
    async fetch(get, keep, last) {
        try {
            await walkEtaamb(get, keep, last)
        } catch (error) {
            // Since December 2026 GitHub's runners can't connect to etaamb, and it has published
            // nothing since 23 November. It only says when to look at the annex, so a copy that
            // can't be reached keeps its last snapshots, with a warning, rather than fail every
            // run. A copy that answers but can't be read, or nothing to keep, still fails.
            if (!(error instanceof UnreachableError)) throw error
            if (keep(`${ETAAMB}/`, error.message) === 0) throw error
        }
    },
}

/** Walks etaamb's lists of the last ANNEX_WINDOW_DAYS days, and the laws they list */
async function walkEtaamb(get: Get, keep: Keep, last?: Last): Promise<void> {
    const today = new Date().toISOString().slice(0, 10)
    const from = new Date(Date.now() - ANNEX_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10)
    // etaamb answers 200 for a month or a day it has nothing for, so a list that comes back
    // empty looks like a quiet journal, and the laws it stopped listing would be retired
    // without a word. Each list is held to what the journal does: it fails the walk, which
    // leaves the snapshots as they were and says the copy can't be read.
    const days = new Set<string>()
    for (const month of months(from, today)) {
        const res = await get(`${ETAAMB}/nl/pub/${month}.html`)
        const own = links(html(res), res.url).filter((url) =>
            etaambDay(url)?.startsWith(month.replace('/', '-')),
        )
        if (res.status === 200 && own.length === 0) {
            // A month that's over had publications
            if (month !== months(today, today)[0])
                throw new Error(`etaamb lists no days for ${month}`)
            // The running one may not have any yet, unless its days were read before
            const reason = `etaamb lists no days for ${month} yet`
            if (keep(`${ETAAMB}/nl/pub/${month}/`, reason) > 0)
                throw new Error(`etaamb lists no days for ${month}, and listed some before`)
        }
        for (const url of own) {
            const day = etaambDay(url)
            if (day !== undefined && day >= from && day <= today) days.add(url)
        }
    }
    const laws = new Set<string>()
    const empty: string[] = []
    for (const day of [...days].sort()) {
        const res = await get(day)
        const texts = dayList(html(res), day)
        // The month's page only links the days the journal published something, so an empty
        // day is a gap in etaamb's copy (15 September 2026 is one). One gap keeps that day's
        // last snapshot with a warning, and the laws it listed are still read from it, or the
        // walk would prune them; most days empty means the lists can't be read.
        let listed = texts
        if (res.status === 200 && texts.length === 0) {
            empty.push(day)
            keep(day, `etaamb lists no texts for ${etaambDay(day) ?? day}`)
            const before = last?.(day)
            listed = before ? dayList(before.toString('utf8'), day) : []
        }
        for (const url of listed) if (isEtaambLaw(url)) laws.add(url)
    }
    if (empty.length > 0 && empty.length * 2 > days.size)
        throw new Error(
            `etaamb lists no texts for ${empty.length} of ${days.size} days since ${from}`,
        )
    // The journal publishes laws every week: none in the whole window means the lists
    // can't be read any more
    if (laws.size === 0) throw new Error(`etaamb lists no laws since ${from}`)
    for (const law of [...laws].sort()) await get(law)
}

/**
 * A source belgica doesn't fetch itself: another repository fetches it and keeps the snapshots
 * in the same format, and the sources run copies them (mirror.ts).
 */
export interface Mirror {
    name: string
    description: string
    /** The GitHub repository the snapshots are in, as owner/name */
    repository: string
    /** The snapshots' directory in that repository */
    path: string
    /** Every page the snapshots hold: a copy that lists any other, or misses one, is refused */
    urls: string[]
}

/** The annex to the Judicial Code on Justel: its Justel file number, not its numac */
export const ANNEX_JUSTEL_ID = '1967101007'

/** Justel's page of the annex's text in Dutch or French, which build-cantons.ts reads */
export const annexUrl = (lang: 'nl' | 'fr') =>
    `https://www.ejustice.just.fgov.be/cgi_loi/article.pl?language=${lang}&lg_txt=${lang[0]}&cn_search=${ANNEX_JUSTEL_ID}&caller=list`

/**
 * When the annex's snapshot was last checked longer ago than this, the freshness workflow opens
 * an issue: belgica-snapshots checks it every week, so this is three weeks missed
 */
export const ANNEX_MAX_AGE_DAYS = 21

/**
 * The annex to the Judicial Code ("Gebiedsomschrijving en zetel van hoven en rechtbanken"), in
 * Dutch and French: where the cantons and the municipalities they cover come from. ejustice
 * refuses GitHub's runners, so a private repository with its own runner fetches the two pages
 * once a week, and the sources run copies them from there (#52).
 */
export const annex: Mirror = {
    name: 'annex',
    description:
        'ejustice (Justel), copied from belgica-snapshots: the annex to the Judicial Code, for the cantons',
    repository: 'pieterjanscheir/belgica-snapshots',
    path: 'justel-annex',
    urls: [annexUrl('nl'), annexUrl('fr')],
}

export const mirrors: Mirror[] = [annex]

export const sources: Source[] = [
    courts,
    prisons,
    housesOfJustice,
    statbel,
    postalCodes,
    ngi,
    policeZones,
    cpi,
    etaamb,
]
