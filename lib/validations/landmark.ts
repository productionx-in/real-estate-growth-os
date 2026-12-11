// lib/validations/landmark.ts — what the Nearby & Connectivity routes accept.
import { z } from 'zod'
import { LANDMARK_CATEGORIES } from '@/lib/nearby'

const name = z.string().trim().min(1, 'Give the place a name').max(120)
const category = z.enum(LANDMARK_CATEGORIES)
const lat = z.number().min(-90).max(90)
const lng = z.number().min(-180).max(180)
const minutes = z.number().int().min(0).max(1440).nullable()

export const LandmarkCreateSchema = z.object({ name, category, lat, lng, driveMinutes: minutes.optional(), isVisibleToClients: z.boolean().optional() })
export const LandmarkPatchSchema = z.object({
  name: name.optional(), category: category.optional(), lat: lat.optional(), lng: lng.optional(),
  driveMinutes: minutes.optional(), isVisibleToClients: z.boolean().optional(),
}).refine((v) => Object.keys(v).length > 0, 'Nothing to change')
export const LandmarkReorderSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(60) })
