import { EMRT_COUNTRY_OPTIONS, matchEmrtCountry } from '@core/data/countries'
import { getReadonlyTextControlProps } from '@ui/helpers/readonlyDisplay'
import { useT } from '@ui/i18n'
import { Select } from 'antd'

interface Props {
  value?: string
  onChange: (value: string) => void
  disabled?: boolean
  label: string
}

export function EmrtCountrySelect({ value, onChange, disabled = false, label }: Props) {
  const { t } = useT()
  const selected = matchEmrtCountry(value)
  const unmatched = value && !selected
  const placeholder = unmatched ? t('battery.countryMismatch', { value }) : t('placeholders.select')
  return (
    <Select
      aria-label={label}
      options={EMRT_COUNTRY_OPTIONS}
      value={disabled ? selected ?? value : selected}
      onChange={next => onChange(next ?? '')}
      disabled={disabled}
      allowClear
      showSearch
      optionFilterProp="label"
      status={!disabled && unmatched ? 'error' : undefined}
      {...getReadonlyTextControlProps({ disabled, value, placeholder, className: 'w-full' })}
    />
  )
}
