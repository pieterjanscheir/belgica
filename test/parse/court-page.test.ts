import { describe, expect, it } from 'vitest'

import { readCourtPage } from '../../scripts/parse/court-page.ts'

const home = '<html><head><title>Vredegerecht Test | Hoven &amp; Rechtbanken</title></head></html>'
/** A contact page with one contact block holding the given phone items */
const contactPage = (...phones: string[]) => `<html><body><main>
    <div class="paragraph paragraph--type--contact">
        ${phones.map((p) => `<div class="paragraph paragraph--type--phone"><ul><li>${p}</li></ul></div>`).join('')}
    </div></main></body></html>`
const read = (...phones: string[]) =>
    readCourtPage(
        'https://www.tribunaux-rechtbanken.be/nl/vredegerecht-test',
        home,
        contactPage(...phones),
    )

describe('readCourtPage contacts', () => {
    it('reads two numbers joined by a dash or a word as two numbers', () => {
        expect(read('02 508 65 11 - 02 508 65 12').contacts.map((c) => c.value)).toEqual([
            '+3225086511',
            '+3225086512',
        ])
        expect(read('09 234 42 15 / 09 234 42 01').contacts).toHaveLength(2)
    })

    it('keeps the text around a number as its note, without the joining word', () => {
        expect(
            read('09 234 42 15 en 09 234 42 01 (secretariaat eerste voorzitter)').contacts,
        ).toEqual([
            { type: 'phone', value: '+3292344215', note: 'secretariaat eerste voorzitter' },
            { type: 'phone', value: '+3292344201', note: 'secretariaat eerste voorzitter' },
        ])
        expect(read('+32 2 682 05 28 druk 1').contacts[0]?.note).toBe('druk 1')
    })

    it('keeps a slash inside a number', () => {
        expect(read('02/682.07.86.').contacts.map((c) => c.value)).toEqual(['+3226820786'])
    })

    it('reports what it cannot read', () => {
        const page = read('+32 682 05 28 druk 7')
        expect(page.contacts).toEqual([])
        expect(page.unreadable).toEqual(['phone: +32 682 05 28 druk 7'])
    })
})

/** A contact page whose contact tab holds the given markup */
const readTab = (tab: string) =>
    readCourtPage(
        'https://www.tribunaux-rechtbanken.be/nl/rechtbank-test',
        home,
        `<html><body><main><div class="tab-pane fade" id="list-contact"><h2>Contactgegevens</h2>
            ${tab}
        </div></main></body></html>`,
    )

