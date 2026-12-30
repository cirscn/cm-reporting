import { createBatteryRow } from '@core/rules/battery'
import { deepCloneJson } from '@core/template/strings'
import { BATTERY_FIELDS } from '@core/types/battery'

import type { ReportSnapshotV1 } from '../../snapshot'

import type { ExportContext } from './conversionTypes'
import { patchCompanyInfo } from './exportCompany'
import { patchCompanyQuestions } from './exportCompanyQuestions'
import { patchMines } from './exportMines'
import { patchProducts } from './exportProducts'
import { patchRangeQuestions } from './exportRangeQuestions'
import { patchAmrtReasons } from './exportReasons'
import { patchSmelters } from './exportSmelters'
import { getCirsGpmLegacyPlan } from './planCache'
import type { CirsGpmLegacyReport, CirsGpmLegacyRoundtripContext } from './types'

export function internalToCirsGpmLegacy(
  snapshot: ReportSnapshotV1,
  ctx: CirsGpmLegacyRoundtripContext,
): CirsGpmLegacyReport {
  if (snapshot.templateType !== ctx.templateType || snapshot.versionId !== ctx.versionId) {
    throw new Error('snapshot does not match ctx templateType/versionId')
  }
  const context: ExportContext = {
    out: deepCloneJson(ctx.original),
    plan: getCirsGpmLegacyPlan(ctx.templateType, ctx.versionId),
    data: snapshot.data,
    ctx,
  }
  patchCompanyInfo(context)
  if (context.plan.versionDef.hasBatteryList) {
    const { companyInfo, batteryList } = context.data
    for (const key of ['batteryAnswer', 'batteryEB1'] as const) {
      const value = companyInfo[key] ?? ''
      if (value !== (ctx.original.cmtCompany?.[key] ?? '')) {
        context.out.cmtCompany ??= {}
        context.out.cmtCompany[key] = value || null
      }
    }
    if (batteryList?.length || ctx.original.batteryList || companyInfo.batteryAnswer) {
      context.out.batteryList = (batteryList ?? []).map(row => {
        const index = /^battery-(\d+)$/.exec(row.id)?.[1]
        const original = index === undefined ? undefined : ctx.original.batteryList?.[Number(index)]
        const item = { ...original }
        const initial = original && createBatteryRow(row.id, original)
        for (const key of BATTERY_FIELDS) {
          // 区分未改动的缺失值、null 与用户手动清空的材质。
          if (!initial || row[key] !== initial[key] || (key === 'country' && row.country)) {
            item[key] = row[key]
          }
        }
        return item
      })
    }
  }
  patchRangeQuestions(context)
  patchCompanyQuestions(context)
  patchSmelters(context)
  patchMines(context)
  patchProducts(context)
  patchAmrtReasons(context)
  return context.out
}
