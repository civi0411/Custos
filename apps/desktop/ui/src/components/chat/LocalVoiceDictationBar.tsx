import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';

export interface LocalVoiceDictationBarProps {
  onTranscript: (text: string) => void;
}

const BAR_COUNT = 16;

export const LocalVoiceDictationBar: React.FC<LocalVoiceDictationBarProps> = ({
  onTranscript,
}) => {
  const [listening, setListening] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const barsRef = useRef<Array<HTMLSpanElement | null>>([]);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const recognitionRef = useRef<any>(null);

  const stopDictation = () => {
    setListening(false);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    try {
      recognitionRef.current?.stop?.();
    } catch {}
    recognitionRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
  };

  useEffect(() => () => stopDictation(), []);

  const startDictation = async () => {
    setErrorMsg(null);
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const freq = new Uint8Array(analyser.frequencyBinCount);

      const renderFrame = () => {
        analyser.getByteFrequencyData(freq);
        for (let i = 0; i < BAR_COUNT; i++) {
          const el = barsRef.current[i];
          if (!el) continue;
          const level = freq[i % freq.length] || 0;
          const pct = Math.max(15, Math.min(100, Math.round((level / 255) * 100)));
          el.style.height = `${pct}%`;
        }
        rafRef.current = requestAnimationFrame(renderFrame);
      };
      setListening(true);
      rafRef.current = requestAnimationFrame(renderFrame);

      if (SpeechRec) {
        const rec = new SpeechRec();
        rec.continuous = true;
        rec.interimResults = false;
        rec.onresult = (event: any) => {
          const last = event.results?.[event.results.length - 1];
          const text = last?.[0]?.transcript?.trim();
          if (text) onTranscript(text);
        };
        rec.onerror = () => stopDictation();
        recognitionRef.current = rec;
        rec.start();
      }
    } catch (err) {
      stopDictation();
      setErrorMsg(err instanceof Error ? err.message : 'Microphone access denied');
    }
  };

  return (
    <div className="inline-flex items-center gap-1.5">
      {listening ? (
        <div className="inline-flex items-center gap-2 rounded-full border border-task-failed/40 bg-task-failed/10 px-2.5 py-1">
          <div className="flex items-end gap-0.5 h-3.5" aria-hidden="true">
            {Array.from({ length: BAR_COUNT }).map((_, i) => (
              <span
                key={i}
                ref={(el) => {
                  barsRef.current[i] = el;
                }}
                className="w-0.5 rounded-full bg-task-failed/80 transition-none"
                style={{ height: '20%' }}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={stopDictation}
            className="inline-flex items-center gap-1 text-[10px] font-mono text-task-failed cursor-pointer"
            title="Stop voice dictation"
          >
            <Square size={9} className="fill-current" />
            Stop
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => void startDictation()}
          className="size-8 rounded-full hover:bg-surface-2 text-fg-muted hover:text-fg-editor flex items-center justify-center transition cursor-pointer"
          title={errorMsg || 'Voice dictation'}
          aria-label="Start voice dictation"
        >
          <Mic className="size-3.5" />
        </button>
      )}
    </div>
  );
};
