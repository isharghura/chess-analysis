import {
  Ban,
  CalendarDays,
  Clock,
  Crown,
  DoorOpen,
  Flag,
  Hand,
  Handshake,
  Hash,
  Hourglass,
  Rabbit,
  Repeat,
  Scale,
  Timer,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type { TimeClass } from '../db/db'

export const TIME_CLASS_ICON: Record<TimeClass, LucideIcon> = {
  bullet: Rabbit,
  blitz: Zap,
  rapid: Timer,
  classical: Hourglass,
  daily: CalendarDays,
  unknown: Clock,
}

const TERMINATION_ICON: Record<string, LucideIcon> = {
  checkmate: Crown,
  resignation: Flag,
  time: Clock,
  abandoned: DoorOpen,
  agreement: Handshake,
  repetition: Repeat,
  stalemate: Ban,
  'insufficient material': Scale,
  'time vs insufficient material': Scale,
  '50-move rule': Hash,
}
export const terminationIcon = (t: string): LucideIcon => TERMINATION_ICON[t] ?? Hand
