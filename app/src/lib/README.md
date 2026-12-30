# CMReporting Lib — 对外接入文档

## 目录

- [概览](#概览)
- [快速开始](#快速开始)
- [公开 API 参考](#公开-api-参考)
  - [CMReporting（推荐入口）](#cmreporting推荐入口)
  - [CMReportingApp（底层组件）](#cmreportingapp底层组件)
  - [useCMReporting Hook](#usecmreporting-hook)
- [TypeScript 类型导入](#typescript-类型导入)
- [Snapshot 导入/导出（JSON）](#snapshot-导入导出json)
- [Excel 导出](#excel-导出)
- [Integrations（外部选择/回写）](#integrations外部选择回写)
  - [ProductList 外部选择](#productlist-外部选择)
  - [SmelterList 外部选择](#smelterlist-外部选择)
  - [数据回传原理](#数据回传原理)
- [Legacy Adapter（cirs-gpm JSON 互转）](#legacy-adaptercirs-gpm-json-互转)
- [Examples 场景索引](#examples-场景索引)

---

## 概览

`CMReporting` 是一套基于 React 的合规矿产报告 UI 库，支持 CMRT / EMRT / CRT / AMRT 多模板、多版本、多语言。

宿主只需引入一个组件，即可获得：
- 完整的报告填报 UI（声明页、冶炼厂列表、产品列表、矿山列表、检查器等）
- JSON Snapshot 导入/导出
- Excel 导出（基于 RMI 原始模板最小 patch）
- 外部选择/回写扩展点（integrations）
- 旧版 cirs-gpm JSON 互转（legacy adapter）

---

## 快速开始

```tsx
import { useRef } from 'react'
import { CMReporting } from '@lib/index'
import type { CMReportingRef } from '@lib/index'

function App() {
  const ref = useRef<CMReportingRef>(null)

  return (
    <CMReporting
      ref={ref}
      templateType="cmrt"
      versionId="6.6.2"
      locale="zh-CN"
    />
  )
}
```

宿主项目推荐导入 `cm-reporting/styles.scoped.css`。`CMReporting` 会在内部创建 `cm-reporting-scope` 容器，并把 Ant Design 弹层挂回该容器内，这样库里的只读态样式和 Ant Design 覆盖只会影响组件内部。`cm-reporting/styles.scoped.css` 与旧入口 `cm-reporting/styles.css` 都不包含 Tailwind preflight/reset；旧入口仍保留兼容，但它仍是全局选择器入口，仅适合已确认可接受全局样式影响的旧项目。

`CMReporting` 默认继承宿主外层 Ant Design `ConfigProvider` 的主题，不会自动套用库内 `defaultAntdTheme`。如果宿主希望强制使用库自带主题，可显式传入 `theme={defaultAntdTheme}`，或通过 `mergeThemeConfig(...)` 基于库主题扩展。

通过 `ref` 可在宿主侧获取快照、回填、导出 JSON/Excel 等操作：

```tsx
// 获取当前快照
const snapshot = ref.current?.getSnapshot()

// 导出为 JSON 字符串
const json = ref.current?.exportJson()

// 回填快照
ref.current?.setSnapshot(snapshot)

// 导出 Excel
const blob = await ref.current?.exportExcel({ templateXlsx })

// 触发全量校验
const isValid = await ref.current?.validate()

// 保存草稿（不校验）
const draft = ref.current?.saveDraft()

// 提交（内部全量校验：zod + checker，失败返回 null 并跳转 checker）
const submitted = await ref.current?.submit()
```

---

## 公开 API 参考

### CMReporting（推荐入口）

**开箱即用的门面组件**，内置 UI + i18n + 主题 + 全量 Snapshot 管理。

```tsx
import { CMReporting } from '@lib/index'
import type { CMReportingRef, CMReportingProps } from '@lib/index'
```

**Props：**

| Prop | 类型 | 必须 | 说明 |
|------|------|:----:|------|
| `templateType` | `TemplateType` | ✅ | 模板类型：`'cmrt' \| 'emrt' \| 'crt' \| 'amrt'` |
| `versionId` | `string` | ✅ | 模板版本号，如 `'6.6.2'`、`'3.0'` |
| `locale` | `Locale` | - | 语言：`'en-US' \| 'zh-CN'`，默认 `'en-US'` |
| `onLocaleChange` | `(locale: Locale) => void` | - | 语言变化回调 |
| `theme` | `object` | - | Ant Design 主题 token 覆盖；不传时继承宿主 `ConfigProvider` |
| `cssVariables` | `object` | - | CSS 变量覆盖 |
| `readOnly` | `boolean` | - | 全局只读模式（默认 `false`）。启用后进入“仅浏览”态：禁用输入并拦截用户编辑相关 store action；空值控件不展示 placeholder，同时隐藏 checker 页、必填横幅、上下页操作与新增删除等编辑入口；顶部步骤条按已完成任务展示，隐藏 `12/12` 这类校验计数，并把所有可见步骤显示为已完成。 |
| `showPageActions` | `boolean` | - | 是否显示底部翻页操作（默认 `true`）。默认仅包含上一页/下一页，不包含内置提交按钮。 |
| `maxContentWidth` | `number` | - | 内容区最大宽度（不设则撑满父容器） |
| `integrations` | `CMReportingIntegrations` | - | 外部选择/回写扩展点 |
| `initialSnapshot` | `ReportSnapshotV1` | - | 初始快照（用于"编辑旧报告"） |
| `onSnapshotChange` | `(snapshot: ReportSnapshotV1) => void` | - | 任意字段变化时回调全量快照（建议宿主自行节流） |
| `fallback` | `ReactNode` | - | 加载态内容（Suspense fallback） |

**工作流布局说明：**

- 顶部步骤条（如“申报 / 冶炼厂 / 矿场列表 / 产品列表 / 电池供应商信息（仅 EMRT 3.0） / 校验”）默认使用吸顶布局，长内容滚动时会固定在组件顶部。
- 页面主体内容区单独滚动，不会把步骤条一起卷走；宿主若自行包裹容器，需要给外层提供可计算高度，避免整个页面跟着外层一起滚。
- 编辑态下，只有进度已真实完成的步骤显示勾；未校验通过或无需校验的步骤显示步骤数字。只读态下，步骤条按已完成任务展示，隐藏进度计数，并默认高亮第一个可浏览步骤。

**Ref API (`CMReportingRef`)：**

| 方法 | 返回值 | 说明 |
|------|--------|------|
| `getSnapshot()` | `ReportSnapshotV1` | 获取当前全量快照 |
| `setSnapshot(snapshot)` | `void` | 回填快照（templateType/versionId 必须匹配） |
| `saveDraft()` | `ReportSnapshotV1` | 保存草稿（不校验必填），返回当前快照。 |
| `submit()` | `Promise<ReportSnapshotV1 | null>` | 执行内部全量校验（`zod + checker`）；失败返回 `null` 并自动跳转 checker，成功返回快照。 |
| `exportJson()` | `string` | 导出快照 JSON 字符串 |
| `exportExcel(input)` | `Promise<Blob>` | 导出 Excel（需传入模板 xlsx ArrayBuffer） |
| `validate()` | `Promise<boolean>` | 触发全量校验（`zod + checker`） |

**提交/校验一致性说明：**

- `submit()` 与 `validate()` 使用同一套全量校验门控（`zod + checker`）。
- 申报页联系人和授权人邮箱在所有版本中均为必填。表单、应用 Checker、`validate()` 和 `submit()` 使用同一规则。每栏可填一个无空白的邮箱地址，格式为 `用户名@域名`，域名须含点号且各段格式正确。
- 无邮箱时可填 `not available`、`n/a`、`无`、`不适用` 或 `不可用`。匹配占位词时忽略英文大小写和两端空白。导出使用官方 Excel 的原有 Checker 公式，该公式只检查邮箱是否包含 `@`。
- 当 checker 仍有“必填未完成”项时，`submit()` 一定返回 `null`，不会出现“checker 提示未完成但仍提交成功”的状态分叉。
- `CMRT / EMRT / AMRT` 的企业地址均为选填；`AMRT` 全部已支持版本的地址留空不触发必填错误，表单不显示必填标记。

**Checker 一致性说明（Smelter List）：**

- `Smelter List` 相关的 checker 校验与进度统计共用同一门控：仅当矿种处于“需要填写冶炼厂”状态时生效。
- 当用户后续将 `Q1/Q2` 改为否定或其它不满足当前模板门控的选项，导致某金属不再要求冶炼厂时，该金属在 `smelterList` 中的行会自动删除。
- AMRT 全版本的冶炼厂与矿场金属下拉仅包含 Declaration 已申报且 `Q1=Yes` 的矿种；`Q2` 调查比例不限制这些金属选项。
- 该规则用于确保 checker 错误数与完成度一致，避免“错误为 0 但完成度下降”的状态偏差。
- 对所有带 `smelterLookup` 下拉的模板版本，只要某一行已经选择 `metal`，该行的 `smelterLookup` 就属于 checker 必填；未选择时会直接判定为未完成。
- 导入或 `setFormData()` 写入的 `Smelter List` 数据也会检查重复冶炼厂；判重口径与行内外部选择一致：同一个 `metal` 下按行 `id` 判重，`smelter-new-*` 临时 ID 不参与判重。

**EMRT 申报范围默认值说明：**

- EMRT 在初始化空表单时默认选中当前版本全部矿种（含 `dynamic-dropdown` 版本）。
- 在非只读模式（`readOnly=false`）下，用户可在 Declaration 页继续调整矿种选择。
- 在只读模式（`readOnly=true`）下，矿种范围仅展示当前值，不提供编辑交互。
- 在只读模式下，输入框、下拉框、日期选择等控件仍保留 `disabled` 表单语义；已有内容正常显示，空值控件不展示 placeholder，背景统一为 `#eeeeee`，边框透明，内容文字与 label 使用同一文本色。
- 在 `dynamic-dropdown` 模式（EMRT 2.x 和 3.0 / AMRT 1.3+）下，取消某矿种会自动清空该矿种在按矿种题目与备注中的值，并删除该矿种在 `Smelter List` / `Mine List` 的历史行，避免残留不可见脏数据。
- 当 `other` 保持勾选但某个自定义矿种槽位被清空时，会同步清理对应 `other-*` 的题目/备注与 `Smelter List` / `Mine List` 行数据。

**AMRT 矿产申报范围联动：**

- `AMRT 1.1 / 1.2 / 1.3 / 1.31 / 1.31.1 / 1.32.1` 的 `Minerals Scope` 金属下拉均来自 Declaration 当前已申报矿种，包含有名称的 Other 和 1.1/1.2 手填矿种，不按 `Q1` 答案过滤。
- 取消申报金属、撤选 Other、清空某个 Other 名称或清空 1.1/1.2 手填矿种后，删除该矿种对应的 `Minerals Scope` 整行（含纳入原因），并清理该矿种的问题答案、备注及 `Smelter List` / `Mine List` 整行。

---

### CMReportingApp（底层组件）

底层组件，适合需要**自行管理页面导航**或**不使用 CMReporting 门面**的高级场景。

```tsx
import { CMReportingApp } from '@lib/CMReportingApp'
```

**Props：**

| Prop | 类型 | 必须 | 说明 |
|------|------|:----:|------|
| `templateType` | `TemplateType` | ✅ | 模板类型 |
| `versionId` | `string` | ✅ | 模板版本号 |
| `pageKey` | `PageKey` | - | 当前页面（受控模式） |
| `onNavigatePage` | `(pageKey: PageKey) => void` | - | 页面导航回调（受控模式） |
| `showPageActions` | `boolean` | - | 是否显示底部翻页操作（默认 `true`）。传 `false` 可由宿主完全接管保存/提交流程。 |
| `maxContentWidth` | `number` | - | 内容区最大宽度 |
| `readOnly` | `boolean` | - | 全局只读模式（默认 `false`）。只读下会自动隐藏 checker 页并回退到可浏览页；若在受控 `pageKey` 模式下发生回退，会通过 `onNavigatePage` 同步父级状态；顶部步骤条按已完成任务展示，不再显示校验进度计数。 |
| `integrations` | `CMReportingIntegrations` | - | 外部选择/回写扩展点 |
| `children` | `ReactNode` | - | 内部插入点（用于 snapshot 绑定等） |

**工作流布局说明：**

- `CMReportingApp` 内置的工作流步骤条默认固定在组件顶部，适合长表单连续填写时始终看见当前步骤。
- 编辑态下未完成或无需校验的步骤显示数字；只读态下所有可见步骤显示完成勾，且隐藏 `completed/total` 计数。
- 中间内容区独立滚动；如果宿主把组件放进弹窗、抽屉或自定义容器，记得让该容器本身有明确高度。

> **注意**：使用 `CMReportingApp` 时需自行包裹 `CMReportingProvider`（提供 i18n 与弹层容器）。`CMReportingProvider` 不传 `theme` 时会继承宿主 Ant Design 主题；需要库自带主题时请显式传 `defaultAntdTheme`。

---

### useCMReporting Hook

在 `CMReportingProvider` / `CMReportingApp` 内部使用的 hook，用于编程式获取/回填快照。

```tsx
import { useCMReporting } from '@lib/index'
import type { CMReportingApi } from '@lib/index'
```

**返回值 (`CMReportingApi`)：**

| 属性/方法 | 类型 | 说明 |
|-----------|------|------|
| `snapshot` | `ReportSnapshotV1` | 当前快照（响应式，随表单变化自动更新） |
| `getSnapshot()` | `ReportSnapshotV1` | 获取当前快照 |
| `setSnapshot(snapshot)` | `void` | 回填快照 |
| `saveDraft()` | `ReportSnapshotV1` | 保存草稿（不校验必填），返回当前快照。 |
| `submit()` | `Promise<ReportSnapshotV1 | null>` | 执行内部全量校验（`zod + checker`）；失败返回 `null` 并自动跳转 checker，成功返回快照。 |
| `exportJson()` | `string` | 导出 JSON 字符串 |
| `exportExcel(input)` | `Promise<Blob>` | 导出 Excel |
| `validate()` | `Promise<boolean>` | 触发全量校验（`zod + checker`） |

---

## TypeScript 类型导入

所有公开类型均从 `@lib/index` 统一导入：

```tsx
// ─── 核心类型 ───
import type { Locale, TemplateType } from '@lib/index'

// ─── 表格行类型 ───
import type { SmelterRow, ProductRow, MineRow, MineralsScopeRow, BatteryRow } from '@lib/index'

// ─── Snapshot ───
import type { ReportSnapshotV1 } from '@lib/index'

// ─── Ref & Props ───
import type { CMReportingRef, CMReportingProps } from '@lib/index'
import type { CMReportingApi } from '@lib/index'

// ─── Integrations ───
import type {
  CMReportingIntegrations,
  ProductListIntegration,
  ProductPickContext,
  SmelterListIntegration,
  SmelterNumberLookupPickContext,
  SmelterRowPickContext,
  ExternalPickResult,
  ExternalAddMode,
  SmelterLookupMode,
} from '@lib/index'

// ─── Excel ───
import type { ExportExcelInput } from '@lib/index'

// ─── Legacy Adapter ───
import type {
  CirsGpmLegacyReport,
  CirsGpmLegacyRoundtripContext,
  ParsedCirsGpmLegacyReport,
} from '@lib/index'
```

### 矿场行关联字段（`MineRow`）

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | `string` | 矿场行独立主键；每行不同，不能使用 `smelterId` 代替 |
| `smelterName` | `string` | 从该矿场采购的冶炼厂名称 |
| `smelterId` | `string \| undefined` | 所选 `SmelterRow.id`；外部选择时是宿主后台主键，不能使用 CID 或 `smelterNumber` 替代 |

`MineRow.smelterId` 是矿场到冶炼厂的关联字段，与 `SmelterRow.smelterId` 的内部兼容字段不同。历史快照可以不包含该字段；库不会只凭名称推测或补写关联主键。宿主直接修改 `MineRow` 时，需要同步维护 `smelterName` 和 `smelterId`；仅手工输入名称时应清除旧关联主键。

同一种金属、同一个冶炼厂可以对应多条矿场行：这些行的 `smelterId` 可以相同，但 `id` 必须各自不同。表格编辑、删除和 Legacy 回写均按矿场行 `id` 定位，不按 `smelterId` 去重。

`AMRT` 全版本与 `EMRT` 2.x 和 3.0 共用以下交互清理规则：

- 用户修改答案，使某金属不再满足本版本冶炼厂门控时，清空对应矿场行的 `metal`、`smelterName` 和 `smelterId`，保留行 `id`、矿场名称、所在地等详情。EMRT 由 `Q1/Q2` 共同控制；AMRT 由 `Q1` 控制，`Q2` 调查比例本身不关闭冶炼厂门控。
- 用户删除或替换冶炼厂、清空其有效名称或修改其金属后，若原 `SmelterRow.id` 在同一金属下已无有效名称，仅清空关联矿场行的 `smelterName` 和 `smelterId`，保留 `metal` 和矿场详情。按 ID 精确关联，同名不同 ID 不会误清；同一 ID 改名时同步关联矿场的显示名称。
- 使用冶炼厂名称下拉的版本中，没有关联 ID 的旧选择只在该名称原为本次编辑前同金属的有效候选、且编辑后同名候选全部消失时清空；同名其他厂仍在时保留，不按名称补猜关联 ID。允许手填名称的版本保留没有关联 ID 的自由输入。
- 清空 `smelterLookup` 时，同步清空该行自动回填的名称、识别号码、地址等基础数据，避免旧厂名继续作为矿场候选。
- `AMRT 1.1 / 1.2` 从旧版数据导入的冶炼厂可能保留隐藏 `smelterLookup`；用户清空可见 `smelterName` 时会同步清空该隐藏值，保留其他手填详情，避免旧厂名继续作为候选。
- 上述冶炼厂编辑只清理受本次变更影响的矿场关联，不清洗无关的历史导入数据。
- 恢复答案或重新添加冶炼厂，不会自动恢复已清空的值。取消申报矿种仍按范围规则删除对应列表整行；`setFormData()` 和快照载入本身保留原始矿场数据，不触发上述交互清理。

---

## Snapshot 导入/导出（JSON）

### Snapshot 结构

```ts
interface ReportSnapshotV1 {
  schemaVersion: 1
  templateType: TemplateType
  versionId: string
  locale?: Locale
  data: {
    companyInfo: Record<string, string>
    selectedMinerals: string[]
    customMinerals: string[]
    questions: Record<string, Record<string, string> | string>
    questionComments: Record<string, Record<string, string> | string>
    companyQuestions: Record<string, Record<string, string> | string>
    mineralsScope: MineralsScopeRow[]
    smelterList: SmelterRow[]
    mineList: MineRow[]
    productList: ProductRow[]
    batteryList?: BatteryRow[]
  }
}
```

> `companyInfo.authorizationDate` 的内部标准格式为 `YYYY-MM-DD`。  
> 运行时导入（如 `parseSnapshot` / `setSnapshot` 回填）额外兼容时间戳输入（秒级或毫秒级，number/数字字符串），并会按北京时间日历日自动归一化为 `YYYY-MM-DD`；例如 `1749657600000` 会得到 `2025-06-12`。

`data.mineList[*].smelterId` 会随 `getSnapshot()`、`saveDraft()`、`submit()`、`exportJson()` / `stringifySnapshot()` 一起输出，`parseSnapshot()` / `setSnapshot()` 回填时保留。该可选字段仍使用 `schemaVersion: 1`，不改变模板版本覆盖。

### EMRT 3.0

使用 `templateType="emrt"`、`versionId="3.0"`。工作簿内部标注 3.0.1，包内路径为 `cm-reporting/templates/EMRT/EMRT_3.0.xlsx`。受控导航增加 `battery-list`，位于产品列表与校验之间。旧版本请求此页时回到申报页。只读模式隐藏校验和行操作，可翻页查看。浏览器中切换语言会在绘制前更新文案，服务端渲染直接按传入的语言输出。

| Snapshot v1 字段 | GPM 字段 | 说明 |
| --- | --- | --- |
| `data.companyInfo.declarationScope` | `cmtCompany.species` | B 时至少一行产品，逐行校验 `partNumber` 和 `partName` |
| `data.companyInfo.batteryAnswer` | `cmtCompany.batteryAnswer` | 仅 B 必答，可选 Yes、No、Unknown、Not declaring |
| `data.companyInfo.batteryEB1` | `cmtCompany.batteryEB1` | 上题 Yes 时必答，可选 Yes、Partially Yes、No、Unknown |
| `data.batteryList?: BatteryRow[]` | 顶层 `batteryList` | EB1 为 Yes 或 Partially Yes 时至少一行，逐行校验环节和制造商名称 |

`BatteryRow` 的 `id` 是内部行键。A 至 N 列均为字符串，按顺序对应 `stage`、`materials`、`facilityName`、`facilityIdentification`、`identificationSource`、`country`、`street`、`city`、`province`、`contactName`、`contactEmail`、`associatedSmelters`、`proposedNextSteps`、`comments`。GPM 导入时材质缺失或为 `null` 才按环节补值，空字符串保留。更换环节会重填材质。文本框最多 100 字符，最后两列各 200 字符。

`getSnapshot()`、`saveDraft()` 和 JSON 导出保留草稿，`submit()` 校验成功后返回已清理的副本。不适用的答案置空，明细清为 `[]`。调用 `cirsGpmLegacyAdapter.toExternal(snapshot, ctx)` 时使用对应快照，宿主另设暂存 `type=0` 或完成 `type=1`。数字 `type` 不参与模板识别，问卷名称使用 `EMRT_3.0`。

冶炼厂国家、矿场国家和电池制造商国家共用模板 249 项。忽略大小写和首尾空格匹配，未匹配时保留原值并提示重选。外部回填的有效国家沿用既有禁用规则。冶炼厂的 `mineCountry` 保留自由输入。

### 导出 JSON

```tsx
import { stringifySnapshot } from '@lib/index'

// 方式 1：通过 ref
const json = ref.current?.exportJson()

// 方式 2：手动序列化
const snapshot = ref.current?.getSnapshot()
const json = stringifySnapshot(snapshot)
```

### 导入 JSON

```tsx
import { parseSnapshot } from '@lib/index'

// 从 JSON 字符串解析（含 Zod 校验）
const snapshot = parseSnapshot(JSON.parse(jsonString))

// 回填到组件
ref.current?.setSnapshot(snapshot)
```

完成日期字段示例：

```json
{
  "data": {
    "companyInfo": {
      "authorizationDate": "2026-02-09"
    }
  }
}
```

- 推荐传 `YYYY-MM-DD`。
- 运行时兼容秒/毫秒时间戳（如 `1770595200` / `1770595200000`），内部会按北京时间日历日归一化为 `YYYY-MM-DD`；例如 `1749657600000` 会得到 `2025-06-12`。
- 非法日期（如 `2026/02/09`）不会被自动修正，仍由现有校验提示错误。

### 初始化（编辑旧报告）

```tsx
<CMReporting
  ref={ref}
  templateType={snapshot.templateType}
  versionId={snapshot.versionId}
  initialSnapshot={snapshot}  // 首次渲染即回填
/>
```

---

## Excel 导出

```tsx
import { exportToExcel } from '@lib/index'
import type { ExportExcelInput } from '@lib/index'

// 方式 1：通过 ref（推荐）
const blob = await ref.current?.exportExcel({
  templateXlsx: arrayBuffer,  // 原始 RMI .xlsx 模板文件的 ArrayBuffer
})

// 方式 2：直接调用
const blob = await exportToExcel({
  templateXlsx: arrayBuffer,
  snapshot: ref.current?.getSnapshot(),
})

// 下载
const url = URL.createObjectURL(blob)
const a = document.createElement('a')
a.href = url
a.download = 'report.xlsx'
a.click()
URL.revokeObjectURL(url)
```

> Excel 导出采用"最小 patch"策略——严格保留模板的 DV、格式、公式、隐藏 sheet 等，仅填入用户数据。

EMRT 3.0 导出按适用条件写入 `Declaration!J10`、`Battery SC List!E4` 和 `A11:N2510`。默认材质保留公式，手填或手动清空只覆盖对应单元格。产品超过 995 行或冶炼厂、矿场、电池任一超过 2500 行时，导出抛出 `RangeError`。

### 正式模板升版与 AMRT 矿产范围

- `CMRT 6.6.1`、`EMRT 2.11.1`、`AMRT 1.31.1` 作为独立正式版本接入，分别是 `6.6`、`2.11`、`1.31` 的无 Logo 版本。
- 三个升版与对应旧版本结构、字段和规则一致，但 Snapshot 与 Excel 导出会保留独立 `versionId`，便于后续溯源。
- 官方无 Logo 文件名不带 `RMI_` 前缀：`CMRT_6.6.1.xlsx`、`EMRT_2.11.1.xlsx`、`AMRT_1.31.1.xlsx`。
- 默认版本为 `CMRT 6.6.2` 和 `EMRT 3.0`，对应 `CMRT_6.6.2.xlsx` 和 `EMRT_3.0.xlsx`。历史问卷按各自版本保存、回显和导出。
- 两个新版原始 Excel 移除了 `Revision` 工作表，部分发布方说明改为 `Issuer`；界面中的新版中英文说明与模板对齐。插件自身的版本信息页继续展示版本清单，不依赖原始 Excel 的 `Revision` 工作表。
- `CMRT 6.6.2` 的 `Smelter List!G5:G2504` 在 `Smelter Not Listed` 分支不再自动填入 `RMI`。导出保留对应原始模板公式；宿主显式回写的 `sourceId` 仍按现有数据契约保留，不因模板升版清空。
- `AMRT 1.32.1` 是最新默认版本，使用原始文件名 `AMRT_1.32.1.xlsx`；本次只更新模板，字段、选项和校验规则延续 `1.31.1`，Snapshot 与 Excel 导出保留独立 `versionId="1.32.1"`。
- `AMRT 1.32.1` 原始模板默认中文，移除 `Revision` 工作表，更新 `Smelter Look-up` 数据；原始 Excel 新增冶炼厂与矿厂国家/地区列表验证。填写界面沿用现有交互，矿厂国家/地区仍为自由文本。
- `AMRT 1.31 / 1.31.1 / 1.32.1` 相比 `AMRT 1.3` 多出 `Cadmium`、`Lead`、`Molybdenum`、`Rhenium`、`Selenium`、`Tellurium`。全部历史版本继续可选、可保存和导出。
- 这些矿产会进入 Declaration 矿产选择、按矿产题目、`Smelter List`、`Mine List`、`Minerals Scope` 和 Excel 导出。

---

## Integrations（外部选择/回写）

Integrations 允许宿主接管"选择冶炼厂/产品"的交互和数据来源，典型场景是宿主自有数据库弹窗选择。

```tsx
import type { CMReportingIntegrations } from '@lib/index'

<CMReporting
  integrations={{
    productList: {
      addMode: 'external-only',
      label: '从外部系统选择',
      onPickProducts: async (ctx) => {
        // ctx 包含当前模板信息和已有行数据
        // 返回 { items: [...] } 或 null（取消）
      },
    },
    smelterList: {
      lookupMode: 'external',
      onPickSmelterForRow: async (ctx) => {
        // ctx 包含当前行信息（rowId, metal, row 等）
        // 返回 { items: [{ id, smelterNumber, ...partial }] } 或 null（取消）
      },
    },
  }}
/>
```

### ProductList 外部选择

**配置项 (`ProductListIntegration`)：**

| 字段 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `addMode` | `ExternalAddMode` | `'append-empty-row'` | 新增行为：`'append-empty-row'`（仅空行）/ `'external-only'`（仅外部）/ `'both'`（两者都有） |
| `label` | `string` | `'从外部选择'` | 外部选择按钮文案 |
| `showLoadingIndicator` | `boolean` | `false` | 外部选择时展示 loading |
| `onPickProducts` | `(ctx) => Promise<ExternalPickResult<Partial<ProductRow>>>` | **必须** | 宿主外部选择回调 |

**回调上下文 (`ProductPickContext`)：**

```ts
interface ProductPickContext {
  templateType: TemplateType       // 当前模板
  versionId: string                // 当前版本
  locale: Locale                   // 当前语言
  versionDef: TemplateVersionDef   // 版本定义
  config: ProductListConfig        // 列表配置（含 hasRequesterColumns 等）
  currentRows: ReadonlyArray<ProductRow>  // 当前已有行数据
}
```

**返回值：**

```ts
// 确认选择：返回 items 数组（追加到列表末尾）
return { items: [{ partNumber: 'P-001', partName: 'xxx' }] }

// 取消选择
return null
```

**Product List 当前规则：**

- 当 `Declaration Scope = Product`（内部值 `scopeType === 'B'`）时，`Product List` 必须至少有 1 行数据。
- 范围 B 时逐行检查 `partNumber`。仅 EMRT 3.0 同时要求 `partName`，适用于手工、导入和外部选择的产品。
- `回复方的产品名称` 对应字段 `partName`，注释对应字段 `remark`。
- 当模板配置 `hasRequesterColumns=true`（如 `CMRT 6.6 / 6.6.1 / 6.6.2`、`EMRT 2.11 / 2.11.1 / 2.11.2 / 3.0`、`AMRT 1.3 / 1.31 / 1.31.1 / 1.32.1`）时，会展示请求方列，但 `请求方的产品编号`（字段 `requestPartNumber`）不参与必填校验。
- `请求方的产品名称` 对应字段 `requestPartName`。

### SmelterList 外部选择

**配置项 (`SmelterListIntegration`)：**

| 字段 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `showLoadingIndicator` | `boolean` | `false` | 外部选择时展示 loading |
| `lookupMode` | `SmelterLookupMode` | `'internal'` | 冶炼厂名称交互模式：`'internal'`（手填）/ `'external'`（外部选择）/ `'hybrid'`（两者结合） |
| `rowClassName` | `(record, index) => string` | - | 追加宿主自定义行 className；不会覆盖库内置的自定义冶炼厂标红 class |
| `onPickSmelterForRow` | `(ctx) => Promise<ExternalPickResult>` | - | 行内外部选择（点击“新增一行”后，选择 metal，再为当前行选择冶炼厂） |
| `onLookupSmelterByNumber` | `(ctx) => Promise<ExternalPickResult>` | - | 输入冶炼厂 CID 后由宿主系统查询主数据并回填当前行 |
| `onPickSmelterForNumberLookup` | `(ctx) => Promise<ExternalPickResult>` | - | CID 查询返回多条时，由宿主打开选择器让用户确认一条；`ctx.searchField='smelterNumber'`，`ctx.searchValue` 为用户输入值 |

**外部回写字段规则：**

- 行 `id` 与冶炼厂识别号码（`smelterNumber` 列）语义严格分离：
  - `id` 表示宿主数据主键，用于行 ID、去重判定和矿场行的 `MineRow.smelterId` 关联；
  - `smelterNumber` 仅用于展示；
  - `SmelterRow.smelterId` 为内部兼容字段，不参与展示与业务判定。
- 点击“新增一行”时，库会先生成临时行 ID（格式：`smelter-new-<timestamp>`）。
- 宿主回写了 `id` 后，库会使用该 `id` 覆盖临时行 ID；未回写 `id` 时本次回写无效并提示错误。
- 同一个 `metal` 下禁止重复选择同一冶炼厂（按回写 `id` 去重）。
- 导入或 `setFormData()` 写入的历史数据如果存在同一个 `metal` 下同一 `id` 的重复冶炼厂，也会在 checker / `validate()` 中报错；`smelter-new-*` 临时 ID 不参与判重。
- 行内外部选择成功后（包括宿主回写正式 `id` 的自定义 `Smelter not listed`，不包括手动新增的临时 `Smelter not listed` 与 `Smelter not yet identified`），`smelterNumber`、`country`、`smelterIdentification`、`sourceId`、`street`、`city`、`state` 字段会锁定为不可编辑。
- `smelterLookup` 为 `Smelter not listed`（兼容大小写变体）时，该自定义冶炼厂整行的可见文字会使用宿主 Ant Design 主题的错误色标红；该规则在编辑态和只读态都生效。
- 标红覆盖 Ant Design 5/6 的 AutoComplete 实际输入文字，包含只读时“冶炼厂查找”列的 `Smelter not listed`。
- 锁定后的空字段不显示 placeholder，避免把 `Source ID`、`街道`、`城市` 等占位提示误看成真实数据；有真实值的只读文本会单行省略，鼠标悬浮显示全文。
- 问题矩阵中被门控禁用的空回答框和空备注框同样不显示 placeholder，避免把“请选择”“备注”误看成已填内容。
- 如果宿主外部回写只带了 `smelterName`、没带 `smelterLookup`，库会自动用 `smelterName` 回填到 `smelterLookup`，保证“冶炼厂查找”列显示正常，且 checker 不会把该行继续判成未选择冶炼厂。
- 外部回写里 `smelterNumber` 是冶炼厂 CID 展示号；“冶炼厂识别”列也会使用该 CID。`sourceId` 是来源识别号；如果宿主把 RMI 来源值放在 `smelterIdentification` 且未传 `sourceId`，库会把该值归入 `sourceId`。`sourceId` 不再作为冶炼厂列表的表格列展示，仅作为数据字段保留（参与外部回写归一化与 Excel 导出）。
- 配置 `onLookupSmelterByNumber` 后，用户在“冶炼厂识别号码输入列”输入 CID 并离开输入框时，库会把 CID 交给宿主查询；宿主返回唯一结果时，库会先确认该结果的 `metal` 满足当前模板的冶炼厂门控（AMRT 为已申报且 `Q1=Yes`；EMRT 由 `Q1/Q2` 共同控制），再自动回填金属、名称、国家、CID、RMI 来源和地址等字段；不满足时只提示，不写入表格。
- 若 `onLookupSmelterByNumber` 返回多条，库会优先调用 `onPickSmelterForNumberLookup`，由宿主用选择器让用户确认一条；未配置该回调时只提示多条，不自动猜测。
- 外部回写 `metal` 可传内部 key（如 `cobalt`），也可传当前下拉显示名（如 `钴`）；库会归一化成下拉使用的 key。归一化失败且该金属不在当前可选范围时，不自动回填。
- 当全局只读（`readOnly=true`）或父级 `ConfigProvider` 处于禁用态时，上述字段仍遵循 `parentDisabled || readOnly` 禁用规则，不会被局部锁定条件覆盖。
- 上述规则适用于 `onPickSmelterForRow`（行内）与 `onLookupSmelterByNumber`（按 CID 查询）。
- `saveDraft()` / `submit()` 返回的 Snapshot 中会按该规则回传：
  - `data.smelterList[*].id`（宿主数据主键）
  - `data.smelterList[*].smelterNumber`（展示号）
  - `data.smelterList[*].smelterId`（内部兼容字段）

**Smelter List 表头与模板对齐规则：**

- 冶炼厂列表表头现在按 `templateType + versionId` 与对应 RMI Excel 模板对齐，不再只用一套通用表头。
- 当前覆盖范围是全部调查类型：`CMRT / CRT / EMRT / AMRT`，并保留版本差异。
- UI 表头只调整“显示名称、显示顺序、显示/隐藏”，不改底层 Snapshot / 后端字段名。
- 以下 3 个辅助列不再在 UI 冶炼厂列表中显示：`Standard Smelter Name`、`Country Code`、`State / Province Code`。
- `SmelterRow.smelterId` 仍是内部兼容字段，不作为当前冶炼厂列表推荐对外字段；识别号码请使用 `smelterNumber`。

**Mine List 表头与模板对齐规则：**

- `Mine List` 只在支持该工作表的模板中显示：当前是 `AMRT 1.1 / 1.2 / 1.3 / 1.31 / 1.31.1 / 1.32.1` 与 `EMRT 2.0 / 2.1 / 2.11 / 2.11.1 / 2.11.2 / 3.0`。
- 这些版本的矿厂列表 UI 表头已按对应 RMI Excel 模板对齐。
- 当前 UI 显示列仍只保留业务可编辑列，不显示模板里的辅助列：`Country Code`、`State / Province Code`。
- UI 表头文案对齐模板，不代表底层字段名变化；例如“矿厂识别（例如《CID》）”对应的仍是 `mineId` 字段。
- `EMRT / AMRT` 矿厂行只要选择了 `metal`，`smelterName`、`mineName`、`mineCountry` 就会按必填项参与校验和进度统计。EMRT 3.0 的矿场国家使用固定下拉，其他版本使用文本框。

**Mine List 冶炼厂关联规则：**

- 覆盖全部已支持 `AMRT` 版本和 `EMRT` 2.x 和 3.0，保留各版本原有的手工输入或下拉交互。
- 矿场行选择当前金属下的冶炼厂建议或下拉选项时，同时写入 `smelterName` 和所选 `SmelterRow.id` 到 `smelterId`；同名、不同 `id` 的冶炼厂保留为不同选项。
- 允许手工输入的版本仍可自由填写名称；编辑或清空名称会清除旧 `smelterId`，自由输入不会自动按名称关联后台主键。
- 修改矿场行的 `metal` 时，同步清空 `smelterName` 和 `smelterId`，避免保留其他金属的关联。
- `CMRT / CRT / EMRT 1.x` 不新增矿场页。后台关联主键保存在 Snapshot / Legacy JSON 中，Excel 矿场表仍按模板填写名称。

**行内选择上下文 (`SmelterRowPickContext`)：**

```ts
interface SmelterRowPickContext {
  templateType: TemplateType     // 当前模板
  versionId: string              // 当前版本
  locale: Locale                 // 当前语言
  versionDef: TemplateVersionDef // 版本定义
  config: SmelterListConfig      // 列表配置
  currentRows: ReadonlyArray<SmelterRow> // 当前已有行数据
  rowId: string              // 当前行 ID
  row: Readonly<SmelterRow>  // 当前行完整数据
  metal: string              // 当前行的 metal
}

interface SmelterNumberLookupContext {
  templateType: TemplateType
  versionId: string
  locale: Locale
  versionDef: TemplateVersionDef
  config: SmelterListConfig
  currentRows: ReadonlyArray<SmelterRow>
  rowId: string
  row: Readonly<SmelterRow>
  smelterNumber: string // 用户输入的 CID
}

interface SmelterNumberLookupPickContext extends SmelterNumberLookupContext {
  searchField: 'smelterNumber'
  searchValue: string // 默认搜索值，即用户输入的 CID
  candidates: ReadonlyArray<SmelterExternalPickItem> // 本次 CID 查询返回的多条候选
}

type SmelterExternalPickItem = Partial<SmelterRow> & {
  id: string             // 宿主数据主键（external/hybrid 模式下必须提供）
  smelterNumber?: string // 冶炼厂 CID，冶炼厂识别列也显示该值
  sourceId?: string      // 来源识别号，例如 RMI
}
```

### 数据回传原理

Integrations 使用 **"回调 + Promise"** 模式实现宿主与库之间的异步数据交换：

```
库组件                               宿主
  │                                    │
  │ ① 调用 onPickProducts(ctx)         │
  │ ──────────────────────────────►    │
  │                                    │ ② 打开宿主 UI（如 Modal）
  │     await 等待中...                │ ③ 用户在宿主 UI 中操作
  │                                    │ ④ 用户点击确认
  │ ⑤ Promise resolve { items }       │
  │ ◄──────────────────────────────    │
  │                                    │
  │ ⑥ 拿到数据，写入表单               │
```

宿主的实现通常使用 **Promise + ref** 模式暂存 `resolve`，在 Modal 确认时调用：

```tsx
const resolveRef = useRef<((result: ExternalPickResult) => void) | null>(null)

const onPickProducts = async (ctx: ProductPickContext) => {
  setModalOpen(true)
  return new Promise<ExternalPickResult<Partial<ProductRow>>>((resolve) => {
    resolveRef.current = resolve  // 暂存 resolve
  })
}

// Modal 确认时
const handleConfirm = () => {
  resolveRef.current?.({ items: selectedItems })
  resolveRef.current = null
  setModalOpen(false)
}

// Modal 取消时
const handleCancel = () => {
  resolveRef.current?.(null)
  resolveRef.current = null
  setModalOpen(false)
}
```

> 完整示例见 `app/src/demo/ExternalPickers.tsx` 和 `app/src/examples/scenarios/SmelterRowClassNameScenario.tsx`。

---

## Legacy Adapter（cirs-gpm JSON 互转）

用于旧版 cirs-gpm JSON 与内部 Snapshot 的互转。

```tsx
import { cirsGpmLegacyAdapter } from '@lib/index'
import type {
  CirsGpmLegacyReport,
  CirsGpmLegacyRoundtripContext,
} from '@lib/index'
```

### 导入 Legacy JSON → Snapshot

```tsx
// 解析并转换为内部 snapshot
const { snapshot, ctx } = cirsGpmLegacyAdapter.toInternal(legacyJson)

// snapshot: ReportSnapshotV1 — 可直接用于 CMReporting
// ctx: CirsGpmLegacyRoundtripContext — 保存用于精确回写
```

> Legacy `cmtCompany.effectiveDate` 有值时按原时间戳转换；为空字符串、空白字符串、`0` 或 `'0'` 时按未填写处理，导入后的 `companyInfo.authorizationDate` 为空，不会显示 1970-01-01。

矿场 `minList[*].smelterId` 导入为 `MineRow.smelterId`，独立于冶炼厂 CID。原字段缺失或为 `null` 的历史数据不会按名称自动补 ID；保留 `ctx` 且未修改关联时，精确回写保留原来的缺失或 `null`。

冶炼厂 `cmtSmelters[*].isRecycle` 的字符串 `"2"` 与 `"Unknown"` 均导入为内部 `recycledScrap: 'Unknown'`，页面显示“未知”。内部 Snapshot 和 Excel 继续使用 `Yes / No / Unknown`，后台编码只在 Legacy JSON 转换时处理。

### 导出 Snapshot → Legacy JSON

**精确回写（Roundtrip）**：需要导入时保存的 `ctx`

```tsx
const legacy = cirsGpmLegacyAdapter.toExternal(snapshot, ctx)
```

**宽松导出（Loose）**：无需 `ctx`，仅保证 schema 兼容

```tsx
const legacy = cirsGpmLegacyAdapter.toExternalLoose(snapshot)
```

新增矿场、改选冶炼厂或清空关联后，`toExternal()` 与 `toExternalLoose()` 都会同步输出当前 `MineRow.smelterId` 到 `minList[*].smelterId`；已清除的关联不会继续回传旧 ID。宿主绕过页面直接更新矿场行时，也必须同时更新名称和关联 ID。

AMRT 的 `isRecycle` 按字符串编码提交：是为 `"1"`、否为 `"0"`、未知为 `"2"`。两种导出均适用，历史 `"Unknown"` 也统一写回 `"2"`，这是精确回写的明确例外。CMRT / EMRT / CRT 保持原有导出规则，标准未知答案为 `"Unknown"`，未改历史字段保留原编码。各版本选项范围保持不变：AMRT 1.1 / 1.2 可选未知，1.3 / 1.31 / 1.31.1 / 1.32.1 仍只提供是、否；后者导入的历史未知答案按同一编码回写。

### Roundtrip vs Loose 对比

| 场景 | 方法 | 精确度 | 要求 |
|------|------|--------|------|
| 导入后再导出 | `toExternal(snapshot, ctx)` | byte-level roundtrip | 需保留 `ctx` |
| 全新报告导出 | `toExternalLoose(snapshot)` | schema 兼容 | 无需 `ctx` |

> 完整示例见 `app/src/examples/scenarios/LegacyTransformScenario.tsx`。

---

## Examples 场景索引

示例代码位于 `app/src/examples/`，用于验证 lib 的对外能力与边界。

| 场景 | 文件 | 展示内容 |
|------|------|----------|
| CMReporting + ref | `scenarios/CMReportingRefScenario.tsx` | 推荐入口、Snapshot 导入/导出、语言切换 |
| Legacy Transform | `scenarios/LegacyTransformScenario.tsx` | Legacy JSON 互转、Roundtrip vs Loose |
| Smelter 行样式 | `scenarios/SmelterRowClassNameScenario.tsx` | `rowClassName` 自定义行样式、外部 lookup |
| Demo（完整参考） | `demo/DevApp.tsx` | Integrations 外部选择、页面导航、JSON 导入 |
| 外部选择器实现 | `demo/ExternalPickers.tsx` | Promise+ref 模式、产品/冶炼厂 Modal 弹窗 |
