import { normalizeMineCountry, normalizeSmelterCountry } from '@core/data/countries'
import type { SmelterRow } from '@core/types/tableRows'

import { reconcileMineSmelters } from './mineCascade'
import { clearChangedSmelterLookups } from './smelterCascade'
import type { TemplateActionContext, TemplateStoreActions } from './templateStoreTypes'

function setSmelters(context: TemplateActionContext, rows: SmelterRow[]) {
  const { set, get, versionDef, scheduleValidation } = context
  if (get().readOnly) return
  set((state) => {
    const nextRows = clearChangedSmelterLookups({
      previousRows: state.smelterList,
      rows: versionDef.smelterList.fixedCountries ? rows.map(normalizeSmelterCountry) : rows,
      hasLookup: versionDef.smelterList.hasLookup,
    })
    if (versionDef.mineList.available) {
      state.mineList = reconcileMineSmelters({
        rows: state.mineList, previousSmelters: state.smelterList, nextSmelters: nextRows,
        smelterNameMode: versionDef.mineList.smelterNameMode,
      })
    }
    state.smelterList = nextRows
    state.isDirty = true
  })
  scheduleValidation()
}

export function createListActions(context: TemplateActionContext): Pick<
  TemplateStoreActions, 'setMineralsScope' | 'setSmelterList' | 'setMineList' | 'setProductList' | 'setBatteryList'
> {
  const { set, get, scheduleValidation } = context
  return {
    setMineralsScope: (rows) => {
      if (get().readOnly) return
      set({ mineralsScope: rows, isDirty: true })
      scheduleValidation()
    },
    setSmelterList: (rows) => setSmelters(context, rows),
    setMineList: (rows) => {
      if (get().readOnly) return
      set({ mineList: context.versionDef.mineList.fixedCountries ? rows.map(normalizeMineCountry) : rows, isDirty: true })
      scheduleValidation()
    },
    setBatteryList: (rows) => {
      if (get().readOnly || !context.versionDef.hasBatteryList) return
      set({ batteryList: rows, isDirty: true })
      scheduleValidation()
    },
    setProductList: (rows) => {
      if (get().readOnly) return
      set({ productList: rows, isDirty: true })
      scheduleValidation()
    },
  }
}
