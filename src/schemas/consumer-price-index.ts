import { z } from 'zod'
import { sourceRefSchema } from './common.ts'

/** The base years on file: 2004 (the procedural indemnity), 2013 (the bailiffs' tariff) and 2025 */
export const cpiBaseSchema = z.enum(['2004', '2013', '2025'])
/** The base years on file: 2004 (the procedural indemnity), 2013 (the bailiffs' tariff) and 2025 */
export type CpiBase = z.infer<typeof cpiBaseSchema>

/** A month, YYYY-MM */
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)

/** An index value; two decimals, as Statbel publishes it (test/consumer-price-index.test.ts) */
const indexValue = z.number().positive()
/** One value per base year, for the bases Statbel gives a value in */
const byBase = z.partialRecord(cpiBaseSchema, indexValue)

/** One month of the consumer price index and the health index */
export const cpiMonthSchema = z.strictObject({
    /** The month, YYYY-MM */
    month: monthSchema,
    /** The consumer price index (consumptieprijsindex, indice des prix à la consommation), by base year */
    cpi: byBase,
    /** The health index (gezondheidsindex, indice santé), by base year; none before 1994 */
    health: byBase.exactOptional(),
})
/** One month of the consumer price index and the health index */
export type CpiMonth = z.infer<typeof cpiMonthSchema>

/** Statbel's monthly consumer price index and health index, in several base years */
export const consumerPriceIndexSchema = z.strictObject({
    /** What the series are, in Dutch */
    description: z.string(),
    /** Statbel's open-data file the values are taken from */
    source: sourceRefSchema,
    /** Every month on file, oldest first, without gaps */
    months: z.array(cpiMonthSchema).min(1),
})
/** Statbel's monthly consumer price index and health index, in several base years */
export type ConsumerPriceIndex = z.infer<typeof consumerPriceIndexSchema>