describe('readCourtPage contacts written as text', () => {
    // The markup of the Ieper division of the court of first instance of West-Vlaanderen,
    // November 2026: one number to call, and per service its choice in the menu and its mailbox
    const menu = (intro: string) => `<div class="paragraph paragraph--type--text"><div>
        ${intro}
        <p>&nbsp;</p>
        <p><strong>Kies 1 - Burgerlijke en familierechtbank</strong></p>
        <ul>
            <li>Voor vragen over onder meer echtscheiding en burgerlijke procedures&nbsp;</li>
            <li><a href="mailto:WVL.REA.IEP.burgerlijk.familie@just.fgov.be">WVL.REA.IEP.burgerlijk.familie@just.fgov.be</a>&nbsp;</li>
        </ul>
        <p><strong>Kies 3 - Correctionele rechtbank</strong></p>
        <ul>
            <li>Voor vragen over strafzaken.</li>
            <li><a href="mailto:WVL.REA.IEP.correctioneel@just.fgov.be">WVL.REA.IEP.correctioneel@just.fgov.be</a>&nbsp;</li>
        </ul>
        <p><strong>Kies 3 - Overtuigingsstukken</strong></p>
        <ul>
            <li>in beslag genomen goederen</li>
            <li><a href="mailto:WVL.REA.IEP.overtuigingsstukken@just.fgov.be">WVL.REA.IEP.overtuigingsstukken@just.fgov.be</a>&nbsp;</li>
        </ul>
        <p><em>Weet u niet zeker bij welke dienst u moet zijn? Bel gerust naar het algemeen nummer, kies 1.</em></p>
    </div></div>`
    const expected = [
        { type: 'phone', value: '+3226820504' },
        {
            type: 'phone',
            value: '+3226820504',
            label: 'Burgerlijke en familierechtbank',
            note: 'Kies 1',
        },
        {
            type: 'email',
            value: 'wvl.rea.iep.burgerlijk.familie@just.fgov.be',
            label: 'Burgerlijke en familierechtbank',
        },
        { type: 'phone', value: '+3226820504', label: 'Correctionele rechtbank', note: 'Kies 3' },
        {
            type: 'email',
            value: 'wvl.rea.iep.correctioneel@just.fgov.be',
            label: 'Correctionele rechtbank',
        },
        { type: 'phone', value: '+3226820504', label: 'Overtuigingsstukken', note: 'Kies 3' },
        {
            type: 'email',
            value: 'wvl.rea.iep.overtuigingsstukken@just.fgov.be',
            label: 'Overtuigingsstukken',
        },
    ]

    it('reads a phone menu: the number, and each service with its choice and its mailbox', () => {
        const page = readTab(
            menu(
                '<h5>Bel naar <strong>02 682 05 04 </strong>en kies de juiste optie in het keuzemenu.</h5>',
            ),
        )
        expect(page.contacts).toEqual(expected)
        expect(page.unreadable).toEqual([])
    })

    it('reads the same menu when the line with the number is bold as a whole', () => {
        // The Kortrijk division's page
        const page = readTab(
            menu(
                '<h5><strong>Bel naar 02 682 05 04 en kies de juiste optie in het keuzemenu.</strong></h5>',
            ),
        )
        expect(page.contacts).toEqual(expected)
    })

    it('keeps the mailbox a page shows when the link behind it goes elsewhere, and says so', () => {
        // The Veurne division's page: its own mailboxes, over links copied from Ieper's page
        const page = readTab(`<div class="paragraph paragraph--type--text"><div>
            <h5>Bel naar <strong>02 682 17 14 </strong>en kies de juiste optie in het keuzemenu.</h5>
            <p><strong>Kies 2 - Jeugdrechtbank</strong></p>
            <ul>
                <li>Voor vragen over jeugdbescherming.</li>
                <li><a href="mailto:WVL.REA.IEP.jeugd@just.fgov.be">WVL.REA.VEU.jeugd@just.fgov.be</a>&nbsp;</li>
            </ul>
        </div></div>`)
        expect(page.contacts).toEqual([
            { type: 'phone', value: '+3226821714' },
            { type: 'phone', value: '+3226821714', label: 'Jeugdrechtbank', note: 'Kies 2' },
            { type: 'email', value: 'wvl.rea.veu.jeugd@just.fgov.be', label: 'Jeugdrechtbank' },
        ])
        expect(page.unreadable).toEqual([
            'email: 1 of 1 mailboxes are shown over a link to another address; the address shown is kept',
        ])
    })

    it('reports mailboxes in a text it cannot read, and does not guess', () => {
        const page = readTab(`<div class="paragraph paragraph--type--text"><div>
            <h3>Secretariaat Voorzitter:</h3>
            <p>02/682 01 58</p>
            <p><a href="mailto:orb.test.secretariaat@just.fgov.be">orb.test.secretariaat@just.fgov.be</a></p>
            <h3>Klachtenbehandeling:</h3>
            <p><a href="mailto:orb.test.klachten@just.fgov.be">orb.test.klachten@just.fgov.be</a></p>
        </div></div>`)
        expect(page.contacts).toEqual([])
        expect(page.unreadable).toEqual([
            'contact: 2 e-mail addresses written as text were not read',
        ])
    })

    it('says nothing about a text without contacts beside typed contact items', () => {
        const page = readTab(`<div class="paragraph paragraph--type--contact">
                <div class="paragraph paragraph--type--phone"><ul><li>02 508 65 11</li></ul></div>
            </div>
            <div class="paragraph paragraph--type--text"><div><p>Op afspraak.</p></div></div>`)
        expect(page.contacts).toEqual([{ type: 'phone', value: '+3225086511' }])
        expect(page.unreadable).toEqual([])
    })
})

