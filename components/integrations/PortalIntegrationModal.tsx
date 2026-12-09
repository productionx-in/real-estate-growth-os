// components/integrations/PortalIntegrationModal.tsx
// Connect Indian property portals (99acres, MagicBricks, Housing.com): generate a real endpoint and key (the key is shown
// once, stored encrypted), send a real test lead, and hand the details to the portal account manager.
'use client'

import { useState } from 'react'
import { Button, Input, Select, Textarea } from '@/components/ui'
import { SetupHelp } from './SetupHelp'
import {
  X,
  Globe,
  ShieldCheck,
  Send,
  Copy,
  Check,
} from 'lucide-react'
import type { IntegrationConnectionRecord } from '@/lib/integrations/types'
import { ModalShell } from '@/components/ui/modal-shell'

interface ProjectOption {
  id: string
  name: string
  category: string
}

interface PortalIntegrationModalProps {
  isOpen: boolean
  onClose: () => void
  orgId?: string
  projects: ProjectOption[]
  existingConnections?: IntegrationConnectionRecord[]
  onConnectionCreated?: () => void
}

type PortalTab = '99acres' | 'magicbricks' | 'housing'

const PROVIDER = { '99acres': 'property_portal_99acres', magicbricks: 'property_portal_magicbricks', housing: 'property_portal_housing' } as const

