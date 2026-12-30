import { getTemplateTypes, getVersionDef, getVersions } from '@core/registry'
import { applicableBatteryData, batteryTextLimit, createBatteryRow, invalidBatteryFields, STAGE_MATERIALS } from '@core/rules/battery'
import { runChecker } from '@core/rules/checker'
import { getPageKeyForFieldPath } from '@core/rules/fieldPath'
import { buildCheckerSummary } from '@core/rules/summary'
import { createEmptyFormData } from '@core/template/formDefaults'
import { getWorkflowPages } from '@core/template/workflow'
import { BATTERY_FIELDS, type BatteryRow } from '@core/types/battery'
import { resolveTemplateRoute } from '@shell/routing/resolveTemplateRoute'
import { buildRuleInput } from '@shell/store/ruleContext'
import { getFormData } from '@shell/store/templateFormData'
import { createTemplateStore } from '@shell/store/templateStoreFactory'
import { expect, test } from 'vitest'

import { cirsGpmLegacyAdapter as adapter } from './adapters/cirsGpmLegacyAdapter'
import { parseSnapshot, stringifySnapshot, type ReportSnapshotV1 } from './snapshot'
import { submitReport } from './submit'

const def = getVersionDef('emrt', '3.0')
const stage = 'Battery Manufacturer'
const valid = createBatteryRow('r1', { stage, facilityName: 'Factory' })
const incomplete = createBatteryRow('r2', { stage: 'invalid', facilityName: '  ' })
const product = { id: 'p', partNumber: '10', partName: 'Product', remark: '' }

function check(scope: string, answer: string, eb1: string, rows: BatteryRow[], products = [product]) {
  const data = createEmptyFormData(def)
  Object.assign(data.companyInfo, { declarationScope: scope, batteryAnswer: answer, batteryEB1: eb1 })
  data.productList = products
  data.batteryList = rows
  const rules = buildRuleInput(data)
  const paths = runChecker(def, rules, data).map(item => item.fieldPath)
    .filter(key => /^(companyInfo\.battery|batteryList|productList)/.test(key))
  const { summary: { sections } } = buildCheckerSummary(def, rules, data, key => key)
  return { paths, sections }
}

test('仅 EMRT 3.0 可进入第 5 步，旧版本不新增字段或规则', () => {
  expect(getWorkflowPages(def).map(page => page.key)).toEqual([
    'declaration', 'smelter-list', 'mine-list', 'product-list', 'battery-list', 'checker',
  ])
  expect(getPageKeyForFieldPath('batteryList.2.facilityName')).toBe('battery-list')
  for (const template of getTemplateTypes()) {
    for (const version of getVersions(template)) {
      const current = getVersionDef(template, version)
      const route = resolveTemplateRoute({ template, version, page: 'battery-list' })
      if (template === 'emrt' && version === '3.0') {
        expect(route.kind).toBe('ok')
        continue
      }
      expect(route.kind).toBe('redirect')
      expect(getWorkflowPages(current).some(page => page.key === 'battery-list')).toBe(false)
      const data = createEmptyFormData(current)
      expect(data).not.toHaveProperty('batteryList')
      data.companyInfo.declarationScope = 'B'
      data.productList = [{ ...product, partName: '' }]
      expect(runChecker(current, buildRuleInput(data), data).some(error =>
        /battery|partName/i.test(error.fieldPath))).toBe(false)
    }
  }
})

