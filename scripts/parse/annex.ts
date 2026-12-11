/**
 * The annex to the Judicial Code from its snapshots (the `annex` source, copied from
 * belgica-snapshots: catalog.ts), for build-cantons.ts: the text in one language, from the first
 * fictive article on, and the last publication date that text includes.
 */
import { readFileSync } from 'node:fs'

import { annexUrl } from '../sources/catalog.ts'
import { Snapshots } from '../sources/store.ts'

export type AnnexLang = 'nl' | 'fr'

export interface AnnexText {
    /** The text, without markup, from "Art. M1." on */
    body: string
    /**
     * Justel's "tekstbijwerking tot" / "mise à jour au": the last publication date the text
     * includes, as an ISO date. The sources run compares the laws that change the annex against
     * it (annex-amendments.ts), so it has to be the date of the text the cantons are read from.
     */
    consolidatedTo: string
}

/** The annex's text and date from Justel's page, as decoded text */
export function annexText(html: string, lang: AnnexLang): AnnexText {
    if (html.includes('HTTP Request throttled'))
        throw new Error(`Annex text (${lang}): the snapshot is Justel's throttling notice`)
    const date =
        /(?:tekstbijwerking tot|mise (?:à|&agrave;) jour au) (\d{2})-(\d{2})-(\d{4})/i.exec(html)
    if (!date) throw new Error(`Annex text (${lang}): no "tekstbijwerking tot" date`)
    // Tags until none are left (removing one can join the pieces of another), then the entities
    // in one pass, so `&amp;lt;` stays the text `&lt;`
    let stripped = html.replace(/<br\s*\/?>/gi, ' ')
    for (let before = ''; before !== stripped;) {
        before = stripped
        stripped = stripped.replace(/<[^>]*>/g, '')
    }
    const text = stripped
        .replace(/&(lt|gt|amp|nbsp|#\d+);/g, (_, name: string) =>
            name.startsWith('#') ?
                String.fromCodePoint(Number(name.slice(1)))
            :   (({ lt: '<', gt: '>', amp: '&', nbsp: ' ' } as Record<string, string>)[name] ?? ''),
        )
        .replace(/\s+/g, ' ')
    // The article text starts at the first fictive article; the table of contents doesn't list it
    const start = text.indexOf('Art. M1.')
    if (start === -1) throw new Error(`Annex text (${lang}) not found`)
    return { body: text.slice(start), consolidatedTo: `${date[3]}-${date[2]}-${date[1]}` }
}

/** The annex in one language, from the snapshots under `root` */
export function readAnnex(root: string, lang: AnnexLang): AnnexText & { checked: string } {
    let snapshots: Snapshots
    try {
        snapshots = new Snapshots(root, 'annex')
    } catch (error) {
        throw new Error(
            `No snapshots of the annex in ${root}/annex: check out the sources branch there, or run ` +
                '`pnpm fetch:sources annex` with SNAPSHOTS_TOKEN set',
            { cause: error },
        )
    }
    const url = annexUrl(lang)
    const path = snapshots.path(url)
    const entry = snapshots.entry(url)
    if (!path || !entry) throw new Error(`No good snapshot of the annex (${lang}): ${url}`)
    // Justel serves the annex in Windows-1252, whatever its header says
    const html = new TextDecoder('windows-1252').decode(readFileSync(path))
    return { ...annexText(html, lang), checked: entry.checked }
}
