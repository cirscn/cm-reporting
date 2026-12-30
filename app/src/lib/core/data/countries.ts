/**
 * @file core/data/countries.ts
 * @description 模块实现。
 */

// 说明：模块实现
import type { TemplateType } from '@core/registry/types'
import type { MineRow, SmelterRow } from '@core/types/tableRows'

import emrtCountries from './emrtCountries.json'

/** EMRT_3.0.xlsx 的 CL 命名区域，保持工作簿原顺序。 */
export const EMRT_COUNTRY_OPTIONS = emrtCountries.map(value => ({ value, label: value }))
const countrySet = new Set(emrtCountries)

export function matchEmrtCountry(value?: string) {
  const name = value?.trim().toUpperCase()
  return name && countrySet.has(name) ? name : undefined
}

export function normalizeSmelterCountry(row: SmelterRow) {
  const name = matchEmrtCountry(row.smelterCountry)
  return name && name !== row.smelterCountry ? { ...row, smelterCountry: name } : row
}

export function normalizeMineCountry(row: MineRow) {
  const name = matchEmrtCountry(row.mineCountry)
  return name && name !== row.mineCountry ? { ...row, mineCountry: name } : row
}

const BASE_COUNTRIES = [
  'China',
  'Malaysia',
  'Indonesia',
  'Japan',
  'USA',
  'Germany',
  'Switzerland',
  'Vietnam',
  'Thailand',
  'Philippines',
]

const CRT_COUNTRIES = [...BASE_COUNTRIES, 'Unknown']

const COUNTRIES_BY_TEMPLATE: Record<TemplateType, string[]> = {
  cmrt: BASE_COUNTRIES,
  emrt: BASE_COUNTRIES,
  crt: CRT_COUNTRIES,
  amrt: BASE_COUNTRIES,
}

/**
 * 导出接口类型：CountryOption。
 */
export interface CountryOption {
  value: string
  label: string
}

/**
 * 导出函数：getCountryOptions。
 */
export function getCountryOptions(templateType: TemplateType): CountryOption[] {
  const list = COUNTRIES_BY_TEMPLATE[templateType] ?? BASE_COUNTRIES
  return list.map((value) => ({ value, label: value }))
}
