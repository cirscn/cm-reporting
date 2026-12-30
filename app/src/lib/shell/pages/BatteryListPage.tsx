import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import {
  BATTERY_LIMIT, EB1_ANSWERS, STAGE_MATERIALS, batteryRequirements, batteryTextLimit, createBatteryRow,
} from '@core/rules/battery'
import { BATTERY_FIELDS, type BatteryField, type BatteryRow } from '@core/types/battery'
import { useOptionalNavigation } from '@shell/navigation/useNavigation'
import { useTemplateActions, useTemplateState } from '@shell/store'
import { SelectField } from '@ui/fields'
import { EmrtCountrySelect } from '@ui/fields/EmrtCountrySelect'
import { renderRequiredHeaderLabel, wrapRequired } from '@ui/helpers/fieldRequired'
import { useT } from '@ui/i18n'
import { Alert, Button, Card, ConfigProvider, Flex, Input, Pagination, Select, Table, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useState } from 'react'

import { useFieldFocus } from './useFieldFocus'

const stageOptions = Array.from(STAGE_MATERIALS.keys(), value => ({ value, label: value }))
const eb1Options = EB1_ANSWERS.map(value => ({ value, label: value }))
const PAGE_SIZE = 20

function BatteryTable({ rows, disabled }: { rows: BatteryRow[]; disabled: boolean }) {
  const { t } = useT()
  const { setBatteryList } = useTemplateActions()
  const navigation = useOptionalNavigation()
  const focus = navigation?.state.searchParams.get('focus')
  const [page, setPage] = useState(() => {
    const index = Number(focus?.split('.')[1])
    return Number.isInteger(index) && index >= 0 ? Math.floor(index / PAGE_SIZE) + 1 : 1
  })
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE_SIZE)))
  const start = (current - 1) * PAGE_SIZE

  const change = (index: number, field: BatteryField, value: string) => {
    const next = rows.slice()
    next[index] = { ...rows[index], [field]: value }
    if (field === 'stage' && rows[index].stage !== value) {
      next[index].materials = STAGE_MATERIALS.get(value) ?? ''
    }
    setBatteryList(next)
  }

  const columns: ColumnsType<BatteryRow> = BATTERY_FIELDS.map((field, column) => {
    const label = t(`battery.fields.${field}`)
    const required = field === 'stage' || field === 'facilityName'
    return {
      key: field,
      dataIndex: field,
      width: field === 'stage' ? 340 : 240,
      title: renderRequiredHeaderLabel(`${String.fromCharCode(65 + column)} · ${label}`, required),
      render: (value: string, _row: BatteryRow, offset: number) => {
        const index = start + offset
        const onChange = (next: string) => change(index, field, next)
        const props = { disabled, 'aria-label': label, title: value, className: 'w-full' }
        const control = field === 'country'
          ? <EmrtCountrySelect label={label} value={value} onChange={onChange} disabled={disabled} />
          : field === 'stage'
            ? <Select {...props} value={value || undefined} options={stageOptions} onChange={onChange}
                placeholder={disabled ? undefined : t('placeholders.select')} />
            : <Input {...props} value={value} maxLength={batteryTextLimit(field)}
                onChange={event => onChange(event.target.value)} />
        return (
          <div data-field-path={`batteryList.${index}.${field}`}>
            {wrapRequired(required, control, disabled)}
          </div>
        )
      },
    }
  })
  if (!disabled) {
    columns.push({
      key: 'delete', width: 56, fixed: 'right',
      render: (_, row, index) => (
        <Button type="text" danger icon={<DeleteOutlined />}
          aria-label={t('battery.delete', { index: start + index + 1 })}
          onClick={() => setBatteryList(rows.filter(item => item.id !== row.id))} />
      ),
    })
  }
  return (
    <Card data-field-path="batteryList" title={t('battery.count', { count: rows.length })}
      extra={!disabled && (
        <Button type="primary" icon={<PlusOutlined />} disabled={rows.length >= BATTERY_LIMIT}
          onClick={() => {
            setBatteryList([...rows, createBatteryRow(`battery-new-${Date.now()}`)])
            setPage(Math.floor(rows.length / PAGE_SIZE) + 1)
          }}>
          {t('battery.add')}
        </Button>
      )}>
      <Alert type="info" showIcon description={t('battery.guidance')} />
      <ol className="list-decimal pl-5 mb-4">
        {(['step1', 'step2', 'step3', 'step4'] as const).map(key => <li key={key}>{t(`battery.${key}`)}</li>)}
      </ol>
      <Table<BatteryRow> size="small" rowKey="id" columns={columns} bordered
        dataSource={rows.slice(start, start + PAGE_SIZE)} scroll={{ x: 'max-content' }} pagination={false}
        locale={{ emptyText: t('battery.empty') }} />
      {rows.length > PAGE_SIZE && (
        <Pagination current={current} pageSize={PAGE_SIZE} total={rows.length} showSizeChanger={false}
          disabled={false} onChange={setPage} className="mt-4" />
      )}
    </Card>
  )
}

export function BatteryListPage() {
  const { meta, form: { companyInfo }, lists } = useTemplateState()
  const { setCompanyInfoField } = useTemplateActions()
  const { t } = useT()
  const { componentDisabled } = ConfigProvider.useConfig()
  const disabled = meta.readOnly || !!componentDisabled
  const { needsEB1, eb1Answered, details } = batteryRequirements(companyInfo)
  useFieldFocus()
  if (!needsEB1) return <Alert type="info" showIcon description={t('battery.notRequired')} />
  return (
    <Flex vertical gap={16}>
      <Card>
        <SelectField label={t('battery.eb1')} fieldPath="batteryList.eb1" required
          value={companyInfo.batteryEB1} options={eb1Options} disabled={disabled}
          onChange={value => setCompanyInfoField('batteryEB1', value)} />
        <Typography.Text>{t('battery.decision')} </Typography.Text>
        <Typography.Text strong>{eb1Answered ? (details ? 'Yes' : 'No') : t('battery.pending')}</Typography.Text>
      </Card>
      {details && <BatteryTable rows={lists.batteryList ?? []} disabled={disabled} />}
    </Flex>
  )
}
