// lib/attendance/payroll.ts — payroll configuration (org_settings.payroll) and the export adapters.
// An adapter turns approved attendance rows into a file for one payroll product. Native REST connectors later plug
// in beside the CSV adapters through the same `PayrollAdapter` shape.
import type { SyncStatus } from './index'

export type PayrollProvider = 'none' | 'keka' | 'zoho_people'

export interface PayrollConfig {
  provider: PayrollProvider
  /** Send signed `attendance.approved` / `attendance.reverted` events to the workspace's webhook subscriptions. */
  webhookEnabled: boolean
  /** How the payroll file identifies the person. */
  employeeIdField: 'email' | 'phone'
  /** Spreadsheet timezone for the exported dates and times. */
  timezone: string
}

export const DEFAULT_PAYROLL: PayrollConfig = { provider: 'none', webhookEnabled: true, employeeIdField: 'email', timezone: 'Asia/Kolkata' }

export function normalizePayroll(raw: unknown): PayrollConfig {
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const provider: PayrollProvider = o.provider === 'keka' || o.provider === 'zoho_people' ? o.provider : 'none'
  const tz = typeof o.timezone === 'string' && isTimezone(o.timezone) ? o.timezone : DEFAULT_PAYROLL.timezone
  return { provider, webhookEnabled: o.webhookEnabled !== false, employeeIdField: o.employeeIdField === 'phone' ? 'phone' : 'email', timezone: tz }
}

export function isTimezone(tz: string): boolean {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true } catch { return false }
}

export interface ExportRow {
  id: string
  employeeName: string
  employeeEmail: string | null
  employeePhone: string | null
  projectName: string
  checkInAt: string
  checkOutAt: string | null
  workNote: string | null
  geoStatus: string
  distanceM: number | null
  reviewedBy: string | null
  syncStatus: SyncStatus
}

export interface PayrollAdapter {
  id: PayrollProvider
  label: string
  headers: string[]
  toRow(r: ExportRow, cfg: PayrollConfig): string[]
}

function parts(iso: string, tz: string) {
  const d = new Date(iso)
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const m = Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value]))
  return { date: `${m.year}-${m.month}-${m.day}`, time: `${m.hour}:${m.minute}`, dmy: `${m.day}/${m.month}/${m.year}` }
}

const who = (r: ExportRow, cfg: PayrollConfig) => (cfg.employeeIdField === 'phone' ? r.employeePhone ?? r.employeeEmail ?? '' : r.employeeEmail ?? r.employeePhone ?? '')

export const KEKA: PayrollAdapter = {
  id: 'keka', label: 'Keka',
  headers: ['Employee Number', 'Employee Name', 'Date', 'In Time', 'Out Time', 'Location', 'Remarks', 'Record ID'],
  toRow: (r, cfg) => {
    const i = parts(r.checkInAt, cfg.timezone), o = r.checkOutAt ? parts(r.checkOutAt, cfg.timezone) : null
    return [who(r, cfg), r.employeeName, i.dmy, i.time, o?.time ?? '', r.projectName, r.workNote ?? '', r.id]
  },
}

export const ZOHO_PEOPLE: PayrollAdapter = {
  id: 'zoho_people', label: 'Zoho People',
  headers: ['Employee ID', 'Employee Name', 'Check-in', 'Check-out', 'Work Location', 'Notes', 'Reference'],
  toRow: (r, cfg) => {
    const i = parts(r.checkInAt, cfg.timezone), o = r.checkOutAt ? parts(r.checkOutAt, cfg.timezone) : null
    return [who(r, cfg), r.employeeName, `${i.date} ${i.time}`, o ? `${o.date} ${o.time}` : '', r.projectName, r.workNote ?? '', r.id]
  },
}

export const ADAPTERS: Record<Exclude<PayrollProvider, 'none'>, PayrollAdapter> = { keka: KEKA, zoho_people: ZOHO_PEOPLE }

/** A cell that a spreadsheet would run as a formula is prefixed so it stays text. */
export function safeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
}

export function toCsv(adapter: PayrollAdapter, rows: ExportRow[], cfg: PayrollConfig): string {
  const esc = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const lines = [adapter.headers, ...rows.map((r) => adapter.toRow(r, cfg).map(safeCell))]
  return '﻿' + lines.map((l) => l.map(esc).join(',')).join('\r\n') + '\r\n'
}

export function toMatrix(adapter: PayrollAdapter, rows: ExportRow[], cfg: PayrollConfig): string[][] {
  return [adapter.headers, ...rows.map((r) => adapter.toRow(r, cfg).map(safeCell))]
}
