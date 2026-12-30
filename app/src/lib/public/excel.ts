/**
 * @file public/excel.ts
 * @description 对外稳定的 Excel 导出入口（基于模板赋值后导出）。
 *
 * 说明：严格 1:1 保留模板的 DV/格式/公式/隐藏 sheet 等，必须采用“基于原始模板最小 patch”的实现。
 */

import { getVersionDef } from '@core/registry'
import type { TemplateVersionDef } from '@core/registry/types'
import { applicableBatteryData, BATTERY_LIMIT, STAGE_MATERIALS } from '@core/rules/battery'
import { isSmelterNotIdentified, isSmelterNotListed, normalizeSmelterLookup, toDisplayDate } from '@core/transform'
import { BATTERY_FIELDS, type BatteryRow } from '@core/types/battery'

import {
  getSheetXml,
  loadXlsxContext,
  removeCalcChain,
  setFullCalcOnLoad,
  setSheetXml,
  isFormulaCell,
  writeCellInlineStr,
  writeCellInlineStrOverwriteFormula,
  zipXlsx,
  readCellText,
} from './_xlsx'
import { getExcelDeclarationAnchors } from './excelMapping'
import type { ReportSnapshotV1 } from './snapshot'

export interface ExportExcelInput {
  /** 原始 RMI 模板文件内容（.xlsx），推荐来自包内 templates 或宿主自有存储。 */
  templateXlsx: ArrayBuffer
  snapshot: ReportSnapshotV1
}

function cell(col: string, row: number): string {
  return `${col}${row}`
}

