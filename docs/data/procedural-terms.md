# Procedural terms

File: `data/procedural-terms.json`. Source: the Judicial Code (Ger.W. / C. jud.), art. 50, 55,
707, 709, 1035, 1040, 1048, 1051, 1062 and 1073.

## Why it's useful

Two questions come back in every civil case: how long before the hearing does the summons have
to be served, and how long does a party have to bring a remedy once the judgment is served. The
answers are numbers in the Judicial Code. This file holds them, each with its article, so an app
doesn't keep its own copy of "8 days" and "one month" in code.

This is the lengths, not a deadline calculator. The last day to serve a writ, or the last day to
appeal, also depends on when the term starts, on whose residence extends it and on what a
special law says for the matter. Those depend on the case and are left to you;
[what the file leaves out](#what-the-file-leaves-out) lists them.

## Source and updates

|              |                                                                                                                                                                                                                                                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source       | The Judicial Code on Justel: [part I](https://www.ejustice.just.fgov.be/eli/wet/1967/10/10/1967101052/justel) (art. 47 to 57) and [part IV](https://www.ejustice.just.fgov.be/eli/wet/1967/10/10/1967101055/justel) (art. 707 to 710, 860, 1035, 1040, 1048, 1051, 1062 and 1073)                             |
| Built by     | Hand, from the Dutch and the French text                                                                                                                                                                                                                                                                      |
| Changes when | A law changes one of the articles                                                                                                                                                                                                                                                                             |
| Covers       | The law from 9 June 2018, the day the last change to one of these articles came into force (art. 1051, by the law of 25 May 2018), by the amendment notes on Justel. The lengths are older, but the file doesn't hold the earlier texts: a lookup for an earlier day throws a `RangeError`                    |
| Checked      | On 6 December 2026, against Justel's text updated to 2 April 2026 (part I) and 27 October 2026 (part IV). The sentences are copied into `test/procedural-terms.test.ts`, which holds every length and name to them (the art. 1035 name without the words the file adds, see below); reviewed every six months |
| Licence      | CC BY 4.0                                                                                                                                                                                                                                                                                                     |

## The terms

| Term                              | id                            | Length   | Article       | Longer abroad | Over the judicial holidays |
| --------------------------------- | ----------------------------- | -------- | ------------- | ------------- | -------------------------- |
| Summons                           | `summons`                     | 8 days   | 707           | yes (709)     | no                         |
| Summons in summary proceedings    | `summons-summary-proceedings` | 2 days   | 1035 and 1040 | yes           | no                         |
| Appearance on appeal              | `appearance-on-appeal`        | 15 days  | 1062          | yes           | no                         |
| Opposition (verzet / opposition)  | `opposition`                  | 1 month  | 1048          | yes           | yes                        |
| Appeal (hoger beroep / appel)     | `appeal`                      | 1 month  | 1051          | yes           | yes                        |
| Cassation (voorziening / pourvoi) | `cassation`                   | 3 months | 1073          | yes           | no                         |

Each term has a `type`:

- **`appearance`**: the time that has to lie between the service (or notification) of the writ
  and the hearing. The summons terms are set on pain of nullity (art. 710). A judge can shorten
  them in urgent cases (art. 708, 1036 and 1040), and art. 1035 gives its two days as a minimum.
- **`remedy`**: the time a party has to bring the remedy, from the service of the decision or
  its notification under art. 792, second and third paragraph. These terms are set on pain of
  forfeiture (art. 860, second paragraph).

`name` is the term in the words of its article, in Dutch and French: 'gewone termijn van
dagvaarding' / 'délai ordinaire des citations'. Art. 1035 only says 'termijn van dagvaarding' /
'délai de citation'; there the file adds the procedure, 'in kort geding' / 'en référé'. There is
no German name: the file takes its words from the two texts on Justel.

## Longer for a party abroad

Art. 55 extends a term for a party that has no domicile, residence or elected domicile in
Belgium, when the law says so. Every term in the file says so (`extendedAbroad`), and
`abroadExtensions` holds the three cases:

| Where the party lives                        | id                                       | Days |
| -------------------------------------------- | ---------------------------------------- | ---- |
| A neighbouring country or the United Kingdom | `neighbouring-country-or-united-kingdom` | 15   |
| Another country of Europe                    | `other-european-country`                 | 30   |
| Another part of the world                    | `other-continent`                        | 80   |

`residence` is the case in the words of art. 55. The article names one country, the United
Kingdom, and describes the rest ("a neighbouring country", "another country of Europe"). The
file has no list of countries per case: which case a country falls under is for you to decide.

Which party's residence counts differs per term, and so do the exceptions:

- **Summons** (art. 707 and 709): the person summoned. No extension when the summons is served
  on them in person in Belgium, at an elected domicile in Belgium, or when they have no known
  domicile or residence anywhere.
- **Summons in summary proceedings** (art. 1035): the defendant.
- **Appearance on appeal** (art. 1062): the person the appeal is served on or notified to, with
  the same three exceptions as the summons.
- **Opposition** (art. 1048): the party that didn't appear.
- **Appeal** (art. 1051): any party the judgment was served on, or that had it served.
- **Cassation** (art. 1073): the claimant. Three more months for a person outside Belgium and
  Europe on public service, and for seafarers away at sea.

## Over the judicial holidays

An opposition or appeal term (art. 1048 and 1051) that starts and ends in the judicial holidays,
1 July to 31 August, runs until the fifteenth day of the new judicial year, 15 September
(art. 50, second paragraph). `extendedOverJudicialHolidays` is `true` for those two terms and
`false` for the others: art. 50 doesn't name the cassation term or the terms for appearing.
[`isJudicialHoliday`](/api#isjudicialholiday) tells you whether a day is in the holidays.

## Counting a term

The rules for counting are in art. 52 to 54, and the [calendar functions](./public-holidays)
cover the ones that depend on the calendar:

- A term starts the day after the act or event that sets it off and counts every day, Saturdays,
  Sundays and holidays included (art. 52).
- Its last day is part of it. When that day is a Saturday, a Sunday or a legal public holiday,
  it moves to the next working day (art. 53): [`nextWorkingDay`](/api#nextworkingday).
- A term in months runs "van de zoveelste tot de dag vóór de zoveelste" / "de quantième à veille
  de quantième" (art. 54).
- No writ may be served on a Saturday, a Sunday or a legal public holiday without a judge's
  leave (art. 47, 2°): [`previousWorkingDay`](/api#previousworkingday) gives the last day, up to
  a given day, on which that leave isn't needed.

## What the file leaves out

- **The last day itself.** Working back from a hearing to the last day to serve, or forward from
  a service to the last day to appeal, combines the rules above with the facts of the case. The
  package has the parts, not the answer.
- **When a term starts.** A notification by judicial letter, by registered letter or to the
  judicial electronic address starts a term on a different day than a service does
  (art. 53bis), and a service on a party abroad on another day again (art. 57).
- **Terms in special laws.** Art. 1073 gives its three months "unless the law sets a shorter
  term", art. 1048 and 1051 give way to supranational and international provisions, and special
  laws set terms of their own for many matters.
- **Criminal procedure.** The terms of the Code of Criminal Procedure are not in the file.
- **Other remedies**: third-party opposition (art. 1129) and the request for revocation
  (art. 1136).
- **Earlier versions.** The file holds the law from 9 June 2018 (`proceduralTermsCoverage`).
  The records have no `validFrom`: they applied since before that day.

## Use it

```ts
import { getAbroadExtension, getProceduralTerm, previousWorkingDay } from 'belgica'

getProceduralTerm('summons').length // { amount: 8, unit: 'days' }
getProceduralTerm('appeal').length // { amount: 1, unit: 'months' }
getProceduralTerm('appeal').extendedOverJudicialHolidays // true: art. 50, second paragraph
getAbroadExtension('other-european-country').days // 30
getProceduralTerm('appeal', { on: '2020-03-02' })?.length // the term as on a day
getProceduralTerm('appeal', { on: '2018-06-08' }) // RangeError: before the coverage

previousWorkingDay('2026-04-06') // '2026-04-03': Easter Monday, back past the weekend
```

## Shape

```ts
interface ProceduralTerms {
    description: string
    legalBasis: string
    terms: ProceduralTerm[] // the six
    abroadExtensions: AbroadExtension[] // the three cases of art. 55
}

interface ProceduralTerm {
    id: ProceduralTermId
    type: 'appearance' | 'remedy'
    name: Bilingual // nl, fr: the words of the article
    article: string // 'art. 707'
    length: { amount: number; unit: 'days' | 'months' }
    extendedAbroad: boolean // art. 55
    extendedOverJudicialHolidays: boolean // art. 50, second paragraph
    sources: SourceRef[] // the parts of the Judicial Code on Justel
    validFrom?: string
    validTo?: string
}

interface AbroadExtension {
    id: AbroadExtensionId
    residence: Bilingual // where the party lives, in the words of art. 55
    days: number
    sources: SourceRef[]
    validFrom?: string
    validTo?: string
}
```
