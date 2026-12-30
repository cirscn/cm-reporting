import type { EmrtVersionOverride } from '../base'

import { emrt_2_11_2 } from './2.11.2'

/** 3.0 沿用 2.11.2 的矿种、问卷选项与联动条件。 */
export const emrt_3_0: EmrtVersionOverride = {
  ...emrt_2_11_2,
  id: '3.0',
}
