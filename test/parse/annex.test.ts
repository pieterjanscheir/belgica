import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { annexText, readAnnex } from '../../scripts/parse/annex.ts'
import { annexUrl } from '../../scripts/sources/catalog.ts'
import { Store } from '../../scripts/sources/store.ts'

/** Justel's page, trimmed: the table of contents, then the articles */
const JUSTEL = `<html><body>
<p>Titel</p><p>Bijvoegsel (tekstbijwerking tot 28-05-2024)</p>
<p>Inhoudstafel: Art. 1, Art. 2</p>
<p>Art. M1. Afdeling 1. - Gebiedsomschrijving &amp; zetel<br>1. De gemeenten Aartselaar en Boom vormen het kanton Boom</p>
</body></html>`

describe('annexText', () => {
    it('reads the text from the first fictive article, without markup, and its date', () => {
        expect(annexText(JUSTEL, 'nl')).toEqual({
            body: 'Art. M1. Afdeling 1. - Gebiedsomschrijving & zetel 1. De gemeenten Aartselaar en Boom vormen het kanton Boom ',
            consolidatedTo: '2024-05-28',
        })
    })

    it('reads the French date', () => {
        const fr = JUSTEL.replace('tekstbijwerking tot', 'mise &agrave; jour au')
        expect(annexText(fr, 'fr').consolidatedTo).toBe('2024-05-28')
    })

    it.each([
        ['Justel’s throttling notice', '<html>HTTP Request throttled</html>', /throttling/],
        ['a page without a date', JUSTEL.replace('tekstbijwerking tot 28-05-2024', ''), /date/],
        ['a page without the articles', JUSTEL.replace('Art. M1.', 'Art. 1.'), /not found/],
    ])('refuses %s', (_, html, error) => {
        expect(() => annexText(html, 'nl')).toThrow(error)
    })
})

describe('readAnnex', () => {
    it('reads the snapshot as Windows-1252, with the date it was checked', () => {
        const root = mkdtempSync(join(tmpdir(), 'annex-'))
        const store = new Store(root, 'annex')
        const body = Buffer.from(JUSTEL.replace('zetel', 'siège'), 'latin1')
        store.put(annexUrl('fr'), {
            url: annexUrl('fr'),
            status: 200,
            contentType: 'text/html; charset=ISO-8859-1',
            body,
        })
        store.save({ prune: false })
        const annex = readAnnex(root, 'fr')
        expect(annex.body).toContain('& siège')
        expect(annex.checked).toBe(new Date().toISOString().slice(0, 10))
        expect(() => readAnnex(root, 'nl')).toThrow(/No good snapshot of the annex \(nl\)/)
    })

    it('says how to get the snapshots when there are none', () => {
        const root = mkdtempSync(join(tmpdir(), 'annex-'))
        expect(() => readAnnex(root, 'nl')).toThrow(/pnpm fetch:sources annex/)
    })
})

describe('annexText’s markup', () => {
    it('removes a tag that removing another one puts together, and decodes each entity once', () => {
        const html = JUSTEL.replace('Gebiedsomschrijving', '<<b>b>Gebied</b> &amp;lt; &#233;')
        const { body } = annexText(html, 'nl')
        expect(body).not.toContain('<')
        expect(body).toContain('Gebied &lt; é')
    })
})
