# 冲突矿产报告组件库

[![npm version](https://img.shields.io/npm/v/cm-reporting.svg)](https://www.npmjs.com/package/cm-reporting)
[![License: PolyForm Noncommercial](https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-orange.svg)](LICENSE)

基于 React 的冲突矿产报告应用组件库，支持 RMI（负责任矿产倡议）模板，包括 CMRT、EMRT、CRT 和 AMRT。

## 功能特性

- **多模板支持**：CMRT、EMRT、CRT、AMRT 及各版本特定配置
- **全版本覆盖**：支持所有模板版本
- **国际化**：内置中英文支持
- **表单校验**：完整的校验规则，与 Excel 模板要求一致
- **Checker 集成**：实时校验反馈，兼容 Excel 错误提示
- **Ant Design 集成**：基于 Ant Design 组件库构建

## 目录结构

```
cm/
├── app/                          # 主应用（React 组件库）
│   ├── src/lib/                  # 库源代码
│   │   ├── core/                 # 核心逻辑（registry、rules、schema）
│   │   ├── ui/                   # UI 组件（表单、表格、字段）
│   │   └── shell/                # 页面外壳和导航
│   ├── templates/                # RMI Excel 模板文件
│   │   ├── AMRT/                 # Additional Minerals Reporting Templates
│   │   ├── CMRT/                 # Conflict Minerals Reporting Templates
│   │   ├── CRT/                  # Cobalt Reporting Templates
│   │   └── EMRT/                 # Extended Minerals Reporting Templates
│   └── scripts/                  # 构建和校验脚本
├── analysis/                     # 模板分析脚本（Python）
├── data/                         # 示例数据
└── docs/                         # 文档和 PRD
```

## 安装

```bash
npm install cm-reporting
# 或
pnpm add cm-reporting
```

## 使用方法

```tsx
import { CMReporting } from 'cm-reporting'
import 'cm-reporting/styles.scoped.css'

function App() {
  return (
    <CMReporting
      templateType="cmrt"
      versionId="6.6.2"
      locale="zh-CN"
      onSnapshotChange={(snapshot) => console.log(snapshot)}
    />
  )
}
```

推荐使用 `cm-reporting/styles.scoped.css`。`CMReporting` 会在内部创建 `cm-reporting-scope` 容器，并把 Ant Design 弹层挂回该容器内，让组件库样式只影响自身区域。旧的 `cm-reporting/styles.css` 仍保留兼容，但它仍是全局选择器入口，仅建议已确认可接受全局样式影响的旧项目继续使用。

`cm-reporting/styles.scoped.css` 与 `cm-reporting/styles.css` 都是已编译的纯 CSS 产物，且都不包含 Tailwind preflight/reset。宿主项目无需（也不应）对这些文件再次执行 Tailwind 编译。

## 支持的模板

| 模板 | 版本 | 说明 |
|------|------|------|
| CMRT | 6.01, 6.1, 6.22, 6.31, 6.4, 6.5, 6.6, 6.6.1, 6.6.2 | 冲突矿产报告模板 |
| EMRT | 1.1, 1.11, 1.2, 1.3, 2.0, 2.1, 2.11, 2.11.1, 2.11.2, 3.0 | 扩展矿产报告模板 |
| CRT | 2.2, 2.21 | 钴报告模板 |
| AMRT | 1.1, 1.2, 1.3, 1.31, 1.31.1, 1.32.1 | 附加矿产报告模板 |

CMRT、EMRT 默认版本分别为 `6.6.2`、`3.0`，导出使用 `CMRT_6.6.2.xlsx`、`EMRT_3.0.xlsx`。EMRT 3.0 新增电池供应商信息，产品级申报同时要求回复方产品编号和名称。历史版本继续按原版本打开和导出。详见[接入说明](app/src/lib/README.md#emrt-30)。

两个新版原始 Excel 移除了 `Revision` 工作表，并将部分发布方说明改为 `Issuer`；CMRT 的“冶炼厂未列出”来源公式还移除了自动填入的 `RMI`。插件按新版模板保留这些差异，并同步对应的中英文说明文案。

## 开发

### 环境要求

- Node.js 18+
- pnpm 10+

### 安装依赖

```bash
cd app
pnpm install
```

### 开发命令

```bash
# 启动开发服务器
pnpm dev

# 代码检查
pnpm lint

# 类型检查
pnpm exec tsc -b --pretty false

# 运行测试
pnpm test

# 校验模板文件
pnpm validate:templates

# 代码质量扫描
pnpm sg:scan

# 构建库
pnpm build:lib
```

### 模板校验

`validate:templates` 脚本确保代码中定义的所有模板版本都有对应的 Excel 模板文件。该脚本会在测试前自动运行，应纳入 CI 流程。

```bash
$ pnpm validate:templates

Validating templates...

✓ CMRT: 9 versions, all templates found
✓ EMRT: 10 versions, all templates found
✓ CRT: 2 versions, all templates found
✓ AMRT: 6 versions, all templates found

All template validations passed.
```

## Skills 使用说明

本仓库内置 `cm-reporting-integration` skill，用于指导宿主 React 应用集成 `cm-reporting`，覆盖依赖安装、模板投递、组件接线、Snapshot 导入导出、Excel 导出、集成回调及 legacy adapter 流程。

### Skill 位置

- `skills/cm-reporting-integration/SKILL.md`

### 何时使用

- 需要从零接入 `cm-reporting` 到业务系统时
- 需要确认公开 API / 回调契约时
- 需要排查运行时、导出、恢复失败问题时
- 需要查询模板版本与文件路径映射时

### 使用方式

1. 在对话中明确提出集成诉求，并提及 `cm-reporting-integration`。
2. 按需查阅以下参考文档（无需一次性全部加载）：
   - `skills/cm-reporting-integration/references/integration-snippets.md`
   - `skills/cm-reporting-integration/references/contracts.md`
   - `skills/cm-reporting-integration/references/template-matrix.md`
   - `skills/cm-reporting-integration/references/troubleshooting.md`
3. 查询模板导出路径时，可运行：

```bash
node skills/cm-reporting-integration/scripts/resolve-template-path.mjs cmrt 6.5
```

输出示例：`cm-reporting/templates/CMRT/RMI_CMRT_6.5.xlsx`

### 集成约束（摘要）

- `templateType` 与 `versionId` 在渲染、恢复、导出全链路必须严格匹配
- 宿主运行时优先仅导入一次 `cm-reporting/styles.scoped.css`；旧项目确认可接受全局样式影响时才继续使用 `cm-reporting/styles.css`
- Excel 导出需传入官方模板 `.xlsx` 的 `ArrayBuffer`
- `Snapshot` 需按完整状态契约处理：`schemaVersion/templateType/versionId/data`
- 集成回调返回值需为 `{ items: [...] } | null | undefined`

## 文档

- [架构概述](docs/architecture/00-overview.md)
- [CMRT PRD](docs/01-cmrt-prd.md)
- [EMRT PRD](docs/02-emrt-prd.md)
- [CRT PRD](docs/03-crt-prd.md)
- [AMRT PRD](docs/04-amrt-prd.md)

## 贡献指南

详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 行为准则

本项目遵循 [行为准则](CODE_OF_CONDUCT.md)，参与贡献即表示同意遵守该准则。

## 许可证

[PolyForm Noncommercial 1.0.0](LICENSE)

> **注意**：本项目仅允许非商业用途。如需商业使用，请联系版权所有者获取单独商业授权。
