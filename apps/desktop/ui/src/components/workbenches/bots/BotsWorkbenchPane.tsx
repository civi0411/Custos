import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import type { OrcaTabId } from '../workbenchResources';
import { BotEditor } from './BotEditor';
import { BotRoomChat } from './BotRoomChat';

interface PersistedBotPrompt {
  id: string;
  taskId?: string;
  prompt: string;
  topology?: string;
  status?: string;
  createdAt: string;
}

const PROMPT_STORAGE_KEY = 'custos.bots.prompts.v1';

function readPersistedPrompts(): Record<string, PersistedBotPrompt[]> {
  try {
    const raw = window.localStorage.getItem(PROMPT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writePersistedPrompts(map: Record<string, PersistedBotPrompt[]>) {
  try {
    window.localStorage.setItem(PROMPT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function BotsWorkbenchPane({
  targetUrl,
  onShowToast,
}: {
  targetUrl?: string;
  onShowToast?: (msg: string) => void;
  onOpenTab?: (type: OrcaTabId, title?: string, url?: string) => void;
}) {
  const { activeWorkspaceId, workspaces } = useAppContext();
  const [personas, setPersonas] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [roomMessages, setRoomMessages] = useState<any[]>([]);
  const [personaItems, setPersonaItems] = useState<any[]>([]);
  const [persistedPrompts, setPersistedPrompts] = useState<Record<string, PersistedBotPrompt[]>>(
    () => (typeof window !== 'undefined' ? readPersistedPrompts() : {})
  );

  const [selectedType, setSelectedType] = useState<'persona' | 'room'>('persona');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editingTarget, setEditingTarget] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPersonaTimeline = useCallback(async (personaId: string) => {
    try {
      const res = await daemonClient.personas.listPersonaItems(personaId, undefined, 40);
      setPersonaItems(res.items ?? []);
    } catch {
      setPersonaItems([]);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [pRes, rRes, tRes] = await Promise.all([
        daemonClient.personas.listPersonas(),
        daemonClient.personas.listPersonaRooms(),
        daemonClient.personas.listPersonaTemplates(),
      ]);
      const list = pRes.personas ?? [];
      setPersonas(list);
      setRooms(rRes.rooms ?? []);
      setTemplates(tRes.templates ?? []);
      setSelectedId((prev) => prev ?? list[0]?.id ?? null);
      setError(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    const onMutated = () => {
      void refreshAll();
      if (selectedType === 'persona' && selectedId) void loadPersonaTimeline(selectedId);
      if (selectedType === 'room' && selectedId) {
        void daemonClient.personas
          .listPersonaRoomHistory(selectedId, 50)
          .then((res: any) => setRoomMessages(res.messages ?? []))
          .catch(() => {});
      }
    };
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if (ev.type === 'persona_room_message_added' || ev.type === 'persona_item_updated') {
        onMutated();
      }
    });
    window.addEventListener('custos:workspace-mutated', onMutated);
    return () => {
      unsub();
      window.removeEventListener('custos:workspace-mutated', onMutated);
    };
  }, [refreshAll, selectedType, selectedId, loadPersonaTimeline]);

  useEffect(() => {
    if (!targetUrl || !targetUrl.includes('?')) return;
    const query = targetUrl.slice(targetUrl.indexOf('?') + 1);
    const params = new URLSearchParams(query);
    const personaId = params.get('persona');
    const roomId = params.get('room');
    if (personaId) {
      setSelectedType('persona');
      setSelectedId(personaId);
      setEditing(false);
    } else if (roomId) {
      setSelectedType('room');
      setSelectedId(roomId);
      setEditing(false);
    } else if (params.get('new') === '1') {
      setEditingTarget(null);
      setEditing(true);
    }
  }, [targetUrl]);

  useEffect(() => {
    if (!selectedId) return;
    if (selectedType === 'room') {
      daemonClient.personas
        .listPersonaRoomHistory(selectedId, 50)
        .then((res: any) => setRoomMessages(res.messages ?? []))
        .catch(() => setRoomMessages([]));
    } else {
      void loadPersonaTimeline(selectedId);
    }
  }, [selectedType, selectedId, loadPersonaTimeline]);

  const selectedTarget =
    selectedType === 'persona'
      ? personas.find((p) => p.id === selectedId) ?? null
      : rooms.find((r) => r.id === selectedId) ?? null;

  const activeWorkspaceName = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId)?.name,
    [workspaces, activeWorkspaceId]
  );

  const directMessages = useMemo(() => {
    if (selectedType !== 'persona' || !selectedId) return [];
    const promptEntries = (persistedPrompts[selectedId] ?? []).map((entry) => ({
      id: `u-${entry.id}`,
      sender_kind: 'owner',
      sender: 'Owner',
      content: entry.prompt,
      createdAt: entry.createdAt,
    }));
    const itemEntries = personaItems.map((item) => ({
      id: `item-${item.id}`,
      sender_kind: 'persona',
      sender: item.persona_id || selectedId,
      content: item.summary ? `${item.title}\n${item.summary}` : item.title,
      item,
      createdAt: item.created_at || item.updated_at || '',
    }));
    return [...promptEntries, ...itemEntries].sort((a, b) =>
      String(a.createdAt).localeCompare(String(b.createdAt))
    );
  }, [selectedType, selectedId, persistedPrompts, personaItems]);

  const activeMessages = selectedType === 'room' ? roomMessages : directMessages;

  const handleSaveBot = async (profile: Record<string, unknown>) => {
    await daemonClient.personas.upsertPersona(profile);
    setEditing(false);
    setEditingTarget(null);
    setSelectedType('persona');
    setSelectedId(String(profile.id));
    await refreshAll();
    window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
  };

  const handleSend = async (text: string) => {
    if (!selectedId) return;
    if (selectedType === 'persona') {
      const res = await daemonClient.personas.askPersona({
        persona_id: selectedId,
        prompt: text,
        workspace_id: activeWorkspaceId || undefined,
        workbench: selectedTarget?.default_workbench,
      });
      const entry: PersistedBotPrompt = {
        id: `${Date.now()}`,
        taskId: res.task_id ?? res.item_id,
        prompt: text,
        topology: res.topology,
        status: res.status,
        createdAt: new Date().toISOString(),
      };
      setPersistedPrompts((prev) => {
        const next = {
          ...prev,
          [selectedId]: [...(prev[selectedId] ?? []).slice(-39), entry],
        };
        writePersistedPrompts(next);
        return next;
      });
      await Promise.all([refreshAll(), loadPersonaTimeline(selectedId)]);
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
    } else {
      await daemonClient.personas.postPersonaRoomMessage(selectedId, text);
      const hist = await daemonClient.personas.listPersonaRoomHistory(selectedId, 50);
      setRoomMessages(hist.messages ?? []);
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
    }
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-fg-muted gap-2">
        <RefreshCw className="size-4 animate-spin" />
        <span>Loading Super-Bots...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-xs text-task-failed">{error}</p>
        <button
          type="button"
          onClick={() => void refreshAll()}
          className="rounded-md border border-border-default px-3 py-1.5 text-xs text-fg-editor hover:bg-surface-2 cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (editing) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-canvas">
        <BotEditor
          templates={templates}
          initialPersona={editingTarget}
          onSave={handleSaveBot}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  return (
    <div className="workbench-resource flex h-full min-h-0 flex-col bg-canvas">
      {selectedTarget ? (
        <BotRoomChat
          mode={selectedType}
          target={selectedTarget}
          messages={activeMessages}
          activeWorkspaceName={activeWorkspaceName}
          onSend={handleSend}
          onStopRoom={async (roomId) => {
            await daemonClient.personas.stopPersonaRoom(roomId);
            await refreshAll();
          }}
          onDeleteRoom={async (roomId) => {
            await daemonClient.personas.deletePersonaRoom(roomId);
            setSelectedId(null);
            await refreshAll();
            window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
            onShowToast?.('Room deleted.');
          }}
          onEditPersona={() => {
            setEditingTarget(selectedTarget);
            setEditing(true);
          }}
          onDeletePersona={async () => {
            if (!selectedTarget) return;
            await daemonClient.personas.deletePersona(selectedTarget.id);
            setSelectedId(null);
            await refreshAll();
            window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
            onShowToast?.(`Deleted bot @${selectedTarget.id}.`);
          }}
          onResolveItem={async (itemId, decision, selectedOptions) => {
            await daemonClient.personas.resolvePersonaItem(itemId, decision, selectedOptions);
            if (selectedId) await loadPersonaTimeline(selectedId);
            await refreshAll();
            window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
          }}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm font-medium text-fg-editor">No bot or room selected</p>
          <p className="max-w-sm text-xs text-fg-muted">Choose a bot or room from the left navigator, or create a bot to start a conversation.</p>
          <button
            type="button"
            onClick={() => { setEditingTarget(null); setEditing(true); }}
            className="rounded-md border border-border-subtle px-3 py-1.5 text-xs text-fg-editor hover:bg-surface-2 cursor-pointer"
          >
            New Bot
          </button>
        </div>
      )}
    </div>
  );
}
