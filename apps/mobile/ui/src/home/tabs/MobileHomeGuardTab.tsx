import { useCallback, useEffect, useState } from 'react'
import { Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { ShieldAlert, ShieldCheck } from 'lucide-react-native'
import { WorkbenchCapabilityPolicy } from '@mobile-core/domain/workbenches/WorkbenchModels'
import { createCustosSovereignServices } from '../../transport/custos/custos-sovereign-guard'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { radii, spacing, typography } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import { MobileHomeTabHeader } from './MobileHomeTabHeader'

type PendingHook = {
  request_id: string
  tool_name: string
  tool_input?: unknown
  cwd?: string
  session_id?: string
}
type OutboxItem = {
  id: string
  title?: string
  summary?: string
  recipient?: string
  target?: string
  payload_summary?: string
  status?: string
}
type MemoryProp = {
  proposal_id?: string
  id?: string
  subject?: string
  predicate?: string
  object?: string
  key?: string
  content?: string
}
type PersonaTriageItem = {
  id: string
  persona_id: string
  bucket: string
  kind: string
  title: string
  summary: string
  ask_questions?: Array<{
    question: string
    options?: Array<{ id?: string; label: string }>
  }>
}

export function MobileHomeGuardTab(props: {
  client: RpcClient | null
  hostName: string | null
  bottomInset: number
}) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const [hooks, setHooks] = useState<PendingHook[]>([])
  const [outbox, setOutbox] = useState<OutboxItem[]>([])
  const [proposals, setProposals] = useState<MemoryProp[]>([])
  const [personaItems, setPersonaItems] = useState<PersonaTriageItem[]>([])
  const [experimentCount, setExperimentCount] = useState<number>(0)
  const [refreshing, setRefreshing] = useState(false)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!props.client) return
    setRefreshing(true)
    try {
      const [hRes, oRes, mRes, eRes, pRes] = await Promise.all([
        props.client.sendRequest('v1.hooks.permission.pending', {}),
        props.client.sendRequest('v1.assistant.outbox.list', {}),
        props.client.sendRequest('v1.memory.proposals.list', {}),
        props.client.sendRequest('v1.experiment.list', {}),
        props.client.sendRequest('v1.personas.items.list', { bucket: 'needs_you' }),
      ])
      if (hRes.ok && Array.isArray(hRes.result)) setHooks(hRes.result as PendingHook[])
      if (oRes.ok && Array.isArray(oRes.result)) {
        const pendingOnly = (oRes.result as OutboxItem[]).filter(
          (o) => !o.status || o.status === 'pending_approval' || o.status === 'pending'
        )
        setOutbox(pendingOnly)
      }
      if (mRes.ok) {
        const raw = mRes.result as { proposals?: MemoryProp[] } | MemoryProp[]
        const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.proposals) ? raw.proposals : []
        setProposals(arr)
      }
      if (eRes.ok) {
        const raw = eRes.result as { attempts?: unknown[] } | unknown[]
        const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.attempts) ? raw.attempts : []
        setExperimentCount(arr.length)
      }
      if (pRes.ok) {
        const raw = pRes.result as { items?: PersonaTriageItem[] } | PersonaTriageItem[]
        const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : []
        setPersonaItems(arr.filter((i) => i.bucket === 'needs_you'))
      }
    } finally {
      setRefreshing(false)
    }
  }, [props.client])

  useEffect(() => {
    void refresh()
    if (!props.client) return
    return props.client.subscribe('events.global', {}, () => {
      void refresh()
    })
  }, [props.client, refresh])

  const triggerKillSwitch = () => {
    if (!props.client) {
      Alert.alert('No host connected', 'Pair or connect to your Custos host first.')
      return
    }
    const run = () => {
      const svc = createCustosSovereignServices(props.client!)
      void svc.deck
        .triggerQuantKillSwitch('default', 'mobile-guard')
        .then(() => setStatusMsg('Quant Kill-Switch activated'))
        .catch((e: unknown) => {
          const msg = e instanceof Error ? e.message : String(e)
          setStatusMsg(
            WorkbenchCapabilityPolicy.isPackDisabledError(msg)
              ? 'Quant workbench disabled on this daemon'
              : msg
          )
        })
    }
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm('Quant Emergency Kill-Switch: Immediately halt all live trading orders?')) {
        run()
      }
      return
    }
    Alert.alert('Quant Emergency Kill-Switch', 'Immediately halt all live trading orders?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'HALT ALL', style: 'destructive', onPress: run },
    ])
  }

  const resolveHook = (requestId: string, allow: boolean) => {
    if (!props.client) return
    void props.client
      .sendRequest('v1.hooks.permission.resolve', { request_id: requestId, allow })
      .then((res) => {
        if (!res.ok) throw new Error(res.error.message)
        setHooks((prev) => prev.filter((h) => h.request_id !== requestId))
        setStatusMsg(allow ? `Approved ${requestId}` : `Denied ${requestId}`)
      })
      .catch((e: unknown) => setStatusMsg(e instanceof Error ? e.message : String(e)))
  }

  const approveOutbox = (id: string) => {
    if (!props.client) return
    void props.client
      .sendRequest('v1.assistant.outbox.approve', { id })
      .then((res) => {
        if (!res.ok) throw new Error(res.error.message)
        return props.client!.sendRequest('v1.assistant.outbox.dispatch', { id })
      })
      .then((res) => {
        if (!res.ok) throw new Error(res.error.message)
        setOutbox((prev) => prev.filter((o) => o.id !== id))
        setStatusMsg(`Approved & dispatched outbox ${id}`)
      })
      .catch((e: unknown) => setStatusMsg(e instanceof Error ? e.message : String(e)))
  }

  const rejectOutbox = (id: string) => {
    if (!props.client) return
    void props.client
      .sendRequest('v1.assistant.outbox.reject', { id, reason: 'Rejected from Mobile Guard' })
      .then((res) => {
        if (!res.ok) throw new Error(res.error.message)
        setOutbox((prev) => prev.filter((o) => o.id !== id))
        setStatusMsg(`Rejected outbox ${id}`)
      })
      .catch((e: unknown) => setStatusMsg(e instanceof Error ? e.message : String(e)))
  }

  const resolvePersonaItem = (
    itemId: string,
    decision: 'accept' | 'dismiss' | 'answer',
    selectedOptions: string[] = []
  ) => {
    if (!props.client) return
    void props.client
      .sendRequest('v1.personas.items.resolve', {
        item_id: itemId,
        decision,
        selected_options: selectedOptions,
      })
      .then((res) => {
        if (!res.ok) throw new Error(res.error.message)
        setPersonaItems((prev) => prev.filter((i) => i.id !== itemId))
        setStatusMsg(`Resolved bot item ${itemId}`)
      })
      .catch((e: unknown) => setStatusMsg(e instanceof Error ? e.message : String(e)))
  }

  const resolveMemory = (id: string, accept: boolean) => {
    if (!props.client) return
    void props.client
      .sendRequest('v1.memory.proposals.resolve', { proposal_id: id, accept })
      .then((res) => {
        if (!res.ok) throw new Error(res.error.message)
        setProposals((prev) => prev.filter((m) => (m.proposal_id ?? m.id) !== id))
        setStatusMsg(accept ? `Accepted memory ${id}` : `Rejected memory ${id}`)
      })
      .catch((e: unknown) => setStatusMsg(e instanceof Error ? e.message : String(e)))
  }

  return (
    <>
      <MobileHomeTabHeader title="Sovereign Guard" />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: props.bottomInset }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.textSecondary}
          />
        }
      >
        <View style={styles.card}>
          <View style={styles.row}>
            <ShieldCheck size={18} color={colors.statusGreen} />
            <Text style={styles.cardTitle}>
              {props.hostName ? `Connected: ${props.hostName}` : 'No host connected'}
            </Text>
          </View>
          <Text style={styles.muted}>Research GPU Experiments observed: {experimentCount}</Text>
          {statusMsg ? <Text style={styles.statusText}>{statusMsg}</Text> : null}
        </View>

        <Pressable style={styles.killBtn} onPress={triggerKillSwitch}>
          <ShieldAlert size={18} color="#fff" />
          <Text style={styles.killBtnText}>QUANT EMERGENCY KILL-SWITCH</Text>
        </Pressable>

        <Text style={styles.sectionTitle}>Coding · Held Permission Hooks ({hooks.length})</Text>
        {hooks.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.muted}>No pending tool permission hooks.</Text>
          </View>
        ) : (
          hooks.map((h) => {
            const inputPreview =
              typeof h.tool_input === 'string'
                ? h.tool_input
                : h.tool_input != null
                  ? JSON.stringify(h.tool_input)
                  : ''
            return (
              <View key={h.request_id} style={styles.card}>
                <Text style={styles.cardTitle}>{h.tool_name}</Text>
                <Text style={styles.muted}>
                  {[h.cwd, inputPreview || h.session_id || h.request_id].filter(Boolean).join(' · ')}
                </Text>
                <View style={styles.actions}>
                  <Pressable style={[styles.actionBtn, styles.allowBtn]} onPress={() => resolveHook(h.request_id, true)}>
                    <Text style={styles.actionText}>Allow</Text>
                  </Pressable>
                  <Pressable style={[styles.actionBtn, styles.denyBtn]} onPress={() => resolveHook(h.request_id, false)}>
                    <Text style={styles.actionText}>Deny</Text>
                  </Pressable>
                </View>
              </View>
            )
          })
        )}

        <Text style={styles.sectionTitle}>Bots · Needs You ({personaItems.length})</Text>
        {personaItems.length === 0 ? (
          <View style={styles.card}><Text style={styles.muted}>No pending bot triage items.</Text></View>
        ) : (
          personaItems.map((item) => (
            <View key={item.id} style={styles.card}>
              <Text style={styles.cardTitle}>@{item.persona_id} · {item.title}</Text>
              <Text style={styles.muted}>{item.summary}</Text>
              {item.ask_questions?.length ? (
                <View style={styles.actions}>
                  {(item.ask_questions[0]?.options ?? []).map((opt) => (
                    <Pressable
                      key={opt.id ?? opt.label}
                      style={[styles.actionBtn, styles.allowBtn]}
                      onPress={() => resolvePersonaItem(item.id, 'answer', [opt.label])}
                    >
                      <Text style={styles.actionText}>{opt.label}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : (
                <View style={styles.actions}>
                  <Pressable style={[styles.actionBtn, styles.allowBtn]} onPress={() => resolvePersonaItem(item.id, 'accept')}>
                    <Text style={styles.actionText}>Approve</Text>
                  </Pressable>
                  <Pressable style={[styles.actionBtn, styles.denyBtn]} onPress={() => resolvePersonaItem(item.id, 'dismiss')}>
                    <Text style={styles.actionText}>Dismiss</Text>
                  </Pressable>
                </View>
              )}
            </View>
          ))
        )}

        <Text style={styles.sectionTitle}>Assistant · Outbox Approvals ({outbox.length})</Text>
        {outbox.length === 0 ? (
          <View style={styles.card}><Text style={styles.muted}>No pending outbox actions.</Text></View>
        ) : (
          outbox.map((o) => (
            <View key={o.id} style={styles.card}>
              <Text style={styles.cardTitle}>{o.title ?? o.summary ?? o.recipient ?? o.target ?? o.id}</Text>
              {o.payload_summary ? <Text style={styles.muted}>{o.payload_summary}</Text> : null}
              <View style={styles.actions}>
                <Pressable style={[styles.actionBtn, styles.allowBtn]} onPress={() => approveOutbox(o.id)}>
                  <Text style={styles.actionText}>Approve Dispatch</Text>
                </Pressable>
                <Pressable style={[styles.actionBtn, styles.denyBtn]} onPress={() => rejectOutbox(o.id)}>
                  <Text style={styles.actionText}>Reject</Text>
                </Pressable>
              </View>
            </View>
          ))
        )}

        <Text style={styles.sectionTitle}>Memory Proposals ({proposals.length})</Text>
        {proposals.length === 0 ? (
          <View style={styles.card}><Text style={styles.muted}>No pending memory proposals.</Text></View>
        ) : (
          proposals.map((m) => {
            const propId = m.proposal_id ?? m.id ?? ''
            const label =
              m.subject && m.predicate && m.object
                ? `${m.subject} ${m.predicate} ${m.object}`
                : (m.key ?? propId)
            return (
              <View key={propId} style={styles.card}>
                <Text style={styles.cardTitle}>{label}</Text>
                {m.content ? <Text style={styles.muted}>{m.content}</Text> : null}
                <View style={styles.actions}>
                  <Pressable style={[styles.actionBtn, styles.allowBtn]} onPress={() => resolveMemory(propId, true)}>
                    <Text style={styles.actionText}>Accept</Text>
                  </Pressable>
                  <Pressable style={[styles.actionBtn, styles.denyBtn]} onPress={() => resolveMemory(propId, false)}>
                    <Text style={styles.actionText}>Reject</Text>
                  </Pressable>
                </View>
              </View>
            )
          })
        )}
      </ScrollView>
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  content: { padding: spacing.lg, gap: spacing.md },
  card: {
    backgroundColor: colors.bgPanel,
    borderRadius: radii.surface,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardTitle: { fontSize: typography.bodySize, fontWeight: '600', color: colors.textPrimary },
  muted: { fontSize: typography.metaSize, color: colors.textMuted },
  statusText: { fontSize: typography.metaSize, color: colors.statusGreen },
  sectionTitle: { fontSize: typography.metaSize, fontWeight: '700', color: colors.textMuted, marginTop: spacing.sm },
  killBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: '#dc2626',
    borderRadius: radii.surface,
    paddingVertical: spacing.md,
  },
  killBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  actionBtn: { flex: 1, paddingVertical: spacing.sm, borderRadius: radii.control, alignItems: 'center' },
  allowBtn: { backgroundColor: '#059669' },
  denyBtn: { backgroundColor: '#dc2626' },
  actionText: { color: '#fff', fontWeight: '600', fontSize: 13 },
}))
