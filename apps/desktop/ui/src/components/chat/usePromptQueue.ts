import { useCallback, useEffect, useRef, useState } from 'react';
import type { QueuedPromptItem } from './PromptQueueStack';

export function usePromptQueue(
  isStreaming: boolean,
  onDispatch: (text: string) => Promise<boolean | void> | boolean | void,
) {
  const [queue, setQueue] = useState<QueuedPromptItem[]>([]);
  const wasStreamingRef = useRef(false);
  const dispatchingRef = useRef(false);

  const enqueue = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setQueue((prev) => [
      ...prev,
      { id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, text: clean },
    ]);
  }, []);

  const popText = useCallback((id: string): string | null => {
    let found: string | null = null;
    setQueue((prev) => {
      const target = prev.find((i) => i.id === id);
      found = target?.text ?? null;
      return prev.filter((i) => i.id !== id);
    });
    return found;
  }, []);

  const drop = useCallback((id: string) => {
    setQueue((prev) => prev.filter((i) => i.id !== id));
  }, []);

  useEffect(() => {
    if (isStreaming) {
      wasStreamingRef.current = true;
      return;
    }
    if (wasStreamingRef.current && queue.length > 0 && !dispatchingRef.current) {
      wasStreamingRef.current = false;
      dispatchingRef.current = true;
      const next = queue[0];
      Promise.resolve(onDispatch(next.text))
        .then((res) => {
          if (res !== false) {
            setQueue((prev) => prev.filter((item) => item.id !== next.id));
          }
        })
        .catch(() => {
          // Keep item in queue on dispatch error so user never loses prompt text
        })
        .finally(() => {
          dispatchingRef.current = false;
        });
    } else if (!isStreaming && queue.length === 0) {
      wasStreamingRef.current = false;
    }
  }, [isStreaming, queue, onDispatch]);

  return { queue, enqueue, popText, drop };
}
