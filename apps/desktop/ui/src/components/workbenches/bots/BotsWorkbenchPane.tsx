import { useCallback, useEffect, useState } from 'react';
import { PanelRightClose, PanelRightOpen, RefreshCw } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { WorkbenchPane } from '@/components/common/WorkbenchPane';
import { BotEditor } from './BotEditor';
import { BotRoomChat } from './BotRoomChat';
import { BotRoster } from './BotRoster';
import { BotTriageInbox } from './BotTriageInbox';

export function BotsWorkbenchPane() {
  const [personas, setPersonas] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [roomMessages, setRoomMessages] = useState<any[]>([]);
  const [directLogs, setDirectLogs] = useState<Record<string, any[]>>({});

  const [selectedType, setSelectedType] = useState<'persona' | 'room'>('persona');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editingTarget, setEditingTarget] = useState<any | null>(null);
  const [showTriage, setShowTriage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [pRes, rRes, iRes, tRes] = await Promise.all([
        daemonClient.personas.listPersonas(),
        daemonClient.personas.listPersonaRooms(),
        daemonClient.personas.listPersonaItems(),
        daemonClient.personas.listPersonaTemplates(),
      ]);
      const list = pRes.personas ?? [];
      setPersonas(list);
      setRooms(rRes.rooms ?? []);
      setItems(iRes.items ?? []);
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
  }, [refreshAll]);

  useEffect(() => {
    if (selectedType === 'room' && selectedId) {
      daemonClient.personas
        .listPersonaRoomHistory(selectedId, 50)
        .then((res: any) => setRoomMessages(res.messages ?? []))
        .catch(() => setRoomMessages([]));
    }
  }, [selectedType, selectedId]);

  const selectedTarget =
    selectedType === 'persona'
      ? personas.find((p) => p.id === selectedId) ?? null
      : rooms.find((r) => r.id === selectedId) ?? null;

  const activeMessages =
    selectedType === 'room'
      ? roomMessages
      : selectedId
        ? directLogs[selectedId] ?? []
        : [];

  const needsYouCount = items.filter((i) => i.bucket === 'needs_you').length;

  const handleSaveBot = async (profile: Record<string, unknown>) => {
    await daemonClient.personas.upsertPersona(profile);
    setEditing(false);
    setEditingTarget(null);
    setSelectedType('persona');
    setSelectedId(String(profile.id));
    await refreshAll();
  };

  const handleSend = async (text: string) => {
    if (!selectedId) return;
    if (selectedType === 'persona') {
      const res = await daemonClient.personas.askPersona({ persona_id: selectedId, prompt: text });
      setDirectLogs((prev) => ({
        ...prev,
        [selectedId]: [
          ...(prev[selectedId] ?? []),
          { id: `u-${Date.now()}`, sender_kind: 'owner', sender: 'Owner', content: text },
          {
            id: `b-${Date.now()}`,
            sender_kind: 'persona',
            sender: selectedId,
            content: `Dispatched (${res.status ?? 'ok'}) · topology: ${res.topology ?? 'T0'}`,
          },
        ],
      }));
      await refreshAll();
    } else {
      await daemonClient.personas.postPersonaRoomMessage(selectedId, text);
      const hist = await daemonClient.personas.listPersonaRoomHistory(selectedId, 50);
      setRoomMessages(hist.messages ?? []);
    }
  };

  const toolbar = (
    <div className="flex items-center gap-1.5 ml-auto">
      <button
        type="button"
        onClick={() => void refreshAll()}
        className="p-1 rounded text-fg-muted hover:text-neutral-200 hover:bg-white/5"
        title="Refresh"
      >
        <RefreshCw className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => setShowTriage((v) => !v)}
        className="flex items-center gap-1 px-2 py-1 rounded border border-border-subtle text-xs text-neutral-300 hover:bg-white/5"
      >
        {showTriage ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5" />}
        Triage{needsYouCount > 0 ? ` (${needsYouCount})` : ''}
      </button>
    </div>
  );

  return (
    <WorkbenchPane title="Super-Bots" toolbar={toolbar} isLoading={loading} error={error}>
      <div className="flex flex-1 min-h-0 w-full overflow-hidden">
        <BotRoster
          personas={personas}
          rooms={rooms}
          selectedType={selectedType}
          selectedId={selectedId}
          onSelectPersona={(id) => {
            setEditing(false);
            setSelectedType('persona');
            setSelectedId(id);
          }}
          onSelectRoom={(id) => {
            setEditing(false);
            setSelectedType('room');
            setSelectedId(id);
          }}
          onToggleEnabled={async (id, enabled) => {
            await daemonClient.personas.setPersonaEnabled(id, enabled);
            await refreshAll();
          }}
          onDeletePersona={async (id) => {
            await daemonClient.personas.deletePersona(id);
            if (selectedId === id) setSelectedId(null);
            await refreshAll();
          }}
          onDeleteRoom={async (id) => {
            await daemonClient.personas.deletePersonaRoom(id);
            if (selectedId === id) setSelectedId(null);
            await refreshAll();
          }}
          onNewBot={() => {
            setEditingTarget(null);
            setEditing(true);
          }}
          onCreateRoom={async (title) => {
            const memberIds = personas.slice(0, 4).map((p) => p.id);
            const res = await daemonClient.personas.createPersonaRoom(title, memberIds);
            await refreshAll();
            if (res.room?.id) {
              setSelectedType('room');
              setSelectedId(res.room.id);
            }
          }}
        />

        <main className="flex-1 flex flex-col min-w-0 h-full">
          {editing ? (
            <BotEditor
              templates={templates}
              initialPersona={editingTarget}
              onSave={handleSaveBot}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <BotRoomChat
              mode={selectedType}
              target={selectedTarget}
              messages={activeMessages}
              onSend={handleSend}
              onStopRoom={async (roomId) => {
                await daemonClient.personas.stopPersonaRoom(roomId);
                await refreshAll();
              }}
              onEditPersona={() => {
                setEditingTarget(selectedTarget);
                setEditing(true);
              }}
            />
          )}
        </main>

        {showTriage && (
          <BotTriageInbox
            items={items}
            onResolve={async (itemId, decision) => {
              await daemonClient.personas.resolvePersonaItem(itemId, decision);
              await refreshAll();
            }}
          />
        )}
      </div>
    </WorkbenchPane>
  );
}
