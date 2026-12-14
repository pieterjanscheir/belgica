import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'

import {
    buildConsumerPriceIndex,
    compareWithView,
    FIRST_MONTH,
    readCpiFile,
} from '../../scripts/parse/consumer-price-index.ts'
import { STATBEL_CPI, STATBEL_CPI_ALL_BASES } from '../../scripts/sources/catalog.ts'
import { Store } from '../../scripts/sources/store.ts'

const HEADER =
    'NM_YR|NM_MTH|MS_CPI_IDX|MS_CPI_INFL|MS_WT_CPI|MS_HLTH_IDX|_FREQ_|NM_BASE_YR|MS_WTHOUT_ENE_IDX'

/** A row as Statbel writes it: eight decimals, '.' for no value */
const row = (year: number, month: number, base: string, cpi: string, health = '.') =>
    `${year}|${month}|${cpi}|.|1000|${health}|.|${base}|.`

/** The real values of August to November 2023, from "CPI All base years" */
const AUTUMN_2023 = [
    [8, '152.42', '129.12', '94.89'],
    [9, '151.37', '128.23', '94.24'],
    [10, '151.89', '128.67', '94.56'],
    [11, '152.15', '128.89', '95.26'],
] as const

function file(rows: string[] = []): string {
    const lines = [HEADER]
    for (const [m, b2004, b2013, b2025] of AUTUMN_2023) {
        lines.push(row(2023, m, '2004', `${b2004}000000`))
        lines.push(row(2023, m, '2013', `${b2013}000000`, '128.50000000'))
        lines.push(row(2023, m, '2025', `${b2025}000000`))
    }
    // Rows the parser leaves out: another base, a month before FIRST_MONTH, an unpublished month
    lines.push(row(2023, 8, '1996', '180.00000000'))
    lines.push(row(1999, 12, '2013', '73.00000000'))
    lines.push(row(2023, 12, '2013', '.'))
    return '﻿' + [...lines, ...rows].join('\r\n') + '\r\n'
}

