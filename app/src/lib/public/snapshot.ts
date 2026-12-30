/**
 * @file public/snapshot.ts
 * @description 对外稳定的数据快照（全量 JSON）契约。
 */

import type { Locale } from '@core/i18n'
import type { TemplateType } from '@core/registry/types'
import type { FormData } from '@core/schema'
import { normalizeAuthorizationDateInput } from '@core/transform'
import { batteryRowSchema } from '@core/types/battery'
import { z } from 'zod/v4'

export const REPORT_SNAPSHOT_SCHEMA_VERSION = 1 as const

export interface ReportSnapshotV1 {
  schemaVersion: typeof REPORT_SNAPSHOT_SCHEMA_VERSION
  templateType: TemplateType
  versionId: string
  locale?: Locale
  /** 全量表单数据（与 UI 内部状态一致）。 */
  data: FormData
}

const templateTypeSchema = z.enum(['cmrt', 'emrt', 'crt', 'amrt'])
const localeSchema = z.enum(['en-US', 'zh-CN'])

const companyInfoInputSchema = z
  .record(z.string(), z.union([z.string(), z.number()]))
  .superRefine((companyInfo, ctx) => {
    for (const [key, value] of Object.entries(companyInfo)) {
      if (key === 'authorizationDate') continue
      if (typeof value === 'string') continue
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: '公司信息字段必须为字符串',
      })
    }
  })

const mineralsScopeRowSchema = z.object({ id: z.string(), mineral: z.string(), reason: z.string() })

const smelterRowSchema = z.object({
  id: z.string(),
  metal: z.string(),
  smelterLookup: z.string(),
  smelterName: z.string(),
  smelterCountry: z.string(),
  combinedMetal: z.string().optional(),
  combinedSmelter: z.string().optional(),
  smelterNumber: z.string().optional(),
  smelterId: z.string().optional(),
  smelterIdentification: z.string().optional(),
  sourceId: z.string().optional(),
  smelterStreet: z.string().optional(),
  smelterCity: z.string().optional(),
  smelterState: z.string().optional(),
  smelterContactName: z.string().optional(),
  smelterContactEmail: z.string().optional(),
  proposedNextSteps: z.string().optional(),
  mineName: z.string().optional(),
  mineCountry: z.string().optional(),
  recycledScrap: z.string().optional(),
  comments: z.string().optional(),
}).catchall(z.string().optional())

const mineRowSchema = z.object({
  id: z.string(),
  metal: z.string(),
  smelterName: z.string(),
  smelterId: z.string().optional(),
  mineName: z.string(),
  mineCountry: z.string(),
  mineId: z.string().optional(),
  mineIdSource: z.string().optional(),
  mineStreet: z.string().optional(),
  mineCity: z.string().optional(),
  mineProvince: z.string(),
  mineDistrict: z.string(),
  mineContactName: z.string().optional(),
  mineContactEmail: z.string().optional(),
  proposedNextSteps: z.string().optional(),
  comments: z.string(),
}).catchall(z.string().optional())

const productRowSchema = z.object({
  id: z.string(),
  partNumber: z.string(),
  partName: z.string(),
  requestPartNumber: z.string().optional(),
  requestPartName: z.string().optional(),
  remark: z.string(),
}).catchall(z.string().optional())

// 注意：这里做“结构级”校验（顶层 keys/类型），不做“按模板版本”细粒度校验。
const snapshotV1Schema = z.object({
  schemaVersion: z.literal(REPORT_SNAPSHOT_SCHEMA_VERSION),
  templateType: templateTypeSchema,
  versionId: z.string().min(1),
  locale: localeSchema.optional(),
  data: z.object({
    companyInfo: companyInfoInputSchema,
    selectedMinerals: z.array(z.string()),
    customMinerals: z.array(z.string()),
    questions: z.record(z.string(), z.union([z.string(), z.record(z.string(), z.string())])),
    questionComments: z.record(z.string(), z.union([z.string(), z.record(z.string(), z.string())])),
    companyQuestions: z.record(z.string(), z.union([z.string(), z.record(z.string(), z.string())])),
    mineralsScope: z.array(mineralsScopeRowSchema),
    smelterList: z.array(smelterRowSchema),
    mineList: z.array(mineRowSchema),
    productList: z.array(productRowSchema),
    batteryList: z.array(batteryRowSchema).optional(),
  }),
})

export function parseSnapshot(input: unknown): ReportSnapshotV1 {
  const snapshot = snapshotV1Schema.parse(input)
  const companyInfo: Record<string, string> = {}
  for (const [key, rawValue] of Object.entries(snapshot.data.companyInfo)) {
    if (key === 'authorizationDate') {
      companyInfo[key] = normalizeAuthorizationDateInput(rawValue)
      continue
    }
    companyInfo[key] = typeof rawValue === 'string' ? rawValue : String(rawValue)
  }

  return {
    ...snapshot,
    data: {
      ...snapshot.data,
      companyInfo,
    },
  }
}

export function stringifySnapshot(snapshot: ReportSnapshotV1): string {
  // 预留：未来若要 canonical JSON（稳定 key 顺序）可在这里实现。
  return JSON.stringify(snapshot)
}
