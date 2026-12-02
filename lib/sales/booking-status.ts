// lib/sales/booking-status.ts — which bookings count as sales, everywhere (Home, Projects, Bookings & holds, Analytics):
// one definition so every screen shows the same number (20260120). Drafts and cancelled bookings never count.
export const LIVE_BOOKING_STATUSES = ['confirmed', 'agreement_signed', 'registered'] as const
export type LiveBookingStatus = (typeof LIVE_BOOKING_STATUSES)[number]
export const isLiveBooking = (status: string | null | undefined) => (LIVE_BOOKING_STATUSES as readonly string[]).includes(status ?? '')
