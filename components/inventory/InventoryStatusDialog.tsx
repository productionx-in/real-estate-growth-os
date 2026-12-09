'use client'
// components/inventory/InventoryStatusDialog.tsx
import { useStatusLabels } from '@/components/settings/WorkspacePrefs'
import { Input, Textarea } from '@/components/ui'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { X, Loader2, AlertCircle, ArrowRight } from 'lucide-react'
import {
  ALLOWED_STATUS_TRANSITIONS,
  type InventoryStatus,
  type InventoryItem,
} from '@/types/inventory'
import { InventoryStatusBadge } from './InventoryStatusBadge'
import { ModalShell } from '@/components/ui/modal-shell'

interface InventoryStatusDialogProps {
  item: InventoryItem
  onClose: () => void
  onSuccess?: () => void
}

export function InventoryStatusDialog({
  item,
  onClose,
  onSuccess,
}: InventoryStatusDialogProps) {
  const statusLabels = useStatusLabels()
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [selectedStatus, setSelectedStatus] = useState<InventoryStatus | null>(null)
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Booking: a unit marked Booked becomes a real booking (buyer + token), so Sales, Home and Analytics agree; a hold is a
  // record for a buyer with its expiry. Neither is a bare status change (20260120).
  const booking = selectedStatus === 'booked'
  const holding = selectedStatus === 'on_hold'
  const needsBuyer = booking || holding
  const [tokenRef, setTokenRef] = useState('')
  const [buyerQuery, setBuyerQuery] = useState('')
  const [buyers, setBuyers] = useState<{ id: string; name: string; phone: string | null }[]>([])
  const [buyer, setBuyer] = useState<{ id: string; name: string } | null>(null)
  const [token, setToken] = useState('')
  async function findBuyers(q: string) {
    setBuyerQuery(q); setBuyer(null)
    if (q.trim().length < 2) { setBuyers([]); return }
    const res = await fetch(`/api/search?orgId=${item.org_id}&q=${encodeURIComponent(q.trim())}`).catch(() => null)
    const data = res?.ok ? await res.json() : null
    setBuyers((data?.leads ?? []).slice(0, 6))
  }

  const allowedNext = ALLOWED_STATUS_TRANSITIONS[item.status] || []

  async function handleConfirm() {
    if (!selectedStatus) {
      setError('Please choose a new status.')
      return
    }
    if (!reason.trim()) {
      setError('Reason is mandatory for status change audit tracking.')
      return
    }

    if (needsBuyer && !buyer) { setError(booking ? 'Choose the buyer (lead) this unit is booked for.' : 'Choose the buyer (lead) this unit is held for.'); return }
    if (booking && !(Number(token) >= 0 && token.trim() !== '')) { setError('Enter the token amount received (0 if none yet).'); return }
    setError(null)

    if (booking) {
      startTransition(async () => {
        try {
          const response = await fetch('/api/sales/bookings', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orgId: item.org_id, projectId: item.project_id, inventoryId: item.id, leadId: buyer!.id,
              basePrice: Number(item.total_price ?? 0), bookingAmountReceived: Number(token), tokenReference: tokenRef.trim() || undefined, remarks: reason.trim() }),
          })
          const data = await response.json().catch(() => ({}))
          if (!response.ok) { setError(data.error ?? 'The booking could not be saved.'); return }
          router.refresh(); onSuccess?.(); onClose()
        } catch { setError('Network error. The booking was not saved.') }
      })
      return
    }

    startTransition(async () => {
      try {
        const response = await fetch(`/api/inventory/${item.id}/status`, {
          method: 'POST',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            new_status: selectedStatus,
            reason: reason.trim(),
            note: note.trim() || undefined,
            ...(holding && buyer ? { lead_id: buyer.id } : {}),
          }),
        })

        const data = await response.json()
        if (!response.ok) {
          setError(data.error ?? 'Failed to update status')
          return
        }

        router.refresh()
        if (onSuccess) onSuccess()
        onClose()
      } catch {
        setError('Network error. Failed to update status.')
      }
    })
  }

  return (
    <>
      <ModalShell onClose={onClose} label="Change unit status" size="md" className="overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
            <div>
              <h2 className="text-[14px] font-semibold text-[var(--foreground)]">
                Update Inventory Status
              </h2>
              <p className="text-[12px] text-[var(--foreground-muted)] mt-0.5">
                Unit / Plot: <span className="font-semibold text-[var(--foreground)]">{item.unit_number}</span>
              </p>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="w-7 h-7 pointer-coarse:w-11 pointer-coarse:h-11 rounded-md flex items-center justify-center text-[var(--foreground-muted)] hover:bg-[var(--surface-hover)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-4">
            {error && (
              <div className="p-3 rounded-lg bg-[var(--danger-bg)] border border-danger/30 text-[12px] text-[var(--danger)] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Current status display */}
            <div>
              <label className="block text-[12px] font-medium text-[var(--foreground-muted)] mb-1">
                Current Status
              </label>
              <InventoryStatusBadge status={item.status} />
            </div>

            {/* Allowed transitions */}
            <div>
              <label className="block text-[12px] font-medium text-[var(--foreground)] mb-1.5">
                Select New Status <span className="text-[var(--danger)]">*</span>
              </label>

              {allowedNext.length > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  {allowedNext.map((st) => {
                    const isSelected = selectedStatus === st
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setSelectedStatus(st)}
                        className={`flex items-center justify-between p-2.5 rounded-lg border text-[13px] font-medium transition-all ${
                          isSelected
                            ? 'border-[var(--brand)] bg-[var(--brand-light)] text-[var(--brand)] ring-1 ring-ring'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-hover)]'
                        }`}
                      >
                        <span>{statusLabels[st as keyof typeof statusLabels]}</span>
                        <ArrowRight className="w-3.5 h-3.5 opacity-50" />
                      </button>
                    )
                  })}
                </div>
              ) : (
                <p className="text-[12px] text-[var(--foreground-subtle)] bg-[var(--surface-hover)] p-3 rounded-lg">
                  This unit has reached the terminal status of &apos;{statusLabels[item.status as keyof typeof statusLabels]}&apos;. No further standard transitions are allowed.
                </p>
              )}
            </div>

            {/* Leaving booked / on hold / blocked ends what holds the unit, atomically on the server (20260120). */}
            {selectedStatus && ['booked', 'on_hold', 'blocked'].includes(item.status) && !['booked', 'on_hold', 'blocked', 'sold'].includes(selectedStatus) && (
              <div role="note" className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-bg p-3 text-[12px] text-foreground">
                <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                <span>
                  {item.status === 'booked'
                    ? `Moving this unit to ${statusLabels[selectedStatus as keyof typeof statusLabels]} cancels its active booking. The booking stays in Sales as cancelled.`
                    : item.status === 'on_hold'
                      ? `Moving this unit to ${statusLabels[selectedStatus as keyof typeof statusLabels]} releases the hold for the buyer.`
                      : `Moving this unit to ${statusLabels[selectedStatus as keyof typeof statusLabels]} ends its blocking.`}
                </span>
              </div>
            )}

            {needsBuyer && (
              <div className="space-y-3 rounded-xl border border-brand/30 bg-brand-light/40 p-3">
                <p className="text-[12px] font-medium text-[var(--foreground)]">{booking ? 'Booking details — saved as a booking in Sales, Home and Analytics' : 'Hold details — the unit is held for this buyer and releases automatically when the hold time runs out'}</p>
                <div>
                  <label htmlFor="bookBuyer" className="mb-1 block text-[12px] font-medium">Buyer (lead) <span className="text-[var(--danger)]">*</span></label>
                  <Input id="bookBuyer" value={buyer ? buyer.name : buyerQuery} onChange={(e) => void findBuyers(e.target.value)} placeholder="Type a name or phone" autoComplete="off" />
                  {!buyer && buyers.length > 0 && (
                    <ul className="mt-1 max-h-44 overflow-y-auto rounded-lg border border-default bg-surface">
                      {buyers.map((b) => (
                        <li key={b.id}><button type="button" onClick={() => { setBuyer({ id: b.id, name: b.name }); setBuyers([]) }} className="flex min-h-11 w-full items-center justify-between px-3 text-left text-[13px] hover:bg-surface-hover">
                          <span className="font-medium">{b.name}</span><span className="text-[12px] text-muted">{b.phone ?? ''}</span>
                        </button></li>
                      ))}
                    </ul>
                  )}
                </div>
                {booking && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="bookToken" className="mb-1 block text-[12px] font-medium">Token received (₹) <span className="text-[var(--danger)]">*</span></label>
                      <Input id="bookToken" type="number" inputMode="numeric" min={0} value={token} onChange={(e) => setToken(e.target.value)} placeholder="e.g. 200000" />
                      {Number(token) > 0 && <p className="mt-1 text-[12px] text-muted">₹{Number(token).toLocaleString('en-IN')}</p>}
                    </div>
                    <div>
                      <label htmlFor="bookTokenRef" className="mb-1 block text-[12px] font-medium">Payment reference</label>
                      <Input id="bookTokenRef" value={tokenRef} maxLength={120} onChange={(e) => setTokenRef(e.target.value)} placeholder="UTR, cheque or receipt no." />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Mandatory Reason */}
            {allowedNext.length > 0 && (
              <>
                <div>
                  <label htmlFor="auditReason" className="block text-[12px] font-medium text-[var(--foreground)] mb-1">
                    Reason for Change <span className="text-[var(--danger)]">*</span>
                  </label>
                  <Input
                    id="auditReason"
                    type="text"
                    required
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g. Token advance received from buyer"
                    className="focus:ring-brand-light"
                  />
                  <p className="text-[11px] text-[var(--foreground-subtle)] mt-1">
                    This reason is recorded in the permanent immutable audit history.
                  </p>
                </div>

                <div>
                  <label htmlFor="statusNotes" className="block text-[12px] font-medium text-[var(--foreground-muted)] mb-1">
                    Additional Notes (Optional)
                  </label>
                  <Textarea
                    id="statusNotes"
                    rows={2}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Buyer details, banker info, cheque reference..."
                    className="focus:ring-brand-light resize-none"
                  />
                </div>
              </>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-[var(--border)] bg-[var(--surface-hover)]">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary px-4 py-2 text-[13px] font-medium text-[var(--foreground)] bg-[var(--surface)] border border-[var(--border)] rounded-md hover:bg-[var(--surface-hover)] transition-colors"
            >
              Cancel
            </button>
            {allowedNext.length > 0 && (
              <button
                type="button"
                onClick={handleConfirm}
                disabled={isPending || !selectedStatus || !reason.trim()}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-brand-foreground bg-[var(--brand)] rounded-md hover:bg-[var(--brand-hover)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isPending ? 'Updating...' : 'Confirm Status Change'}
              </button>
            )}
          </div>
        </ModalShell>
    </>
  )
}
