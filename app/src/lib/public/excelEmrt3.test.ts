import { readFileSync } from 'node:fs'

import { EMRT_COUNTRY_OPTIONS } from '@core/data/countries'
import { getVersionDef } from '@core/registry'
import { createBatteryRow } from '@core/rules/battery'
import { createEmptyFormData } from '@core/template/formDefaults'
import { BATTERY_FIELDS } from '@core/types/battery'
import { expect, test } from 'vitest'

import { getSheetXml, isFormulaCell, loadXlsxContext, readCellText } from './_xlsx'
import { exportToExcel } from './excel'
import type { ReportSnapshotV1 } from './snapshot'

const templateXlsx = new Uint8Array(readFileSync('templates/EMRT/EMRT_3.0.xlsx')).buffer
const stage = 'Battery Manufacturer'

function makeSnapshot(): ReportSnapshotV1 {
  const data = createEmptyFormData(getVersionDef('emrt', '3.0'))
  Object.assign(data.companyInfo, { declarationScope: 'B', batteryAnswer: 'Yes', batteryEB1: 'Partially Yes' })
  data.batteryList = [createBatteryRow('1', { stage, facilityName: 'Test' })]
  return { schemaVersion: 1, templateType: 'emrt', versionId: '3.0', data }
}

async function exported(snapshot: ReportSnapshotV1) {
  const blob = await exportToExcel({ templateXlsx, snapshot })
  const ctx = await loadXlsxContext(await blob.arrayBuffer())
  const sheet = (name: string) => getSheetXml(ctx, name)
  const read = (xml: string, ref: string) => readCellText(xml, ref, ctx.sharedStrings)
  return { sheet, read }
}

test('三个国家下拉与原文件 CL 的 249 项逐项一致', async () => {
  const ctx = await loadXlsxContext(templateXlsx)
  const xml = getSheetXml(ctx, 'C')
  const countries = Array.from({ length: 249 }, (_, i) => readCellText(xml, `B${i + 2}`, ctx.sharedStrings))
  expect(EMRT_COUNTRY_OPTIONS).toEqual(countries.map(value => ({ value, label: value })))
  expect(new Set(countries).size).toBe(249)
})

test('EMRT 3.0 四表首末行、电池手填及清空材质、共享公式、矿种移位与辅助列', async () => {
  const snapshot = makeSnapshot()
  const { data } = snapshot
  data.selectedMinerals = ['nickel']
  data.questions.Q1 = { nickel: 'Yes', cobalt: 'No' }
  data.companyQuestions.C = { nickel: 'No' }
  data.productList = Array.from({ length: 995 }, (_, index) =>
    ({ id: String(index), partNumber: `P${index}`, partName: 'Product', remark: 'end' }))
  data.smelterList = Array.from({ length: 2500 }, (_, index) => ({
    id: `smelter-new-${index}`, metal: 'nickel', smelterLookup: 'Smelter not listed',
    smelterName: 'Factory', smelterCountry: 'VIET NAM', mineCountry: 'scrap', combinedMetal: 'nickel',
  }))
  Object.assign(data.smelterList[0], { id: 'external-id', smelterNumber: 'custom' })
  data.mineList = Array.from({ length: 2500 }, (_, index) => ({
    id: String(index), metal: 'nickel', smelterName: 'Factory', mineName: 'Mine',
    mineCountry: 'ÅLAND ISLANDS', mineProvince: '', mineDistrict: '', comments: 'end',
  }))
  data.batteryList = Array.from({ length: 2500 }, (_, index) =>
    createBatteryRow(String(index), { stage, facilityName: `Factory ${index}`, comments: 'end' }))
  const first = createBatteryRow('0', {
    ...Object.fromEntries(BATTERY_FIELDS.map(key => [key, key])), stage, materials: 'A & B',
    country: 'TÜRKİYE', comments: '<test>',
  })
  data.batteryList[0] = first
  data.batteryList[2].materials = ''
  data.batteryList[2499].materials = 'last'
  const { sheet, read } = await exported(snapshot)
  const decl = sheet('Declaration')
  expect(read(decl, 'D9')).toMatch(/^B/)
  expect(read(decl, 'J10')).toBe('Yes')
  expect(read(decl, 'D12')).toBe('(Delete Cobalt)')
  expect(read(decl, 'G13')).toBe('Nickel')
  expect(read(decl, 'D30')).toBe('Yes')
  expect(read(decl, 'D120')).toBe('No')
  expect(isFormulaCell(decl, 'H11')).toBe(true)
  const battery = sheet('Battery SC List')
  expect(read(battery, 'E4')).toBe('Partially Yes')
  expect(isFormulaCell(battery, 'E6')).toBe(true)
  BATTERY_FIELDS.forEach((key, index) => {
    expect(read(battery, `${String.fromCharCode(65 + index)}11`)).toBe(first[key])
  })
  expect(battery).toContain('<f>IF(A12=')
  expect(battery).not.toContain('ref="B11:B74"')
  expect(isFormulaCell(battery, 'B13')).toBe(false)
  expect(read(battery, 'B13')).toBe('')
  expect(battery).toContain('ref="B75:B138"')
  expect(read(battery, 'B2510')).toBe('last')
  expect(read(battery, 'N2510')).toBe('end')
  expect(battery).toContain('F11:F2510')
  const products = sheet('Product List')
  expect(read(products, 'C6')).toBe('Product')
  expect(read(products, 'B1000')).toBe('P994')
  expect(read(products, 'F1000')).toBe('end')
  const smelters = sheet('Smelter List')
  expect(read(smelters, 'E5')).toBe('VIET NAM')
  expect(read(smelters, 'O2504')).toBe('scrap')
  expect(isFormulaCell(smelters, 'R5')).toBe(true)
  expect(isFormulaCell(smelters, 'AC5')).toBe(true)
  const mines = sheet('Mine List')
  expect(read(mines, 'F5')).toBe('ÅLAND ISLANDS')
  expect(read(mines, 'M2504')).toBe('end')
}, 30000)

test.each([['A', '', ''], ['B', 'Yes', 'No']])('范围 %s 无需明细，保留公式及原快照', async (scope, answer, eb1) => {
  const snapshot = makeSnapshot()
  Object.assign(snapshot.data.companyInfo, { declarationScope: scope, batteryEB1: 'No' })
  const { sheet, read } = await exported(snapshot)
  const battery = sheet('Battery SC List')
  expect(read(sheet('Declaration'), 'J10')).toBe(answer)
  expect(read(battery, 'E4')).toBe(eb1)
  expect(read(battery, 'C11')).toBe('')
  expect(battery).toContain('ref="B11:B74"')
  expect(snapshot.data.batteryList).toHaveLength(1)
}, 15000)

test.each([
  ['productList', 995], ['mineList', 2500], ['smelterList', 2500], ['batteryList', 2500],
] as const)('%s 超出 %i 行时中止导出', async (key, limit) => {
  const snapshot = makeSnapshot()
  const rows = snapshot.data[key]
  if (!rows) throw new Error(key)
  rows.length = limit + 1
  await expect(exportToExcel({ templateXlsx, snapshot })).rejects.toThrow(RangeError)
})
