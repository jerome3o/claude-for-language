/** 🌍 Name It — words said by the browser's own voices. No voice for the language = no ▶ anywhere. */
import { useEffect, useState } from 'react';

export function pickVoice(voices: readonly SpeechSynthesisVoice[], tag: string): SpeechSynthesisVoice | null {
  const lang = tag.split('-')[0];
  const norm = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-').toLowerCase();
  const mine = voices.filter((v) => norm(v) === tag.toLowerCase() || norm(v).split('-')[0] === lang);
  // Cantonese voices are "zh-HK": not Mandarin.
  const fit = lang === 'zh' ? mine.filter((v) => !/^zh-(hk|yue)/.test(norm(v))) : mine;
  return fit.find((v) => norm(v) === tag.toLowerCase() && v.localService) ?? fit.find((v) => norm(v) === tag.toLowerCase()) ?? fit[0] ?? null;
}

/** Says a word in that language; null while (or because) the browser can't. Voices arrive late in some browsers. */
export function useSpeaker(tag: string): ((text: string) => void) | null {
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  useEffect(() => {
    const synth = typeof window === 'undefined' ? undefined : window.speechSynthesis;
    if (!synth?.getVoices) return;
    const look = () => setVoice(pickVoice(synth.getVoices(), tag));
    look();
    synth.addEventListener?.('voiceschanged', look);
    return () => {
      synth.removeEventListener?.('voiceschanged', look);
      synth.cancel();
    };
  }, [tag]);
  if (!voice) return null;
  return (text) => {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.9;
    synth.speak(u);
  };
}