function normalizeToken(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

function humanizeMineralKey(key: string): string {
  // rough: rareEarthElements -> Rare Earth Elements
  const spaced = key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
  if (!spaced) return ''
  return spaced[0]!.toUpperCase() + spaced.slice(1)
}

function toExcelScopeValue(raw: string, options: string[]): string {
  // internal: 'A'|'B'|'C' ; excel: "A. Company ..." (来自模板 DV 列表)
  const prefix = raw?.trim()
  if (!prefix) return ''
  const hit = options.find((o) => o.trim().startsWith(`${prefix}.`))
  return hit ?? raw
}

function buildAmrtMineralOptionMap(
  declXml: string,
  sharedStrings: string[],
  versionDef: TemplateVersionDef
): Map<string, string> {
  // AMRT 下拉选项来源：Declaration!B68:B80（模板内定义），包含 "Other [specify below]" 等精确文案。
  const options: string[] = []
  for (let r = 68; r <= 90; r += 1) {
    const v = readCellText(declXml, cell('B', r), sharedStrings)
    if (v && v.trim()) options.push(v.trim())
  }

  const map = new Map<string, string>()
  const otherOpt = options.find((o) => o.toLowerCase().includes('other'))
  if (otherOpt) map.set('other', otherOpt)

  const aliasesByKey: Record<string, string[]> = {
    aluminum: ['Aluminum', 'Aluminium'],
    sodaAsh: ['Soda Ash'],
    rareEarthElements: ['Rare Earth Elements'],
  }

  for (const mineral of versionDef.mineralScope.minerals) {
    if (mineral.key === 'other') continue
    const aliases = aliasesByKey[mineral.key] ?? [humanizeMineralKey(mineral.key)]
    const norms = aliases.map(normalizeToken)
    const hit = options.find((opt) => norms.includes(normalizeToken(opt)))
    if (hit) {
      map.set(mineral.key, hit)
      continue
    }
    // fallback: keep readable value; DV 可能提示无效，但导出不崩溃
    map.set(mineral.key, aliases[0] ?? mineral.key)
  }

  return map
}

function writeCompanyInfo(declXml: string, versionDef: TemplateVersionDef, snapshot: ReportSnapshotV1, readDvOptions: (cellRef: string) => string[]): string {
  const info = snapshot.data.companyInfo ?? {}

  const templateType = versionDef.templateType
  const base: Record<string, string> = {
    companyName: 'D8',
    declarationScope: 'D9',
    scopeDescription: 'D10',
  }

  const afterScopeBaseRow =
    templateType === 'emrt' ? 16 :
    templateType === 'amrt' ? 17 :
    12 // cmrt/crt

  const restKeys = [
    'companyId',
    'companyAuthId',
    'address',
    'contactName',
    'contactEmail',
    'contactPhone',
    'authorizerName',
    'authorizerTitle',
    'authorizerEmail',
    'authorizerPhone',
    'authorizationDate',
  ]

  restKeys.forEach((k, idx) => {
    base[k] = cell('D', afterScopeBaseRow + idx)
  })

  let next = declXml
  for (const field of versionDef.companyInfoFields) {
    const key = field.key
    const target = base[key]
    if (!target) continue
    const raw = info[key] ?? ''
    if (!raw) continue

    if (key === 'authorizationDate') {
      next = writeCellInlineStr(next, target, toDisplayDate(raw))
      continue
    }
    if (key === 'declarationScope') {
      const options = readDvOptions(target)
      next = writeCellInlineStr(next, target, toExcelScopeValue(raw, options))
      continue
    }
    next = writeCellInlineStr(next, target, raw)
  }

  return next
}

/** 按行处理，避免对每个单元格反复扫描数 MB 的工作表。 */
function patchRows(xml: string, start: number, count: number, patch: (row: string, number: number) => string) {
  let written = 0
  const result = xml.replace(/<row\b[^>]*\br="(\d+)"[^>]*>[\s\S]*?<\/row>/g,
    (row, number) => {
      const r = Number(number)
      if (r >= start && r < start + count) written++
      return patch(row, r)
    })
  if (written !== count) throw new RangeError(`Missing template rows in range ${start}–${start + count - 1}`)
  return result
}

function writeBatteryListSheet(xml: string, rows: BatteryRow[]) {
  // 用户覆盖 B 列时，将该共享组展开为独立公式，避免删除组首后其余行失去公式。
  const manual = rows.map(row => row.materials !== (STAGE_MATERIALS.get(row.stage) ?? ''))
  const formulas = new Map<number, string>()
  for (const match of xml.matchAll(/<f t="shared" ref="B(\d+):B(\d+)"[^>]*>([^<]+)<\/f>/g)) {
    const first = Number(match[1])
    const last = Number(match[2])
    if (!manual.slice(first - 11, last - 10).some(Boolean)) continue
    for (let r = first; r <= last; r++) {
      formulas.set(r, match[3].replace(/\bA\d+\b/g, `A${r}`))
    }
  }

  return patchRows(xml, 11, rows.length, (rowXml, r) => {
    const formula = formulas.get(r)
    let next = formula
      ? rowXml.replace(/<f t="shared"[^>]*(?:\/>|>[^<]*<\/f>)/, () => `<f>${formula}</f>`)
      : rowXml
    const row = rows[r - 11]
    if (!row) return next
    BATTERY_FIELDS.forEach((key, index) => {
      const ref = cell(String.fromCharCode(65 + index), r)
      if (key === 'materials') {
        if (manual[r - 11]) next = writeCellInlineStrOverwriteFormula(next, ref, row.materials)
      } else if (row[key]) {
        next = writeCellInlineStr(next, ref, row[key])
      }
    })
    return next
  })
}

function writeListSheetRows(
  sheetXml: string,
  startRow: number,
  rows: Array<Record<string, string | undefined>>,
  colByKey: Record<string, string>,
  valueTransform?: (key: string, value: string) => string
): string {
  return patchRows(sheetXml, startRow, rows.length, (next, excelRow) => {
    const row = rows[excelRow - startRow]
    if (!row) return next
    for (const [key, col] of Object.entries(colByKey)) {
      const raw = row[key]
      if (!raw) continue
      const v = valueTransform ? valueTransform(key, raw) : raw
      next = writeCellInlineStr(next, cell(col, excelRow), v)
    }
    return next
  })
}

function writeEmrtMineralSelection(
  declXml: string,
  versionDef: TemplateVersionDef,
  snapshot: ReportSnapshotV1,
  sharedStrings: string[]
): string {
  if (versionDef.templateType !== 'emrt') return declXml
  if (versionDef.mineralScope.mode !== 'dynamic-dropdown') return declXml

  // EMRT 动态矿种模板：通过选择 "(Delete X)" 来移除矿种
  const slots = ['D12', 'E12', 'G12', 'D13', 'E13', 'G13']
  const selected = new Set(snapshot.data.selectedMinerals ?? [])

  let next = declXml
  versionDef.mineralScope.minerals.forEach((mineral, index) => {
    const slot = slots[index]
    if (!slot) return
    const keep = readCellText(declXml, slot, sharedStrings) ?? humanizeMineralKey(mineral.key)
    const deleteLabel =
      readCellText(declXml, cell('C', (versionDef.hasBatteryList ? 176 : 175) + index), sharedStrings) ??
      `(Delete ${keep})`
    next = writeCellInlineStr(next, slot, selected.has(mineral.key) ? keep : deleteLabel)
  })

  return next
}

function writeAmrtMineralSelection(
  declXml: string,
  versionDef: TemplateVersionDef,
  snapshot: ReportSnapshotV1,
  sharedStrings: string[]
): string {
  if (versionDef.templateType !== 'amrt') return declXml
  if (versionDef.mineralScope.mode !== 'dynamic-dropdown') return declXml

  const optionByKey = buildAmrtMineralOptionMap(declXml, sharedStrings, versionDef)

  // 选择区：D12:I13（12 个槽位，但业务约束 maxCount=10）
  const selectionSlots = [
    'D12', 'E12', 'F12', 'G12', 'H12', 'I12',
    'D13', 'E13', 'F13', 'G13', 'H13', 'I13',
  ]
  const selected = (snapshot.data.selectedMinerals ?? []).filter(Boolean)
  const maxCount = versionDef.mineralScope.maxCount ?? 10
  const baseSelected = selected.filter((k) => k !== 'other').slice(0, maxCount)
  const hasOtherSelected = selected.includes('other')
  const otherNamesByIndex = (snapshot.data.customMinerals ?? []).map((s) => s.trim())

  const slotCount = selectionSlots.length
  const selectionKeysBySlot = Array.from({ length: slotCount }, () => '')
  const otherNameBySlot = Array.from({ length: slotCount }, () => '')

  let filledCount = 0

  // Other slots: keep index semantics (customMinerals[i] -> slot i)
  if (hasOtherSelected) {
    for (let i = 0; i < slotCount && filledCount < maxCount; i += 1) {
      const label = otherNamesByIndex[i] ?? ''
      if (!label) continue
      selectionKeysBySlot[i] = 'other'
      otherNameBySlot[i] = label
      filledCount += 1
    }
    // If "other" is selected but user didn't provide any labels (invalid snapshot),
    // still mark one Other slot so template logic can react.
    if (filledCount === 0 && maxCount > 0) {
      selectionKeysBySlot[0] = 'other'
      filledCount = 1
    }
  }

  // Base minerals: fill the remaining empty selection slots in order
  for (const key of baseSelected) {
    if (filledCount >= maxCount) break
    const idx = selectionKeysBySlot.findIndex((v) => !v)
    if (idx < 0) break
    selectionKeysBySlot[idx] = key
    filledCount += 1
  }

  let next = declXml
  selectionSlots.forEach((slot, idx) => {
    const key = selectionKeysBySlot[idx] ?? ''
    const value = key ? (optionByKey.get(key) ?? humanizeMineralKey(key)) : ''
    next = writeCellInlineStr(next, slot, value)
  })

  // 其他矿种文本输入区：D15:I16（12 槽位）
  const otherSlots = [
    'D15', 'E15', 'F15', 'G15', 'H15', 'I15',
    'D16', 'E16', 'F16', 'G16', 'H16', 'I16',
  ]
  otherSlots.forEach((slot, idx) => {
    const label = selectionKeysBySlot[idx] === 'other' ? (otherNameBySlot[idx] ?? '') : ''
    next = writeCellInlineStr(next, slot, label)
  })

  return next
}

function writeDeclarationQuestionsAndCompany(
  declXml: string,
  versionDef: TemplateVersionDef,
  snapshot: ReportSnapshotV1,
  anchors: ReturnType<typeof getExcelDeclarationAnchors>
): string {
  // AMRT 的问题矩阵在 Excel 中依赖选择区动态生成（AA 列），布局与当前 UI 数据结构不一一对应；
  // 先避免错误写入导致覆盖/错位。AMRT 的问答导出后续单独实现。
  if (versionDef.templateType === 'amrt') return declXml

  // 坐标由离线脚本生成（scripts/generate-excel-mapping.js），运行时不再扫描模板内容。
  const answers = snapshot.data.questions ?? {}
  const comments = snapshot.data.questionComments ?? {}
  const companyAnswers = snapshot.data.companyQuestions ?? {}

  const answerCol = 'D'
  const commentCol = 'G'

  let next = declXml

  // 3.0 删除矿种后，模板会把剩余矿种按字母顺序上移，问答和公司题 C 必须同步。
  const minerals = versionDef.hasBatteryList
    ? versionDef.mineralScope.minerals.filter(item => snapshot.data.selectedMinerals.includes(item.key))
    : versionDef.mineralScope.minerals

  // Questions: by number -> versionDef.questions order
  for (let n = 1; n <= versionDef.questions.length; n += 1) {
    const def = versionDef.questions[n - 1]
    if (!def) continue
    const row = (anchors.questionHeaderRowByNumber as Record<string, number | undefined>)[String(n)]
    if (!row) continue
    if (def.perMineral) {
      const span = (anchors.questionSpanByNumber as Record<string, number | undefined>)[String(n)] ?? 0
      const maxRows = Math.max(0, span)
      minerals.slice(0, maxRows).forEach((mineral, idx) => {
        const rr = row + 1 + idx
        const qv = answers[def.key]
        const cv = comments[def.key]
        const value =
          qv && typeof qv === 'object' ? (qv as Record<string, string>)[mineral.key] ?? '' : ''
        const comment =
          cv && typeof cv === 'object' ? (cv as Record<string, string>)[mineral.key] ?? '' : ''
        if (value) next = writeCellInlineStr(next, cell(answerCol, rr), value)
        if (comment) next = writeCellInlineStr(next, cell(commentCol, rr), comment)
      })
    } else {
      const qv = answers[def.key]
      const cv = comments[def.key]
      const value = typeof qv === 'string' ? qv : ''
      const comment = typeof cv === 'string' ? cv : ''
      if (value) next = writeCellInlineStr(next, cell(answerCol, row + 1), value)
      if (comment) next = writeCellInlineStr(next, cell(commentCol, row + 1), comment)
    }
  }

  // Company questions: find row per letter, then maybe perMineral subrows
  const companyByKey = new Map(versionDef.companyQuestions.map((q) => [q.key, q]))
  for (const [key, row] of Object.entries(anchors.companyHeaderRowByKey as Record<string, number>)) {
    const def = companyByKey.get(key as string)
    if (!def) continue

    if (def.perMineral) {
      const span = (anchors.companySpanByKey as Record<string, number | undefined>)[key] ?? 0
      const maxRows = Math.max(0, span)
      const commentKey = `${key}_comment`
      minerals.slice(0, maxRows).forEach((mineral, idx) => {
        const rr = row + 1 + idx
        const v = companyAnswers[key]
        const value =
          v && typeof v === 'object' ? (v as Record<string, string>)[mineral.key] ?? '' : ''
        if (value) next = writeCellInlineStr(next, cell(answerCol, rr), value)

        if (!def.hasCommentField) return
        const c = companyAnswers[commentKey]
        const comment =
          c && typeof c === 'object' ? (c as Record<string, string>)[mineral.key] ?? '' : ''
        if (comment) next = writeCellInlineStr(next, cell(commentCol, rr), comment)
      })
      continue
    }

    const v = companyAnswers[key]
    const value = typeof v === 'string' ? v : ''
    if (value) next = writeCellInlineStr(next, cell(answerCol, row), value)

    const commentKey = `${key}_comment`
    const c = companyAnswers[commentKey]
    const comment = typeof c === 'string' ? c : ''
    if (comment) next = writeCellInlineStr(next, cell(commentCol, row), comment)
  }

  return next
}

function writeAmrtQuestions(
  declXml: string,
  versionDef: TemplateVersionDef,
  snapshot: ReportSnapshotV1,
  sharedStrings: string[],
  anchors: ReturnType<typeof getExcelDeclarationAnchors>
): string {
  if (versionDef.templateType !== 'amrt') return declXml

  const questions = snapshot.data.questions ?? {}
  const questionComments = snapshot.data.questionComments ?? {}

  const q1Row = anchors.amrtQ1Row as number | null
  const q2Row = anchors.amrtQ2Row as number | null
  if (!q1Row || !q2Row) return declXml

  const optionByKey = buildAmrtMineralOptionMap(declXml, sharedStrings, versionDef)
  const selected = (snapshot.data.selectedMinerals ?? []).filter(Boolean)
  const hasOther = selected.includes('other')
  const custom = hasOther
    ? (snapshot.data.customMinerals ?? []).map((s) => s.trim()).filter(Boolean)
    : []

  const minerals = selected
    .filter((k) => k !== 'other')
    .map((k) => ({
      key: k,
      label: optionByKey.get(k) ?? humanizeMineralKey(k) ?? k,
    }))

  const rows = [
    ...minerals,
    ...custom.map((label, index) => ({ key: `custom-${index}`, label })),
  ]
    .filter((x) => x.label.trim())
    .sort((a, b) => {
      const left = a.label.trim()
      const right = b.label.trim()
      const res = left.localeCompare(right)
      return res !== 0 ? res : a.key.localeCompare(b.key)
    })
    .slice(0, 10)

  const writeBlock = (
    baseXml: string,
    questionKey: string,
    startRow: number,
    endRow: number,
    answerCol: string,
    commentCol: string
  ) => {
    let next = baseXml
    const max = Math.min(rows.length, Math.max(0, endRow - startRow + 1))
    for (let i = 0; i < max; i += 1) {
      const rr = startRow + i
      const mineralKey = rows[i]!.key
      if (!mineralKey.startsWith('custom-')) {
        const qv = questions[questionKey]
        const cv = questionComments[questionKey]
        const value =
          qv && typeof qv === 'object' ? (qv as Record<string, string>)[mineralKey] ?? '' : ''
        const comment =
          cv && typeof cv === 'object' ? (cv as Record<string, string>)[mineralKey] ?? '' : ''
        if (value) next = writeCellInlineStr(next, cell(answerCol, rr), value)
        if (comment) next = writeCellInlineStr(next, cell(commentCol, rr), comment)
      }
    }
    return next
  }

  // Q1 mineral rows: q1Row+1 ... q2Row-1
  let next = declXml
  next = writeBlock(next, 'Q1', q1Row + 1, q2Row - 1, 'D', 'G')

  // Q2 mineral rows: q2Row+1 ... next header - 1 (or cap 10 rows)
  const q3Row = anchors.amrtQ3Row as number | null
  const end2 = q3Row ? q3Row - 1 : q2Row + 10
  next = writeBlock(next, 'Q2', q2Row + 1, end2, 'D', 'G')
  return next
}

// ---------------------------------------------------------------------------
// 单元格写入辅助：根据是否为公式单元格选择覆盖策略
// ---------------------------------------------------------------------------

/** 智能写入：有公式时根据 allowOverwrite 决定是否覆盖，否则直接写入。 */
function writeSmart(
  baseXml: string,
  cellRef: string,
  value: string,
  allowOverwriteFormula: boolean
): string {
  if (!value) return baseXml
  if (isFormulaCell(baseXml, cellRef)) {
    return allowOverwriteFormula
      ? writeCellInlineStrOverwriteFormula(baseXml, cellRef, value)
      : baseXml
  }
  return writeCellInlineStr(baseXml, cellRef, value)
}

// ---------------------------------------------------------------------------
// 各 sheet 写入函数
// ---------------------------------------------------------------------------

/** 写入 Smelter List sheet（每行根据是否有稳定 row.id 决定覆盖策略）。 */
function writeSmelterListSheet(
  sheetXml: string,
  versionDef: TemplateVersionDef,
  rows: Array<Record<string, string | undefined>>,
  toMineralLabel: (key: string) => string
): string {
  return patchRows(sheetXml, 5, rows.length, (next, r) => {
    const row = rows[r - 5]
    if (!row) return next
    const rowId = (row.id ?? '').trim()
    const hasStableRowId = Boolean(rowId && !rowId.startsWith('smelter-new-'))

    const smelterNumber = (row.smelterNumber ?? '').trim()

    const lookup = row.smelterLookup?.trim() ?? ''
    const manual = versionDef.hasBatteryList &&
      (!smelterNumber || isSmelterNotListed(lookup) || isSmelterNotIdentified(lookup))
    const allowOverwriteFormula = !hasStableRowId || !!manual

    // 手填或未列出的厂即使有 GPM 主键，也不依赖 Excel 的 CID 查找公式。
    if (versionDef.smelterList.hasIdColumn && !allowOverwriteFormula && smelterNumber) {
      next = writeCellInlineStr(next, cell('A', r), smelterNumber)
    }

    // 无稳定主键时模拟用户输入：覆盖公式单元格
    const metal = row.metal?.trim()
    if (metal) next = writeSmart(next, cell('B', r), toMineralLabel(metal), allowOverwriteFormula)

    if (versionDef.smelterList.hasLookup && lookup) {
      next = writeSmart(next, cell('C', r), normalizeSmelterLookup(lookup), allowOverwriteFormula)
    }

    // 逐列写入（公式/输入共存列）
    const fieldColMap: Array<[string, string]> = [
      ['smelterName', 'D'], ['smelterCountry', 'E'], ['smelterIdentification', 'F'],
      ['sourceId', 'G'], ['smelterStreet', 'H'], ['smelterCity', 'I'],
      ['smelterState', 'J'], ['smelterContactName', 'K'], ['smelterContactEmail', 'L'],
      ['proposedNextSteps', 'M'], ['mineName', 'N'], ['mineCountry', 'O'],
      ['recycledScrap', 'P'], ['comments', 'Q'],
    ]
    for (const [key, col] of fieldColMap) {
      const v = row[key]?.trim()
      if (v) next = writeSmart(next, cell(col, r), v, allowOverwriteFormula)
    }

    // Combined 列（仅部分模板版本有）
    // EMRT 3.0 的 AC、AD 列由模板从 B、C、D 计算，R、S 是辅助公式。
    if (versionDef.smelterList.hasCombinedColumn && !versionDef.hasBatteryList) {
      const combinedMetal = row.combinedMetal?.trim()
      if (combinedMetal) {
        next = writeSmart(next, cell('R', r), toMineralLabel(combinedMetal), allowOverwriteFormula)
      }
      const combinedSmelter = row.combinedSmelter?.trim()
      if (combinedSmelter) next = writeSmart(next, cell('S', r), combinedSmelter, allowOverwriteFormula)
    }
    return next
  })
}

/** 写入 Mine List sheet。 */
function writeMineListSheet(
  sheetXml: string,
  rows: Array<Record<string, string | undefined>>,
  toMineralLabel: (key: string) => string
): string {
  const colByKey: Record<string, string> = {
    metal: 'A', smelterName: 'B', mineName: 'C', mineId: 'D',
    mineIdSource: 'E', mineCountry: 'F', mineStreet: 'G', mineCity: 'H',
    mineProvince: 'I', mineContactName: 'J', mineContactEmail: 'K',
    proposedNextSteps: 'L', comments: 'M',
  }
  return writeListSheetRows(sheetXml, 5, rows, colByKey, (k, v) => k === 'metal' ? toMineralLabel(v) : v)
}

/** 写入 Product List sheet。 */
function writeProductListSheet(
  sheetXml: string,
  rows: Array<Record<string, string | undefined>>,
  hasRequesterColumns: boolean
): string {
  const colByKey: Record<string, string> = hasRequesterColumns
    ? { partNumber: 'B', partName: 'C', requestPartNumber: 'D', requestPartName: 'E', remark: 'F' }
    : { partNumber: 'B', partName: 'C', remark: 'D' }
  return writeListSheetRows(sheetXml, 6, rows, colByKey)
}

/** 写入 Minerals Scope sheet（AMRT 专用）。 */
function writeMineralsScopeSheet(
  sheetXml: string,
  snapshot: ReportSnapshotV1,
  toMineralLabel: (key: string) => string
): string {
  const resolveMineral = (key: string) => {
    if (key.startsWith('other-')) {
      const index = Number(key.slice('other-'.length))
      return snapshot.data.customMinerals?.[index]?.trim() ?? ''
    }
    return toMineralLabel(key)
  }
  const rows = (snapshot.data.mineralsScope ?? []).map((r) => ({
    mineral: resolveMineral(r.mineral),
    reason: r.reason,
  }))
  return writeListSheetRows(sheetXml, 8, rows, { mineral: 'B', reason: 'C' })
}

// ---------------------------------------------------------------------------
// 导出主入口
// ---------------------------------------------------------------------------

/** 将 snapshot 写入模板并导出 .xlsx（严格保留模板行为）。 */
export async function exportToExcel({ templateXlsx, snapshot: source }: ExportExcelInput): Promise<Blob> {
  const versionDef = getVersionDef(source.templateType, source.versionId)
  const snapshot = versionDef.hasBatteryList ? { ...source, data: applicableBatteryData(source.data) } : source
  if (versionDef.hasBatteryList) {
    const { smelterList, mineList, productList, batteryList } = snapshot.data
    for (const [sheet, rows, limit] of [
      ['Smelter List', smelterList, 2500], ['Mine List', mineList, 2500],
      ['Product List', productList, 995], ['Battery SC List', batteryList, BATTERY_LIMIT],
    ] as const) {
      if (rows && rows.length > limit) throw new RangeError(`${sheet}: ${rows.length} rows exceed limit ${limit}`)
    }
  }
  const anchors = getExcelDeclarationAnchors(snapshot.templateType, snapshot.versionId)
  const ctx = await loadXlsxContext(templateXlsx)

  const readDeclCell = (cellRef: string) =>
    readCellText(getSheetXml(ctx, 'Declaration'), cellRef, ctx.sharedStrings)

  const readDvOptions = (cellRef: string): string[] => {
    // 仅用于少数“内部值与模板 DV 文本不一致”的字段（当前：declarationScope）。
    // 从模板里读取该 cell 对应的 DV formula1 并解析 options。
    // 这里走最小实现：已知 CMRT/CRT/EMRT/AMRT 的 declarationScope 都使用 P/Q/R 同行。
    if (cellRef === 'D9') {
      const opts = [readDeclCell('P9'), readDeclCell('Q9'), readDeclCell('R9')].filter(
        (v): v is string => Boolean(v && v.trim())
      )
      return opts
    }
    return []
  }

  // Declaration
  let declXml = getSheetXml(ctx, 'Declaration')
  declXml = writeEmrtMineralSelection(declXml, versionDef, snapshot, ctx.sharedStrings)
  declXml = writeAmrtMineralSelection(declXml, versionDef, snapshot, ctx.sharedStrings)
  declXml = writeCompanyInfo(declXml, versionDef, snapshot, readDvOptions)
  declXml = writeDeclarationQuestionsAndCompany(
    declXml,
    versionDef,
    snapshot,
    anchors
  )
  declXml = writeAmrtQuestions(declXml, versionDef, snapshot, ctx.sharedStrings, anchors)
  if (versionDef.hasBatteryList) {
    const { companyInfo, batteryList } = snapshot.data
    declXml = writeCellInlineStr(declXml, 'J10', companyInfo.batteryAnswer)
    const xml = writeCellInlineStr(getSheetXml(ctx, 'Battery SC List'), 'E4', companyInfo.batteryEB1)
    setSheetXml(ctx, 'Battery SC List', batteryList?.length ? writeBatteryListSheet(xml, batteryList) : xml)
  }
  setSheetXml(ctx, 'Declaration', declXml)

  const amrtOptionMap =
    versionDef.templateType === 'amrt'
      ? buildAmrtMineralOptionMap(declXml, ctx.sharedStrings, versionDef)
      : null
  const toMineralLabel = (key: string) =>
    amrtOptionMap?.get(key) ?? humanizeMineralKey(key) ?? key

  // ── Smelter List sheet ──
  if (snapshot.data.smelterList?.length) {
    const xml = getSheetXml(ctx, 'Smelter List')
    const patched = writeSmelterListSheet(xml, versionDef, snapshot.data.smelterList as Array<Record<string, string | undefined>>, toMineralLabel)
    setSheetXml(ctx, 'Smelter List', patched)
  }

  // ── Mine List sheet ──
  if (snapshot.data.mineList?.length && ctx.sheetPathByName.has('Mine List')) {
    const xml = getSheetXml(ctx, 'Mine List')
    const patched = writeMineListSheet(xml, snapshot.data.mineList as Array<Record<string, string | undefined>>, toMineralLabel)
    setSheetXml(ctx, 'Mine List', patched)
  }

  // ── Product List sheet ──
  if (snapshot.data.productList?.length) {
    const xml = getSheetXml(ctx, 'Product List')
    const patched = writeProductListSheet(xml, snapshot.data.productList as Array<Record<string, string | undefined>>, versionDef.productList.hasRequesterColumns)
    setSheetXml(ctx, 'Product List', patched)
  }

  // ── Minerals Scope sheet（AMRT）──
  if (snapshot.templateType === 'amrt' && snapshot.data.mineralsScope?.length && ctx.sheetPathByName.has('Minerals Scope')) {
    const xml = getSheetXml(ctx, 'Minerals Scope')
    const patched = writeMineralsScopeSheet(xml, snapshot, toMineralLabel)
    setSheetXml(ctx, 'Minerals Scope', patched)
  }

  setFullCalcOnLoad(ctx.files)
  removeCalcChain(ctx.files)

  const out = await zipXlsx(ctx.files)
  const outBuf = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer
  return new Blob([outBuf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}
