import { initI18n } from '@core/i18n'
import { createBatteryRow } from '@core/rules/battery'
import { TemplateStoreContext } from '@shell/store/templateStoreContext'
import { createTemplateStore } from '@shell/store/templateStoreFactory'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'

import { BatteryListPage } from './BatteryListPage'
import { DeclarationPage } from './DeclarationPage'

function render(scope: string, answer: string, eb1: string, readOnly = false, declaration = false) {
  const store = createTemplateStore({ templateType: 'emrt', versionId: '3.0', readOnly })
  const row = createBatteryRow('r', { stage: 'Battery Manufacturer', materials: 'Manual',
    facilityName: 'Sample facility', country: 'CHINA' })
  store.setState({
    companyInfo: { declarationScope: scope, batteryAnswer: answer, batteryEB1: eb1 },
    batteryList: [row],
  })
  // SSR 使用初始快照，模拟宿主已回填问卷后的首次渲染。
  const hydrated = { ...store, getInitialState: store.getState }
  return renderToStaticMarkup(
    <TemplateStoreContext.Provider value={hydrated}>
      {declaration ? <DeclarationPage /> : <BatteryListPage />}
    </TemplateStoreContext.Provider>,
  )
}

test('申报页显示常驻备注，仅 B 范围出现电池题和对应提示', () => {
  initI18n('zh-CN')
  const company = render('A', 'Yes', 'Yes', false, true)
  expect(company).toContain('如果您需要填报电池供应链相关信息')
  expect(company).not.toContain('companyInfo.batteryAnswer')
  expect(render('B', 'Yes', '', false, true)).toContain('请填写第 4 步产品列表和第 5 步电池供应商信息')
  expect(render('B', 'Unknown', '', false, true)).toContain('第 5 步无需填写')
})

test('第 5 步隐藏条件、输入长度、编辑及只读视图', () => {
  initI18n('zh-CN')
  expect(render('A', 'Yes', 'Yes')).toContain('仅当申报范围选择 B')
  expect(render('B', 'No', 'Yes')).not.toContain('batteryList.eb1')
  expect(render('B', 'Yes', '')).toContain('待回答 EB1')
  expect(render('B', 'Yes', 'Unknown')).not.toContain('Sample facility')
  const editor = render('B', 'Yes', 'Partially Yes')
  expect(editor).toContain('新增一行')
  expect(editor).toContain('删除第 1 行')
  expect(editor.match(/maxlength="100"/gi)).toHaveLength(10)
  expect(editor.match(/maxlength="200"/gi)).toHaveLength(2)
  expect(editor.match(/data-field-path="batteryList\.0\./g)).toHaveLength(14)
  const viewer = render('B', 'Yes', 'Yes', true)
  expect(viewer).toContain('Manual')
  expect(viewer).toContain('CHINA')
  expect(viewer).not.toContain('新增一行')
  expect(viewer).not.toContain('删除第 1 行')
  expect(viewer.match(/<input[^>]*disabled/g)?.length).toBeGreaterThanOrEqual(12)
  initI18n('en-US')
  expect(render('B', 'Yes', 'Yes', true)).toContain('Sample facility')
})