test('第 1、4、5 步随范围和答案变化，按行计算完成度', () => {
  for (const scope of ['A', 'C']) {
    const { paths, sections } = check(scope, 'Yes', 'Yes', [incomplete], [])
    expect(paths).toEqual([])
    expect(sections.batteryList?.total).toBe(0)
    expect(sections.productList.total).toBe(0)
  }
  expect(check('B', '', '', [], []).paths.sort()).toEqual(['companyInfo.batteryAnswer', 'productList'])
  for (const answer of ['No', 'Unknown', 'Not declaring']) {
    const { paths, sections } = check('B', answer, 'Yes', [incomplete])
    expect(paths).toEqual([])
    expect(sections.batteryList?.total).toBe(0)
  }
  const pending = check('B', 'Yes', '', [])
  expect(pending.paths).toEqual(['batteryList.eb1'])
  expect(pending.sections.batteryList).toEqual({ completed: 0, total: 1 })
  for (const eb1 of ['No', 'Unknown']) {
    const result = check('B', 'Yes', eb1, [incomplete])
    expect(result.paths).toEqual([])
    expect(result.sections.batteryList).toEqual({ completed: 1, total: 1 })
  }
  for (const eb1 of ['Yes', 'Partially Yes']) {
    const empty = check('B', 'Yes', eb1, [])
    expect(empty.paths).toEqual(['batteryList'])
    expect(empty.sections.batteryList).toEqual({ completed: 1, total: 2 })
    const partial = check('B', 'Yes', eb1, [valid, incomplete], [
      product, { ...product, partName: ' ' }, { ...product, partNumber: '' },
    ])
    expect(partial.paths).toEqual(['productList.1.partName', 'productList.2.partNumber',
      'batteryList.1.stage', 'batteryList.1.facilityName'])
    expect(partial.sections.productList).toEqual({ completed: 1, total: 3 })
    expect(partial.sections.batteryList).toEqual({ completed: 2, total: 3 })
    expect(check('B', 'Yes', eb1, [valid, valid]).sections.batteryList).toEqual({ completed: 3, total: 3 })
  }
})

test('材质默认值、国家匹配及所有文本长度边界', () => {
  expect([...STAGE_MATERIALS.values()]).toEqual(['Co, Graphite, Li, Ni', 'Co, Li, Ni', 'Graphite, Li'])
  for (const [stage, materials] of STAGE_MATERIALS) {
    expect(createBatteryRow('id', { stage, materials: null }).materials).toBe(materials)
    expect(createBatteryRow('id', { stage, materials: '' }).materials).toBe('')
  }
  expect(createBatteryRow('id', { country: ' china ' }).country).toBe('CHINA')
  expect(invalidBatteryFields({ ...valid, country: 'USA' })).toEqual(['country'])
  for (const key of BATTERY_FIELDS) {
    if (key === 'stage' || key === 'country') continue
    const limit = ['comments', 'proposedNextSteps'].includes(key) ? 200 : 100
    expect(batteryTextLimit(key)).toBe(limit)
    expect(invalidBatteryFields({ ...valid, [key]: 'a'.repeat(limit) })).toEqual([])
    expect(invalidBatteryFields({ ...valid, [key]: 'a'.repeat(limit + 1) })).toEqual([key])
  }
})

test('GPM 14 列往返、手动清空和隐藏草稿保留，提交时清理不适用的数据', async () => {
  const row = { ...Object.fromEntries(BATTERY_FIELDS.map(key => [key, key])), stage,
    facilityIdentification: 'CID9', materials: 'custom', country: 'CHINA' }
  const input = {
    name: 'EMRT_3.0', type: 0, questionnaireType: 2,
    cmtCompany: { species: 'B', batteryAnswer: 'Yes', batteryEB1: 'Yes' },
    batteryList: [row, { stage, materials: '' }, { stage, materials: null }],
  }
  const { snapshot, ctx } = adapter.toInternal(input)
  const draft = parseSnapshot(JSON.parse(stringifySnapshot(snapshot)))
  expect(draft.data.batteryList?.map(item => item.materials)).toEqual(['custom', '', 'Co, Graphite, Li, Ni'])
  expect(adapter.toExternal(draft, ctx).batteryList).toEqual(input.batteryList)
  const changed = draft.data.batteryList?.[2]
  if (!changed) throw new Error('missing battery row')
  changed.materials = ''
  expect(adapter.toExternal(draft, ctx).batteryList?.[2].materials).toBe('')
  expect(adapter.toExternalLoose(draft).name).toBe('EMRT_3.0')
  for (const [scope, answer, eb1] of [['A', '', ''], ['C', '', ''], ['B', 'No', ''], ['B', 'Yes', 'No']]) {
    const info = draft.data.companyInfo
    Object.assign(info, { declarationScope: scope, batteryAnswer: answer || 'Yes', batteryEB1: eb1 || 'Yes' })
    const submitted = await submitReport({ ...draft, validate: async () => true, getSnapshot: () => draft })
    if (!submitted) throw new Error('submit failed')
    expect(submitted.data.companyInfo).toMatchObject({ batteryAnswer: answer, batteryEB1: eb1 })
    expect(adapter.toExternal(submitted, ctx).batteryList).toEqual([])
    expect(adapter.toExternal(draft, ctx).batteryList).toHaveLength(3)
  }
})

