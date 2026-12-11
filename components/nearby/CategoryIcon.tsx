// components/nearby/CategoryIcon.tsx — one icon per place category (lucide, never emoji), shared by the team panel and the
// public drawer.
import { Hospital, GraduationCap, Trees, TrainFront, ShoppingBag, MapPin } from 'lucide-react'
import type { LandmarkCategory } from '@/lib/nearby'

const ICONS = { hospital: Hospital, school: GraduationCap, park: Trees, transit: TrainFront, shopping: ShoppingBag, landmark: MapPin } as const

export function CategoryIcon({ category, className = 'size-4' }: { category: LandmarkCategory; className?: string }) {
  const Icon = ICONS[category] ?? MapPin
  return <Icon aria-hidden className={className} />
}
