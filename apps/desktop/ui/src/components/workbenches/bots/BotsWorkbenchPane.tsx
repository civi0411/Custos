import { useCallback, useEffect, useState } from 'react';
import { daemonClient } from '../../../api/daemon_client';
import { BotEditor } from './BotEditor';
import { BotRoomChat } from './BotRoomChat';
import { BotRoster } from './BotRoster';
import { BotTriageInbox } from './BotTriageInbox';

export function BotsWorkbenchPane() {
  const [personas, setPersonas] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);

  const [selectedType, setSelectedType] = useState<'persona' | 'room'>('persona');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<boolean>(false);
  const [editingTarget, setEditingTarget] = useState<any | null>(null);

  const refreshAll = useCallback(async () => {
    const [pRes, rRes, iRes, tRes] = await Promise.allSettled([
      daemonClient.personas.listPersonas(),
      daemonClient.personas.listPersonaRooms(),
      daemonClient.personas.listPersonaItems(),
      daemonClient.personas.listPersonaTemplates(),
    ]);
    if (pRes.status === 'fulfilled') {
      const list = pRes.value.personas ?? [];
      setPersonas(list);
      if (!selectedId && list.length > 0) {
        setSelectedType('persona');
        setSelectedId(list[0].id);
      }
    }
    if (rRes.status === 'fulfilled') setRooms(rRes.value.rooms ?? []);
    if (iRes.status === 'fulfilled') setItems(iRes.value.items ?? []);
    if (tRes.status === 'fulfilled') setTemplates(tRes.value.templates ?? []);
  }, [selectedId]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (selectedType === 'room' && selectedId) {
      daemonClient.personas
        .listPersonaRoomHistory(selectedId, 50)
        .then((res: any) => setMessages(res.messages ?? []))
        .catch(() => setMessages([]));
    } else {
      setMessages([]);
    }
  }, [selectedType, selectedId]);

  const selectedTarget =
    selectedType === 'persona'
      ? personas.find((p) => p.id === selectedId) ?? null
      : rooms.find((r) => r.id === selectedId) ?? null;

  const handleSaveBot = async (profile: Record<string, unknown>) => {
    await daemonClient.personas.upsertPersona(profile);
    setEditing(false);
    setEditingTarget(null);
    setSelectedType('persona');
    setSelectedId(String(profile.id));
    await refreshAll();
  };

  const handleNewRoom = async () => {
    const title = `Room ${rooms.length + 1}`;
    const memberIds = personas.slice(0, 2).map((p) => p.id);
    const res = await daemonClient.personas.createPersonaRoom(title, memberIds);
    await refreshAll();
    if (res.room?.id) {
      setSelectedType('room');
      setSelectedId(res.room.id);
    }
  };

  const handleSend = async (text: string) => {
    if (!selectedId) return;
    if (selectedType === 'persona') {
      const res = await daemonClient.personas.askPersona({ persona_id: selectedId, prompt: text });
      setMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, sender_kind: 'owner', sender: 'Owner', content: text },
        {
          id: `b-${Date.now()}`,
          sender_kind: 'persona',
          sender: selectedId,
          content: `Dispatched (${res.status ?? 'ok'}) · topology: ${res.topology ?? 'T0'}`,
        },
      ]);
      await refreshAll();
    } else {
      await daemonClient.personas.postPersonaRoomMessage(selectedId, text);
      const hist = await daemonClient.personas.listPersonaRoomHistory(selectedId, 50);
      setMessages(hist.messages ?? []);
    }
  };

  return (
    <div className="flex h-full w-full bg-zinc-950 text-zinc-100 overflow-hidden">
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
        onNewBot={() => {
          setEditingTarget(null);
          setEditing(true);
        }}
        onNewRoom={handleNewRoom}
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
            messages={messages}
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

      <BotTriageInbox
        items={items}
        onResolve={async (itemId, decision) => {
          await daemonClient.personas.resolvePersonaItem(itemId, decision);
          await refreshAll();
        }}
      />
    </div>
  );
}
