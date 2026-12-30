import { z } from 'zod/v4'

/** Battery SC List 的 A–N 列按工作簿顺序排列，同时对应 GPM BatteryListItem。 */
export const BATTERY_FIELDS = [
  'stage', 'materials', 'facilityName', 'facilityIdentification', 'identificationSource',
  'country', 'street', 'city', 'province', 'contactName', 'contactEmail',
  'associatedSmelters', 'proposedNextSteps', 'comments',
] as const

export type BatteryField = typeof BATTERY_FIELDS[number]

export const batteryRowSchema = z.object({
  id: z.string(),
  stage: z.string(),
  materials: z.string(),
  facilityName: z.string(),
  facilityIdentification: z.string(),
  identificationSource: z.string(),
  country: z.string(),
  street: z.string(),
  city: z.string(),
  province: z.string(),
  contactName: z.string(),
  contactEmail: z.string(),
  associatedSmelters: z.string(),
  proposedNextSteps: z.string(),
  comments: z.string(),
})

export type BatteryRow = z.infer<typeof batteryRowSchema>
