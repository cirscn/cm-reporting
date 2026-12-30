import { matchEmrtCountry, normalizeMineCountry, normalizeSmelterCountry } from '@core/data/countries'
import type { FormData } from '@core/schema'
import { BATTERY_FIELDS, type BatteryField, type BatteryRow } from '@core/types/battery'

export const BATTERY_LIMIT = 2500
export const BATTERY_ANSWERS = ['Yes', 'No', 'Unknown', 'Not declaring']
export const EB1_ANSWERS = ['Yes', 'Partially Yes', 'No', 'Unknown']
export const STAGE_MATERIALS = new Map([
  ['Battery Manufacturer', 'Co, Graphite, Li, Ni'],
  ['Cathode Active Material (CAM) Manufacturer', 'Co, Li, Ni'],
  ['Anode Active Material (AAM) Manufacturer', 'Graphite, Li'],
])

export function batteryTextLimit(field: BatteryField) {
  return field === 'proposedNextSteps' || field === 'comments' ? 200 : 100
}

export function createBatteryRow(id: string, input: Partial<Record<BatteryField, string | null>> = {}): BatteryRow {
  const stage = input.stage?.trim() ?? ''
  const data = Object.fromEntries(BATTERY_FIELDS.map(key => [key, input[key] ?? ''])) as Record<BatteryField, string>
  return {
    ...data, id, stage,
    country: matchEmrtCountry(data.country) ?? data.country,
    materials: input.materials ?? STAGE_MATERIALS.get(stage) ?? '',
  }
}

export function batteryRequirements(info: FormData['companyInfo']) {
  const product = info.declarationScope === 'B'
  const needsEB1 = product && info.batteryAnswer === 'Yes'
  const eb1Answered = EB1_ANSWERS.includes(info.batteryEB1)
  const details = needsEB1 && (info.batteryEB1 === 'Yes' || info.batteryEB1 === 'Partially Yes')
  return { product, needsEB1, eb1Answered, details }
}

/** 仅在完成或导出时去掉不适用的数据，暂存时保留草稿。 */
export function applicableBatteryData(data: FormData): FormData {
  const { product, needsEB1, details } = batteryRequirements(data.companyInfo)
  return {
    ...data,
    companyInfo: {
      ...data.companyInfo,
      batteryAnswer: product ? data.companyInfo.batteryAnswer ?? '' : '',
      batteryEB1: needsEB1 ? data.companyInfo.batteryEB1 ?? '' : '',
    },
    smelterList: data.smelterList.map(normalizeSmelterCountry),
    mineList: data.mineList.map(normalizeMineCountry),
    batteryList: details ? data.batteryList?.map(row => createBatteryRow(row.id, row)) ?? [] : [],
  }
}

export function invalidBatteryFields(row: BatteryRow) {
  return BATTERY_FIELDS.filter(key => {
    if (key === 'stage') return !STAGE_MATERIALS.has(row.stage)
    if (key === 'country') return !!row.country && !matchEmrtCountry(row.country)
    if (key === 'facilityName' && !row.facilityName.trim()) return true
    return row[key].length > batteryTextLimit(key)
  })
}