test('表单暂存、续填、提交校验、只读与重置', async () => {
  const options = { templateType: 'emrt', versionId: '3.0', readOnly: false } as const
  const store = createTemplateStore(options)
  const data = createEmptyFormData(def)
  for (const field of def.companyInfoFields) {
    if (!field.required) continue
    data.companyInfo[field.key] = field.type === 'email' ? 'info@example.com'
      : field.type === 'date' ? '2026-03-01' : 'ABC'
  }
  Object.assign(data.companyInfo, { declarationScope: 'B', batteryAnswer: 'Yes', batteryEB1: 'Yes' })
  data.questions.Q1 = Object.fromEntries(data.selectedMinerals.map(key => [key, 'No']))
  data.productList = [{ ...product, partName: '' }]
  const actions = store.getState()
  actions.setFormData(data)
  const snapshot = (): ReportSnapshotV1 => ({ ...options, schemaVersion: 1, data: getFormData(store.getState()) })
  const submit = () => submitReport({ ...options, getSnapshot: snapshot, validate: actions.validateForm })
  expect(await submit()).toBeNull()
  actions.setBatteryList([valid])
  expect(await actions.validateForm()).toBe(false)
  const draft = parseSnapshot(JSON.parse(stringifySnapshot(snapshot())))
  actions.resetForm()
  expect(store.getState().batteryList).toEqual([])
  actions.setFormData(draft.data)
  actions.setProductList([product])
  expect(await actions.validateForm()).toBe(true)
  const submitted = await submit()
  expect(submitted?.data.batteryList).toEqual([valid])
  const viewer = createTemplateStore({ ...options, readOnly: true })
  viewer.getState().setFormData(snapshot().data)
  viewer.getState().setBatteryList([])
  viewer.getState().setCompanyInfoField('batteryEB1', 'No')
  expect(viewer.getState().batteryList).toEqual([valid])
  expect(viewer.getState().companyInfo.batteryEB1).toBe('Yes')
  expect(viewer.getState().isDirty).toBe(false)
})

test('外部选择及快照回填只规范三处国家，未知值保留并提示，冶炼厂 O 列不变', () => {
  const store = createTemplateStore({ templateType: 'emrt', versionId: '3.0', readOnly: false })
  const smelter = {
    id: 'external', metal: 'nickel', smelterLookup: 'Smelter not listed',
    smelterName: 'Factory', smelterCountry: ' china ', mineCountry: 'scrap',
  }
  store.getState().setSmelterList([smelter])
  expect(store.getState().smelterList[0]).toMatchObject({ smelterCountry: 'CHINA', mineCountry: 'scrap' })
  const data = createEmptyFormData(def)
  data.smelterList = [{ ...smelter, smelterCountry: 'USA' }]
  data.mineList = [{ id: 'mine', metal: 'nickel', mineName: 'Test', smelterName: 'Factory',
    mineCountry: ' viet nam ', mineProvince: '', mineDistrict: '', comments: '' }]
  data.batteryList = [{ ...valid, country: ' united states of america ' }]
  store.getState().setFormData(data)
  const draft = getFormData(store.getState())
  expect(draft.smelterList[0].smelterCountry).toBe('USA')
  expect(draft.mineList[0].mineCountry).toBe(' viet nam ')
  expect(draft.batteryList?.[0].country).toBe(' united states of america ')
  const completed = applicableBatteryData({ ...draft,
    companyInfo: { declarationScope: 'B', batteryAnswer: 'Yes', batteryEB1: 'Yes' } })
  expect(completed.mineList[0].mineCountry).toBe('VIET NAM')
  expect(completed.batteryList?.[0].country).toBe('UNITED STATES OF AMERICA')
  expect(runChecker(def, buildRuleInput(draft), draft).map(error => error.fieldPath))
    .toContain('smelterList.0.smelterCountry')
})
