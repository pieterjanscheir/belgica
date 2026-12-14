# Consumer price index

File: `data/consumer-price-index.json`. Source: Statbel, the open-data file "CPI All base years".

## Why it's useful

Belgian law keeps many amounts in step with prices by indexing them with Statbel's consumer price
index or its health index: the new amount is the base amount times the new index, divided by a
starting index. Each law names its base year, and an index of one base can't be compared with an
index of another:

- **The procedural indemnity** follows the consumer price index in **base 2004** (art. 8 of the KB
  of 26 October 2007). belgica's [procedural indemnity](./procedural-indemnities) is indexed by it.
- **The bailiffs' tariff** is indexed every 1 January by the average index of August to November of
  the year before, in **base 2013**, from a starting index of 128.73 (art. 5 of the KB of 30
  November 1976, since 1 October 2024).
- **Base 2025** is Statbel's current base.

`getIndex` gives a month's index in a base, `getAverageIndex` the average over a run of months, as
such formulas need it.

## Source and updates

|              |                                                                                                                                                                                                                                                                                     |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source       | [Statbel: CPI All base years](https://statbel.fgov.be/sites/default/files/files/opendata/Consumptieprijsindex%20en%20gezondheidsindex/CPI%20All%20base%20years.zip), listed on [Statbel's open data](https://statbel.fgov.be/nl/open-data/consumptieprijsindex-en-gezondheidsindex) |
| Built by     | `pnpm build:data`, from the snapshot of the file (`scripts/parse/consumer-price-index.ts`)                                                                                                                                                                                          |
| Changes when | Every month: Statbel publishes a month's index near its end                                                                                                                                                                                                                         |
| Covers       | Every month from January 2000 to the last one Statbel has published; `getIndex` returns `null` outside them                                                                                                                                                                         |
| Checked      | Daily: the sources run fetches the file with the index the procedural indemnity reads, and the build stops when the two give a month a different value in base 2004                                                                                                                 |
| Licence      | © Statbel, [CC BY 4.0](https://statbel.fgov.be/en/cc-40)                                                                                                                                                                                                                            |

The values are Statbel's, with two decimals, as it publishes them. For the months before a base
year was introduced, Statbel gives the index converted to that base; belgica keeps those values as
Statbel gives them and doesn't convert anything itself.

## Look up an index

```ts
import { getAverageIndex, getIndex } from 'belgica/consumer-price-index'

getIndex('2023-11', '2013') // 128.89
getIndex('2023-11', '2013', 'health') // 128.55, the health index
getIndex('1999-12', '2013') // null: before January 2000

// The bailiffs' tariff on 1 January 2026: the average of August to November 2025, base 2013
getAverageIndex('2025-08', '2025-11', '2013') // 135.485
```

`getAverageIndex` doesn't round: laws round differently, or not at all, and an average can fall
exactly halfway, like 135.485 above. Round it as the law you apply says.

## Shape

```ts
type CpiBase = '2004' | '2013' | '2025'

interface ConsumerPriceIndex {
    description: string
    source: { url: string; retrieved: string } // the file, and when its content last changed
    months: CpiMonth[] // oldest first, without gaps
}

interface CpiMonth {
    month: string // YYYY-MM
    cpi: Partial<Record<CpiBase, number>> // the consumer price index, by base year
    health?: Partial<Record<CpiBase, number>> // the health index, by base year
}
```