export function PortalIntegrationModal({
  isOpen,
  onClose,
  orgId,
  projects,
  existingConnections = [],
  onConnectionCreated,
}: PortalIntegrationModalProps) {
  const [activePortal, setActivePortal] = useState<PortalTab>('99acres')
  const [isCopied, setIsCopied] = useState(false)
  // Keys exist in plaintext only here, right after generation; the server keeps them encrypted.
  const [created, setCreated] = useState<Partial<Record<PortalTab, { connectionId: string; key: string }>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Test console state
  const [testBuyerName, setTestBuyerName] = useState('Rajesh Kothapalli')
  const [testPhone, setTestPhone] = useState('9849012345')
  const [testEmail, setTestEmail] = useState('rajesh.k@gmail.com')
  const [testQuery, setTestQuery] = useState('Interested in 3 BHK high-rise flat. Need floor plans.')
  const [selectedProjectId, setSelectedProjectId] = useState<string>(projects[0]?.id || '')
  const [isTesting, setIsTesting] = useState(false)
  const [testResult, setTestResult] = useState<{
    success: boolean
    message: string
    leadId?: string
    status?: string
  } | null>(null)

  if (!isOpen) return null

  const portalConfigs = {
    '99acres': {
      title: '99acres lead delivery',
      subtitle: 'Info Edge India Ltd.',
      path: '/api/webhooks/portals/99acres',
      header: 'Authorization',
      scheme: 'Bearer ',
      sampleId: '99a_proj_skygardens_01',
      defaultBudget: '1.5 - 2.0 Cr',
    },
    magicbricks: {
      title: 'MagicBricks lead delivery',
      subtitle: 'Times Internet Ltd.',
      path: '/api/webhooks/portals/magicbricks',
      header: 'x-portal-api-key',
      scheme: '',
      sampleId: 'mb_proj_lakeview_02',
      defaultBudget: '₹1,50,00,000 - ₹2,00,00,000',
    },
    housing: {
      title: 'Housing.com lead delivery',
      subtitle: 'Elara Technologies / REA Group',
      path: '/api/webhooks/portals/housing',
      header: 'Authorization',
      scheme: 'Bearer ',
      sampleId: 'housing_proj_central_03',
      defaultBudget: '1.75 Cr',
    },
  }

  const currentConfig = portalConfigs[activePortal]
  const existing = existingConnections.find((c) => c.provider === PROVIDER[activePortal])
  const fresh = created[activePortal]
  const connectionId = fresh?.connectionId ?? existing?.id ?? null
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const endpoint = connectionId ? `${origin}${currentConfig.path}/${connectionId}` : null
  const headerLine = fresh ? `${currentConfig.header}: ${currentConfig.scheme}${fresh.key}` : `${currentConfig.header}: ${currentConfig.scheme}<your key>`

  const handleCopyEndpoint = () => {
    if (!endpoint) return
    navigator.clipboard.writeText(endpoint)
    setIsCopied(true)
    setTimeout(() => setIsCopied(false), 2000)
  }

  // Creates the connection if there is none, then issues a key (a new key replaces the old one after a short grace period).
  const handleGenerate = async () => {
    if (!orgId) return
    setBusy(true); setError(null); setTestResult(null)
    try {
      let id = existing?.id ?? null
      if (!id) {
        const res = await fetch('/api/integrations/connections', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            orgId, provider: PROVIDER[activePortal], name: currentConfig.title.replace(' lead delivery', ''),
            metadata: { portal_name: activePortal === '99acres' ? '99acres' : activePortal === 'magicbricks' ? 'MagicBricks' : 'Housing.com', default_project_id: selectedProjectId || null },
            ...(selectedProjectId ? { initialMappings: [{ projectId: selectedProjectId, externalIdentifierType: 'account_default', externalIdentifierValue: 'default', description: 'Default project for this portal' }] } : {}),
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.connection?.id) throw new Error(data.error || 'Could not create the portal connection.')
        id = data.connection.id as string
      }
      const keyRes = await fetch(`/api/integrations/connections/${id}/webhook-secret`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
      const keyData = await keyRes.json().catch(() => ({}))
      if (!keyRes.ok || !keyData.secret) throw new Error(keyData.error || 'Could not generate a key.')
      setCreated((c) => ({ ...c, [activePortal]: { connectionId: id as string, key: keyData.secret as string } }))
      onConnectionCreated?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally { setBusy(false) }
  }

  const buildTestPayload = () => {
    const phone = testPhone.replace(/\D/g, '')
    if (activePortal === '99acres') return { lead_id: `RE-TEST-${Date.now()}`, buyer_name: testBuyerName, buyer_phone: phone, buyer_email: testEmail, query: testQuery }
    if (activePortal === 'magicbricks') return { id: `RE-TEST-${Date.now()}`, name: testBuyerName, mobile: phone, email: testEmail, requirement: testQuery }
    return { lead_id: `RE-TEST-${Date.now()}`, user_name: testBuyerName, user_phone: phone, user_email: testEmail, message: testQuery }
  }

  // A real POST to the endpoint with the key, exactly as the portal will do. It creates a real lead marked as a test.
  const handleRunTest = async () => {
    if (!endpoint || !fresh) return
    setIsTesting(true); setTestResult(null)
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [currentConfig.header]: `${currentConfig.scheme}${fresh.key}` },
        body: JSON.stringify(buildTestPayload()),
      })
      const data = await res.json().catch(() => ({}))
      const processed = res.ok && data.status !== 'failed'
      setTestResult(processed
        ? { success: true, message: data.isDuplicate ? 'The endpoint accepted the request; this test enquiry already existed.' : 'The endpoint accepted the test enquiry and saved it as a lead.', leadId: data.leadId ?? undefined, status: data.status }
        : { success: false, message: data.error || (res.ok ? 'The endpoint received the test but could not save it as a lead. Check that a project is mapped.' : `The endpoint answered ${res.status}.`) })
    } catch {
      setTestResult({ success: false, message: 'Could not reach the endpoint. Check your connection and try again.' })
    } finally { setIsTesting(false) }
  }

  const instructions = [
    `Please deliver ${currentConfig.title.replace(' lead delivery', '')} leads to RE (by Production X).`,
    endpoint ? `Method: POST (JSON)\nEndpoint: ${endpoint}\n${fresh ? `${headerLine}` : `${currentConfig.header}: ${currentConfig.scheme}<the key we share with you separately>`}` : 'We will send the endpoint and key once generated.',
    `Fields: name, phone, email, project id and message (the portal's usual lead fields).`,
    `Support: re@productionx.in`,
  ].join('\n\n')

  return (
    <ModalShell onClose={onClose} label="Connect a property portal" size="lg" className="flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-default bg-surface-muted/50">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-brand-light text-brand flex items-center justify-center shadow-2xs">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-foreground">Property Portal Integrations</h3>
              <p className="text-xs text-subtle">99acres, MagicBricks &amp; Housing.com lead delivery</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-subtle hover:text-muted rounded-lg hover:bg-surface-hover transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Portal Selector Tabs */}
        <div className="flex border-b border-default bg-surface-muted/30 px-5 pt-3 space-x-2">
          {(['99acres', 'magicbricks', 'housing'] as PortalTab[]).map((tab) => (
            <button
              key={tab}
              onClick={() => {
                setActivePortal(tab)
                setTestResult(null)
              }}
              className={`px-4 py-2 text-xs font-semibold rounded-t-xl transition border-t border-x ${
                activePortal === tab
                  ? 'bg-surface text-brand border-default border-b-white -mb-px shadow-2xs'
                  : 'bg-transparent text-subtle border-transparent hover:text-foreground'
              }`}
            >
              {tab === '99acres' ? '99acres' : tab === 'magicbricks' ? 'MagicBricks' : 'Housing.com'}
            </button>
          ))}
        </div>

        {/* Body Content */}
        <div className="p-6 overflow-y-auto space-y-6 text-sm">
          {/* Overview Info */}
          <div className="bg-brand-light/60 border border-brand/30 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-brand">{currentConfig.title}</h4>
              <span className="text-[11px] font-medium bg-brand-light text-brand px-2 py-0.5 rounded-full">
                {currentConfig.subtitle}
              </span>
            </div>
            <p className="text-xs text-brand leading-relaxed">
              Real-time webhook and API lead push receiver. Inbound leads are normalized into the central CRM, mapped to projects via Portal Project ID or Account Default, and deduplicated.
            </p>
          </div>

          {/* Endpoint and key */}
          <div className="space-y-3">
            <h4 className="font-semibold text-foreground text-xs uppercase tracking-wider">Your delivery endpoint</h4>
            {endpoint ? (
              <>
                <div className="flex items-center space-x-2">
                  <Input readOnly aria-label="Delivery endpoint" value={endpoint} className="flex-1 font-mono text-muted" />
                  <Button type="button" variant="secondary" size="sm" onClick={handleCopyEndpoint}>
                    {isCopied ? <Check className="w-3.5 h-3.5 text-success" aria-hidden /> : <Copy className="w-3.5 h-3.5" aria-hidden />}
                    {isCopied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
                {fresh ? (
                  <div className="rounded-xl border border-warning/30 bg-warning-bg p-3 text-xs space-y-2">
                    <p className="font-semibold text-warning">Copy your key now. It is shown only once.</p>
                    <div className="flex items-center gap-2">
                      <Input readOnly aria-label="Portal key" value={`${currentConfig.scheme}${fresh.key}`} className="flex-1 font-mono" />
                      <Button type="button" variant="secondary" size="sm" onClick={() => navigator.clipboard.writeText(fresh.key)}>Copy key</Button>
                    </div>
                    <p className="text-muted">Send it as the <span className="font-mono">{currentConfig.header}</span> header{currentConfig.scheme ? ` (${currentConfig.scheme.trim()} token)` : ''}.</p>
                  </div>
                ) : (
                  <p className="text-xs text-muted">
                    A key is already set for this portal; for security it can’t be shown again. Generate a new one to replace it (the old key keeps working for 15 minutes).
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs text-muted">Generate an endpoint and key for {currentConfig.title.replace(' lead delivery', '')}, then give them to the portal.</p>
            )}
            <Button type="button" onClick={handleGenerate} disabled={busy || !orgId} loading={busy}>
              {existing || fresh ? 'Generate a new key' : 'Generate Portal Endpoint & Key'}
            </Button>
            {error && <p role="alert" className="text-xs text-danger">{error}</p>}
            <SetupHelp orgId={orgId ?? ''} topic={`${currentConfig.title.replace(' lead delivery', '')} portal leads`} audience="Portal AM" instructions={instructions} />
          </div>

          {/* Project Mapping Reference */}
          <div className="space-y-3 pt-3 border-t border-default">
            <h4 className="font-semibold text-foreground text-xs uppercase tracking-wider">
              Project Identifier Mapping
            </h4>
            <div className="bg-surface-muted rounded-xl p-3 space-y-2 border border-default text-xs">
              <div className="flex justify-between items-center">
                <span className="text-muted">Example portal project ID:</span>
                <span className="font-mono font-medium text-foreground">{currentConfig.sampleId}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted">Leads go to RE project:</span>
                <Select
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </div>

          {/* Live Inbound Test Console */}
          <div className="space-y-3 pt-3 border-t border-default">
            <h4 className="font-semibold text-foreground text-xs uppercase tracking-wider flex items-center space-x-1.5">
              <span>Send a test enquiry</span>
            </h4>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-medium text-subtle">Buyer Name</label>
                <Input
                  type="text"
                  value={testBuyerName}
                  onChange={(e) => setTestBuyerName(e.target.value)}
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-subtle">Buyer Phone</label>
                <Input
                  type="text"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] font-medium text-subtle">Buyer Email</label>
              <Input
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-subtle">Enquiry Query / Message</label>
              <Textarea
                rows={2}
                value={testQuery}
                onChange={(e) => setTestQuery(e.target.value)}
              />
            </div>

            <Button type="button" className="w-full" onClick={handleRunTest} disabled={isTesting || !fresh} loading={isTesting}>
              <Send className="w-3.5 h-3.5" aria-hidden />
              {isTesting ? 'Sending…' : `Send test to ${currentConfig.title.replace(' lead delivery', '')} endpoint`}
            </Button>
            <p className="text-[11px] text-subtle">
              {fresh ? 'This sends a real POST to your endpoint and saves a real lead (with a RE-TEST id) that you can delete from Leads.' : 'Generate a key above to enable the test: it uses the key exactly as the portal will.'}
            </p>

            {testResult && (
              <div role="status" className={`rounded-xl border p-3 text-xs space-y-1 ${testResult.success ? 'bg-success-bg border-success/30 text-success' : 'bg-danger-bg border-danger/30 text-danger'}`}>
                <p className="font-semibold">{testResult.success ? 'Test accepted' : 'Test failed'}</p>
                <p>{testResult.message}</p>
                {testResult.leadId && <p className="text-[11px] font-mono">Lead ID: {testResult.leadId}</p>}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-default bg-surface-muted/50 flex justify-between items-center text-xs">
          <div className="flex items-center space-x-1 text-subtle">
            <ShieldCheck className="w-4 h-4 text-success" />
            <span>Keys are stored encrypted &bull; Tenant isolated</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-surface-hover hover:bg-strong text-foreground rounded-xl font-medium transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </ModalShell>
  )
}
