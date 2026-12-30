/**
 * @file app/pages/TemplateShell.tsx
 * @description 模板壳组件，提供模板上下文并渲染布局。
 */

import type { I18nKey } from '@core/i18n'
import type { PageKey, TemplateType } from '@core/registry/types'
import { getWorkflowPages } from '@core/template/workflow'
import type { CMReportingIntegrations } from '@lib/public/integrations'
import { TemplateProvider, useTemplateDerived, useTemplateState } from '@shell/store'
import { useT } from '@ui/i18n/useT'
import { AppLayout } from '@ui/layout/AppLayout'
import { RequiredHintBanner } from '@ui/layout/RequiredHintBanner'
import { useCreation, useMemoizedFn } from 'ahooks'
import { ConfigProvider } from 'antd'
import { useEffect, type ReactNode } from 'react'

import { PageActions } from './PageActions'

const REPORT_PURPOSE_KEYS: Partial<Record<TemplateType, I18nKey>> = {
  cmrt: 'tips.reportPurpose.cmrt',
  emrt: 'tips.reportPurpose.emrt',
  amrt: 'tips.reportPurpose.amrt',
}

/** TemplateShell Props。 */
export interface TemplateShellProps {
  templateType: TemplateType
  versionId: string
  readOnly?: boolean
  showPageActions?: boolean
  pageKey: PageKey
  onNavigatePage: (pageKey: PageKey) => void
  renderPage: (pageKey: PageKey) => ReactNode
  integrations?: CMReportingIntegrations
  /** 内容区域最大宽度（可选，不设置则填充父容器） */
  maxContentWidth?: number
  /** 插入点：用于对外门面组件做 snapshot/export 绑定（不作为 public API 承诺）。 */
  children?: ReactNode
}

/** 判断是否为合法 PageKey。 */
function isPageKey(value: string, availableKeys: PageKey[]): value is PageKey {
  return availableKeys.includes(value as PageKey)
}

/** 模板壳：提供模板上下文并渲染布局。 */
export function TemplateShell({
  templateType,
  versionId,
  readOnly = false,
  showPageActions = true,
  pageKey,
  onNavigatePage,
  renderPage,
  integrations,
  maxContentWidth,
  children,
}: TemplateShellProps) {
  return (
    <TemplateProvider
      templateType={templateType}
      versionId={versionId}
      integrations={integrations}
      readOnly={readOnly}
    >
      {children}
      <TemplateScaffold
        templateType={templateType}
        readOnly={readOnly}
        showPageActions={showPageActions}
        pageKey={pageKey}
        onNavigatePage={onNavigatePage}
        renderPage={renderPage}
        maxContentWidth={maxContentWidth}
      />
    </TemplateProvider>
  )
}

/** TemplateScaffold Props。 */
interface TemplateScaffoldProps {
  templateType: TemplateType
  readOnly?: boolean
  showPageActions?: boolean
  pageKey: PageKey
  onNavigatePage: (pageKey: PageKey) => void
  renderPage: (pageKey: PageKey) => ReactNode
  maxContentWidth?: number
}

/** 模板页面骨架：负责 tabs/versions 计算与布局。 */
function TemplateScaffold({
  templateType,
  readOnly = false,
  showPageActions = true,
  pageKey,
  onNavigatePage,
  renderPage,
  maxContentWidth,
}: TemplateScaffoldProps) {
  const { componentDisabled: parentComponentDisabled } = ConfigProvider.useConfig()
  const { meta } = useTemplateState()
  const { versionDef } = meta
  const { t, locale, i18n } = useT()
  const { checkerErrors, checkerSummary } = useTemplateDerived()
  const effectiveDisabled = Boolean(parentComponentDisabled || readOnly)
  const requestNavigatePage = useMemoizedFn((nextPageKey: PageKey) => {
    onNavigatePage(nextPageKey)
  })

  /** 工作流页面集合（用于 stepper 与上下页）。 */
  const workflowPages = useCreation(() => {
    const pages = getWorkflowPages(versionDef)
    if (!readOnly) return pages
    return pages.filter((page) => page.key !== 'checker')
  }, [versionDef, readOnly])

  const fallbackPageKey = useCreation(() => {
    if (pageKey === 'battery-list' && !versionDef.hasBatteryList) return 'declaration'
    if (!readOnly || pageKey !== 'checker') return undefined
    return workflowPages[0]?.key
  }, [readOnly, pageKey, workflowPages, versionDef.hasBatteryList])

  const resolvedPageKey = fallbackPageKey ?? pageKey

  useEffect(() => {
    if (!fallbackPageKey) return
    if (fallbackPageKey === pageKey) return
    requestNavigatePage(fallbackPageKey)
  }, [fallbackPageKey, pageKey, requestNavigatePage])

  /** 获取每个页面的进度（合并多个 section 的进度）。 */
  const getPageProgress = (pageKey: string) => {
    const { sections } = checkerSummary
    switch (pageKey) {
      case 'declaration':
        return {
          total:
            sections.companyInfo.total +
            sections.questionMatrix.total +
            sections.companyQuestions.total,
          completed:
            sections.companyInfo.completed +
            sections.questionMatrix.completed +
            sections.companyQuestions.completed,
        }
      case 'smelter-list':
        return sections.smelterList
      case 'mine-list':
        return sections.mineList
      case 'product-list':
        return sections.productList
      case 'battery-list':
        return sections.batteryList
      default:
        return undefined
    }
  }

  const workflowSteps = useCreation(
    () =>
      workflowPages.map((page) => ({
        key: page.key,
        label: t(page.labelKey),
        progress: getPageProgress(page.key),
      })),
    [workflowPages, t, locale, i18n.isInitialized, checkerSummary]
  )
  const workflowPageKeys = useCreation(
    () => workflowPages.map((page) => page.key),
    [workflowPages]
  )
  const purposeTipKey = REPORT_PURPOSE_KEYS[templateType]

  /** 切换 step 时仅允许工作流页面。 */
  const handleStepChange = useMemoizedFn((key: string) => {
    if (isPageKey(key, workflowPageKeys)) requestNavigatePage(key)
  })
  const handleGoToChecker = useMemoizedFn(() => {
    if (readOnly) return
    requestNavigatePage('checker')
  })

  return (
    <AppLayout
      steps={workflowSteps}
      currentStepKey={resolvedPageKey}
      onStepChange={handleStepChange}
      purposeTip={purposeTipKey ? t(purposeTipKey) : undefined}
      allStepsCompleted={readOnly}
      maxContentWidth={maxContentWidth}
      className={readOnly ? 'cm-reporting-readonly' : undefined}
      bottomSlot={
        readOnly || !showPageActions
          ? undefined
          : (
            <PageActions
              currentPageKey={resolvedPageKey}
              onNavigatePage={requestNavigatePage}
              pageOrder={workflowPages}
            />
          )
      }
    >
      {!readOnly && resolvedPageKey !== 'checker' && (
        <RequiredHintBanner
          errorCount={checkerErrors.length}
          onGoToChecker={handleGoToChecker}
        />
      )}
      <ConfigProvider componentDisabled={effectiveDisabled}>
        {renderPage(resolvedPageKey)}
      </ConfigProvider>
    </AppLayout>
  )
}