describe('readCourtPage with pages under the contact page', () => {
    // The markup of the court of appeal of Ghent, December 2026: its contact page is only a menu
    const url = 'https://www.tribunaux-rechtbanken.be/nl/hof-van-beroep-gent'
    const page = (title: string, body: string) =>
        `<html><head><title>${title} | Hoven &amp; Rechtbanken</title></head><body><main>
            <div class="paragraph paragraph--type--text">${body}</div></main></body></html>`
    const menu =
        '<html><body><main><a href="/nl/hof-van-beroep-gent/contact/1">x</a></main></body></html>'
    const maps =
        '<a href="https://www.google.com/maps/place/Koophandelsplein+23,+9000+Gent/@51.0,3.7,17">Google Maps</a>'
    const readSub = (title: string, body: string, contact = menu) =>
        readCourtPage(url, page('Hof van Beroep Gent', ''), contact, [
            { url: `${url}/contact/1`, body: page(title, body) },
        ])

    it('labels each registry with its name, in a list and in a sentence', () => {
        const read = readSub(
            'De griffie van het hof van beroep Gent',
            `<ul><li>griffie bouwzaken: 09 234 54 86</li><li>griffie strafzaken: 09 234 54 81</li></ul>
            <p>Dan kan je contact opnemen met onze dienst verzoekschriften (09 234 42 18).</p>`,
        )
        expect(read.contacts).toEqual([
            { type: 'phone', value: '+3292345486', label: 'griffie bouwzaken' },
            { type: 'phone', value: '+3292345481', label: 'griffie strafzaken' },
            { type: 'phone', value: '+3292344218', label: 'dienst verzoekschriften' },
        ])
        expect(read.unreadable).toEqual([])
        expect(read.subPages).toEqual([`${url}/contact/1`])
    })

    it('labels the only number of a page with its subject', () => {
        expect(
            readSub('Onthaal hof van beroep Gent', '<p>Bel ons op het nummer 09 234 54 83.</p>')
                .contacts,
        ).toEqual([{ type: 'phone', value: '+3292345483', label: 'Onthaal' }])
    })

    it('reports numbers it cannot place, and does not guess', () => {
        const read = readSub(
            'Onthaal hof van beroep Gent',
            '<p>Bel 09 234 54 83 of anders 09 234 54 84.</p>',
        )
        expect(read.contacts).toEqual([])
        expect(read.unreadable).toEqual([
            `${url}/contact/1: 2 numbers written as text were not read`,
        ])
        expect(read.subPages).toEqual([])
    })

    it('reads the address from the map link, only when the text says the same', () => {
        const title = 'Adres / Bereikbaarheid hof van beroep Gent'
        expect(
            readSub(title, `<p>Aan het Koophandelsplein (nr. 23) in Gent (${maps}).</p>`).address,
        ).toEqual({ street: 'Koophandelsplein 23', postalCode: '9000', city: 'Gent' })
        expect(readSub(title, `<p>Parkeren kan in ${maps}.</p>`).address).toBeUndefined()
        const broken = maps.replace('Koophandelsplein+23', '%E0%A4%A')
        expect(readSub(title, `<p>${broken}</p>`).address).toBeUndefined()
    })

    it('reads the hours from the page about them', () => {
        const text = 'Het hof van beroep Gent is elke weekdag geopend van 8.30u tot 12.30u.'
        expect(readSub('Openingsuren hof van beroep Gent', `<p>${text}</p>`).openingHoursText).toBe(
            text,
        )
        expect(readSub('Onthaal hof van beroep Gent', `<p>${text}</p>`).openingHoursText).toBe(
            undefined,
        )
    })

    it('takes an address only when the number belongs to its street, and reports it otherwise', () => {
        const read = readSub(
            'Adres hof van beroep Gent',
            `<p>Koophandelsplein 2; parking: Sint-Pietersnieuwstraat 23 (${maps})</p>`,
        )
        expect(read.address).toBeUndefined()
        expect(read.unreadable).toHaveLength(1)
        expect(
            readSub('Adres hof van beroep Gent', `<p>Koophandelsplein 23, 9000 Gent ${maps}</p>`)
                .address?.street,
        ).toBe('Koophandelsplein 23')
    })

    it('does not take a street for the end of a hyphenated one', () => {
        const link = maps.replace('Koophandelsplein+23', 'Katelijnestraat+10')
        const title = 'Adres hof van beroep Gent'
        expect(readSub(title, `<p>Sint-Katelijnestraat 10 (${link})</p>`).address).toBeUndefined()
        expect(readSub(title, `<p>Katelijnestraat 10 (${link})</p>`).address?.street).toBe(
            'Katelijnestraat 10',
        )
    })

    it('keeps each service of a shared number', () => {
        expect(
            readSub(
                'De griffie van het hof van beroep Gent',
                '<ul><li>griffie bouwzaken: 09 234 54 86</li><li>griffie strafzaken: 09 234 54 86</li></ul>',
            ).contacts.map((c) => c.label),
        ).toEqual(['griffie bouwzaken', 'griffie strafzaken'])
    })

    it('reads a fax as a fax', () => {
        expect(
            readSub('Onthaal hof van beroep Gent', '<ul><li>Fax: 09 234 54 83</li></ul>').contacts,
        ).toEqual([{ type: 'fax', value: '+3292345483' }])
    })

    it('counts the numbers of the whole page before it uses the subject', () => {
        const read = readSub(
            'Onthaal hof van beroep Gent',
            '<p>Bel 09 234 54 83.</p></div><div class="paragraph paragraph--type--text"><p>Bel 09 234 54 84.</p>',
        )
        expect(read.contacts).toEqual([])
        expect(read.unreadable).toEqual([
            `${url}/contact/1: 2 numbers written as text were not read`,
        ])
    })

    it.each(['<h3>Bel 09 234 54 84</h3>', 'Bel 09 234 54 84'])(
        'counts a number outside a paragraph: %s',
        (other) => {
            const read = readSub('Onthaal hof van beroep Gent', `${other}<p>Bel 09 234 54 83.</p>`)
            expect(read.contacts).toEqual([])
            expect(read.unreadable).toEqual([
                `${url}/contact/1: 2 numbers written as text were not read`,
            ])
        },
    )

    it('reads the label of a paragraph as that of a list item', () => {
        const contacts = (body: string) => readSub('Onthaal hof van beroep Gent', body).contacts
        expect(contacts('<p>Fax: 09 234 54 83</p>')).toEqual([
            { type: 'fax', value: '+3292345483' },
        ])
        expect(contacts('<p>griffie bouwzaken: 09 234 54 86</p>')).toEqual([
            { type: 'phone', value: '+3292345486', label: 'griffie bouwzaken' },
        ])
    })

    it('reads a label on the line above its number', () => {
        const contacts = (body: string) => readSub('Onthaal hof van beroep Gent', body).contacts
        const fax = [{ type: 'fax', value: '+3292345483' }]
        expect(contacts('<ul><li>Fax:<br>09 234 54 83</li></ul>')).toEqual(fax)
        expect(contacts('<p>Fax:<br>09 234 54 83</p>')).toEqual(fax)
        expect(contacts('<p>griffie bouwzaken:<br>09 234 54 86</p>')).toEqual([
            { type: 'phone', value: '+3292345486', label: 'griffie bouwzaken' },
        ])
    })

    it.each(['10.2', '10 bis', '10bis', '10/2'])('does not take number 10 for %s', (number) => {
        const link = maps.replace('Koophandelsplein+23', 'Katelijnestraat+10')
        const read = (street: string) =>
            readSub('Adres hof van beroep Gent', `<p>${street} (${link})</p>`).address
        expect(read(`Katelijnestraat ${number}`)).toBeUndefined()
        expect(read('Katelijnestraat 10 9000 Gent')?.street).toBe('Katelijnestraat 10')
    })

    it.each([
        'Jan Janssens<br>09 234 54 83',
        'Jan Janssens: 09 234 54 83',
        'Bel Jan Janssens op 09 234 54 83.',
        'Fax ons op 09 234 54 83.',
    ])('does not give the subject to the number in "%s"', (line) => {
        const read = readSub('Onthaal hof van beroep Gent', `<p>${line}</p>`)
        expect(read.contacts).toEqual([])
        expect(read.unreadable).toEqual([
            `${url}/contact/1: 1 numbers written as text were not read`,
        ])
    })

    it.each(['Jan Janssens', 'griffie Jan Janssens', 'griffie mevr. Janssens', 'Meer weten'])(
        'leaves out the number of "%s", which may be a person\'s',
        (label) => {
            const read = readSub(
                'Onthaal hof van beroep Gent',
                `<ul><li>${label}: 09 234 54 83</li></ul>`,
            )
            expect(read.contacts).toEqual([])
            expect(read.unreadable).toHaveLength(1)
            expect(read.unreadable.join()).not.toContain('Janssens')
        },
    )

    it.each(['Vragen aan Jan Janssens.', 'Bel 09 234 54 83.', 'Mail griffie@just.fgov.be.'])(
        'leaves out opening hours with a name or a contact: %s',
        (extra) => {
            const read = readSub(
                'Openingsuren hof van beroep Gent',
                `<p>Elke werkdag van 9u tot 12u. ${extra}</p>`,
            )
            expect(read.openingHoursText).toBeUndefined()
            expect(read.unreadable.join()).toContain('opening hours')
        },
    )

    it('adds a phone when the contact page gives only another kind of contact', () => {
        const emailOnly = contactPage('02 508 65 11')
            .replaceAll('paragraph--type--phone', 'paragraph--type--email')
            .replace('02 508 65 11', 'griffie.gent@just.fgov.be')
        const read = readSub('Onthaal hof van beroep Gent', '<p>Bel 09 234 54 83.</p>', emailOnly)
        expect(read.contacts.map((c) => c.type)).toEqual(['email', 'phone'])
    })

    it('keeps what the contact page itself gives', () => {
        const read = readSub(
            'Onthaal hof van beroep Gent',
            '<p>Bel 09 234 54 83.</p>',
            contactPage('02 508 65 11'),
        )
        expect(read.contacts.map((c) => c.value)).toEqual(['+3225086511'])
        expect(read.subPages).toEqual([])
    })
})
