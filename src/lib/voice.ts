"use client";

// Voice for the assistants, in the browser: dictation through the Web Speech API and answers read
// aloud through speech synthesis. No audio is uploaded to the office server.

import { useCallback, useEffect, useRef, useState } from "react";

type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  start(): void; stop(): void; abort(): void;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionClass = new () => Recognition;

const recognitionClass = (): RecognitionClass | null => {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
};

export const DICTATION_LANG = "ar-JO";

const errors: Record<string, string> = {
  "not-allowed": "لم يُسمح باستخدام الميكروفون. اسمح به من إعدادات المتصفح لهذا الموقع.",
  "service-not-allowed": "المتصفح لا يسمح بالإملاء الصوتي هنا. جرّب Chrome أو Edge أو Safari.",
  "audio-capture": "لم يُعثر على ميكروفون يعمل.",
  network: "الإملاء الصوتي يحتاج اتصالاً بالإنترنت.",
  "language-not-supported": "المتصفح لا يدعم الإملاء باللغة العربية.",
};

/**
 * Dictation. While listening, `text` holds what was heard so far (final words plus the current guess);
 * `onFinal` receives the whole utterance once the speaker stops.
 */
export function useDictation(onFinal: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const recognition = useRef<Recognition | null>(null);
  const heard = useRef("");
  const finalHandler = useRef(onFinal);
  finalHandler.current = onFinal;

  useEffect(() => { setSupported(Boolean(recognitionClass())); return () => recognition.current?.abort(); }, []);

  const start = useCallback(() => {
    const Class = recognitionClass();
    if (!Class) { setError("هذا المتصفح لا يدعم الإملاء الصوتي. استخدم Chrome أو Edge أو Safari."); return; }
    recognition.current?.abort();
    const engine = new Class();
    engine.lang = DICTATION_LANG;
    engine.continuous = false;
    engine.interimResults = true;
    engine.maxAlternatives = 1;
    heard.current = "";
    setText("");
    setError("");
    engine.onresult = (event) => {
      let final = "";
      let guess = "";
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) final += result[0].transcript;
        else guess += result[0].transcript;
      }
      heard.current = final.trim();
      setText(`${final}${guess}`.trim());
    };
    engine.onerror = (event) => { if (event.error !== "no-speech" && event.error !== "aborted") setError(errors[event.error] ?? "تعذر التعرف على الصوت. حاول مرة أخرى."); };
    engine.onend = () => {
      setListening(false);
      recognition.current = null;
      const spoken = heard.current;
      heard.current = "";
      if (spoken) finalHandler.current(spoken);
    };
    recognition.current = engine;
    try { engine.start(); setListening(true); } catch { setError("تعذر تشغيل الميكروفون."); }
  }, []);

  const stop = useCallback(() => recognition.current?.stop(), []);
  const cancel = useCallback(() => { heard.current = ""; recognition.current?.abort(); }, []);
  return { supported, listening, text, error, start, stop, cancel };
}

/** What a listener should hear: the answer without markdown, source markers or links. */
export function speakableText(markdown: string) {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[(?:S|D|R|L|W)?\d+(?:\s*[,،]\s*(?:S|D|R|L|W)?\d+)*\]/gi, "")
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^\s*\|.*\|\s*$/gm, " ")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/[*_`>#|]/g, "")
    .replace(/\n{2,}/g, ".\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** Splits long answers so mobile browsers, which cut off long utterances, read them through. */
export function speechChunks(text: string, size = 220) {
  const chunks: string[] = [];
  let current = "";
  for (const sentence of text.split(/(?<=[.!?؟؛\n])\s+/)) {
    if ((current + " " + sentence).trim().length > size && current) { chunks.push(current.trim()); current = ""; }
    if (sentence.length > size) {
      for (const piece of sentence.split(/(?<=[،,])\s+/)) {
        if ((current + " " + piece).trim().length > size && current) { chunks.push(current.trim()); current = ""; }
        current += ` ${piece}`;
      }
    } else current += ` ${sentence}`;
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

const arabicVoice = () => {
  const voices = window.speechSynthesis.getVoices().filter((voice) => voice.lang.toLowerCase().startsWith("ar"));
  return voices.find((voice) => /jo|sa|ae|eg/i.test(voice.lang) && !voice.localService) ?? voices.find((voice) => voice.localService) ?? voices[0] ?? null;
};

/** Reads answers aloud. One answer plays at a time; `speaking` is the key of the one playing. */
export function useSpeaker() {
  const [supported, setSupported] = useState(false);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [noArabic, setNoArabic] = useState(false);
  const run = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    setSupported(true);
    const check = () => setNoArabic(window.speechSynthesis.getVoices().length > 0 && !arabicVoice());
    check();
    window.speechSynthesis.addEventListener?.("voiceschanged", check);
    return () => { window.speechSynthesis.removeEventListener?.("voiceschanged", check); window.speechSynthesis.cancel(); };
  }, []);

  const stop = useCallback(() => {
    run.current += 1;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeaking(null);
  }, []);

  const speak = useCallback((key: string, markdown: string, onEnd?: () => void) => {
    if (!("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const id = ++run.current;
    const chunks = speechChunks(speakableText(markdown));
    if (!chunks.length) return;
    const voice = arabicVoice();
    setSpeaking(key);
    const next = (index: number) => {
      if (id !== run.current) return;
      if (index >= chunks.length) { setSpeaking(null); onEnd?.(); return; }
      const utterance = new SpeechSynthesisUtterance(chunks[index]);
      utterance.lang = voice?.lang ?? "ar-SA";
      if (voice) utterance.voice = voice;
      utterance.rate = 1;
      utterance.onend = () => next(index + 1);
      utterance.onerror = () => { if (id === run.current) { setSpeaking(null); } };
      synth.speak(utterance);
    };
    next(0);
  }, []);

  /** iOS only lets a page speak after a tap; call this from the tap that turns voice on. */
  const prime = useCallback(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const silent = new SpeechSynthesisUtterance(" ");
    silent.volume = 0;
    window.speechSynthesis.speak(silent);
  }, []);

  return { supported, speaking, noArabic, speak, stop, prime };
}