describe('readCpiFile', () => {
    it('reads each month in the three bases, oldest first', () => {
        const months = readCpiFile(file())
        expect(months.map((m) => m.month)).toEqual(['2023-08', '2023-09', '2023-10', '2023-11'])
        expect(months[0]).toEqual({
            month: '2023-08',
            cpi: { '2004': 152.42, '2013': 129.12, '2025': 94.89 },
            health: { '2013': 128.5 },
        })
        expect(FIRST_MONTH).toBe('2000-01')
    })

    it('throws on a missing column, a cell it can’t read, or two rows for one month', () => {
        expect(() => readCpiFile('NM_YR|NM_MTH\n2023|8')).toThrow(/no column MS_CPI_IDX/)
        expect(() => readCpiFile(file([row(2023, 8, '2013', 'n/a')]))).toThrow(/isn't a number/)
        expect(() => readCpiFile(file([row(2023, 8, '2013', '129.125')]))).toThrow(
            /more than two decimals/,
        )
        expect(() => readCpiFile(file([row(2023, 8, '2013', '129.12')]))).toThrow(
            /two rows for 2023-08, base 2013/,
        )
        expect(() => readCpiFile(file([`2023|13|1.00|.|.|.|.|2013|.`]))).toThrow(
            /no year and month/,
        )
    })

    it('throws on a gap, or a month without a value in one of the bases', () => {
        expect(() => readCpiFile(file([row(2024, 1, '2013', '130.00')]))).toThrow(
            /2023-12 is missing/,
        )
        expect(() =>
            readCpiFile(file([row(2023, 12, '2004', '153.00'), row(2023, 12, '2013', '129.50')])),
        ).toThrow(/2023-12 has no index in base 2025/)
        expect(() => readCpiFile(HEADER)).toThrow(/no month from 2000-01/)
    })
})

describe('compareWithView', () => {
    it('names a month whose base-2004 value differs from the bestat view', () => {
        const months = readCpiFile(file())
        expect(compareWithView(months, [{ month: '2023-08', index: 152.42 }])).toEqual([])
        expect(compareWithView(months, [{ month: '2023-09', index: 151.38 }])).toEqual([
            'cpi: 2023-09 is 151.37 in base 2004 in the open-data file, 151.38 in the bestat view',
        ])
        // A month the file doesn't have isn't compared
        expect(compareWithView(months, [{ month: '2026-01', index: 1 }])).toEqual([])
    })
})

/** A one-entry zip archive, as Statbel serves the file */
function zip(name: string, text: string): Buffer {
    const data = Buffer.from(text)
    const raw = deflateRawSync(data)
    const nameBytes = Buffer.from(name)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(raw.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(8, 10)
    central.writeUInt32LE(raw.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(1, 8)
    end.writeUInt16LE(1, 10)
    end.writeUInt32LE(central.length + nameBytes.length, 12)
    end.writeUInt32LE(local.length + nameBytes.length + raw.length, 16)
    return Buffer.concat([local, nameBytes, raw, central, nameBytes, end])
}

describe('buildConsumerPriceIndex', () => {
    let root = ''
    afterEach(() => {
        rmSync(root, { recursive: true, force: true })
    })
    const snapshot = (files: { status: number; body: Buffer; view?: unknown }) => {
        root = mkdtempSync(join(tmpdir(), 'cpi-file-'))
        const store = new Store(root, 'cpi')
        store.put(STATBEL_CPI_ALL_BASES, {
            url: STATBEL_CPI_ALL_BASES,
            status: files.status,
            contentType: 'application/zip',
            body: files.body,
        })
        if (files.view !== undefined)
            store.put(STATBEL_CPI, {
                url: STATBEL_CPI,
                status: 200,
                contentType: 'application/json',
                body: Buffer.from(JSON.stringify(files.view)),
            })
        store.save({ prune: true })
    }

    it('builds the data file from the zip, checked against the bestat view', () => {
        snapshot({
            status: 200,
            body: zip('CPI All base years.txt', file()),
            view: { facts: [{ Maand: 'November 2023', Consumptieprijsindex: 152.15000000000003 }] },
        })
        const result = buildConsumerPriceIndex(root)
        expect(result.problems).toEqual([])
        expect(result.notes).toEqual(['cpi file: 4 months, the last 2023-11'])
        expect(result.data?.source.url).toBe(STATBEL_CPI_ALL_BASES)
        expect(result.data?.source.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        expect(result.data?.months).toHaveLength(4)
    })

    it('stops the build when base 2004 disagrees with the view, or the file can’t be read', () => {
        snapshot({
            status: 200,
            body: zip('CPI All base years.txt', file()),
            view: { facts: [{ Maand: 'November 2023', Consumptieprijsindex: 152.2 }] },
        })
        expect(buildConsumerPriceIndex(root).problems).toHaveLength(1)
        rmSync(root, { recursive: true, force: true })
        snapshot({ status: 200, body: zip('readme.pdf', 'no index') })
        expect(buildConsumerPriceIndex(root).problems[0]).toMatch(/readme\.pdf/)
    })

    it('says so without a view, and writes nothing without a good snapshot', () => {
        snapshot({ status: 200, body: zip('CPI All base years.txt', file()) })
        expect(buildConsumerPriceIndex(root).notes).toContain(
            'cpi file: no bestat view to check base 2004 against',
        )
        rmSync(root, { recursive: true, force: true })
        snapshot({ status: 503, body: Buffer.from('down') })
        expect(buildConsumerPriceIndex(root)).toEqual({
            problems: [],
            notes: ['cpi file: the last fetch failed; the data is kept'],
        })
        rmSync(root, { recursive: true, force: true })
        root = mkdtempSync(join(tmpdir(), 'cpi-file-'))
        expect(buildConsumerPriceIndex(root)).toEqual({
            problems: [],
            notes: ['cpi file: no snapshot yet'],
        })
    })
})
