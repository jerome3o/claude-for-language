import { useCallback, useEffect, useRef, useState } from 'react';

/** How a play went: heard to the end, stopped by another one, or no audio to play. */
export type ClipOutcome = 'ended' | 'stopped' | 'failed';

/** One player for a page: a clip Blob at 1× or slowed; a new play stops the one before. */
export function useClipPlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);
  const token = useRef(0);
  const finish = useRef<((o: ClipOutcome) => void) | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const end = useCallback((o: ClipOutcome) => {
    const f = finish.current;
    finish.current = null;
    f?.(o);
  }, []);
  const stop = useCallback(() => {
    token.current++;
    audio.current?.pause();
    setPlaying(null);
    end('stopped');
  }, [end]);
  const play = useCallback(async (id: string, get: () => Promise<Blob | null>, rate = 1): Promise<ClipOutcome> => {
    const mine = ++token.current;
    audio.current?.pause();
    end('stopped');
    const blob = await get().catch(() => null);
    if (mine !== token.current) return 'stopped';
    if (!blob) return 'failed';
    if (!audio.current) audio.current = new Audio();
    const a = audio.current;
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = URL.createObjectURL(blob);
    a.src = url.current;
    a.playbackRate = rate;
    const done = new Promise<ClipOutcome>((resolve) => {
      finish.current = resolve;
    });
    a.onended = () => {
      setPlaying(null);
      end('ended');
    };
    try {
      setPlaying(id);
      await a.play();
    } catch {
      if (mine === token.current) {
        setPlaying(null);
        end('failed');
      }
    }
    return done;
  }, [end]);
  useEffect(() => () => {
    token.current++;
    audio.current?.pause();
    end('stopped');
    if (url.current) URL.revokeObjectURL(url.current);
  }, [end]);
  return { play, stop, playing };
}
