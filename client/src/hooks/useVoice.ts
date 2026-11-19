import { useEffect, useRef, useState } from "react";
import { appendSpeech, splitForSpeech, stripMarkdownForSpeech } from "@shared/speech";
import { usePersistFn } from "./usePersistFn";

/**
 * 브라우저 내장 Web Speech API 기반 음성 훅.
 *  - 음성 인식(STT): SpeechRecognition (Chrome/Edge/Safari)
 *  - 음성 낭독(TTS): speechSynthesis
 *
 * 나중에 서버 STT/TTS(Whisper 등)로 바꿀 때 이 훅의 반환 형태만 유지하면
 * 화면 코드는 건드리지 않아도 된다.
 */

export type VoiceErrorCode =
  | "not-allowed" // 마이크 권한 거부
  | "no-mic" // 마이크 장치 없음
  | "network" // 인식 서비스 연결 실패
  | "idle-timeout" // 오래 말이 없어 마이크 자동 종료
  | "tts-blocked" // 브라우저가 자동 낭독을 막음
  | "unknown";

interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

const IDLE_TIMEOUT_MS = 60_000;
const RESTART_DELAY_MS = 250;

function getRecognitionCtor(): (new () => RecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as any;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function isTtsSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}

function isMobileBrowser(): boolean {
  return typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function pickVoice(lang: string): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return null;
  const norm = (s: string) => s.replace("_", "-").toLowerCase();
  const target = norm(lang);
  const prefix = target.split("-")[0];
  return (
    voices.find((v) => norm(v.lang) === target) ??
    voices.find((v) => norm(v.lang).split("-")[0] === prefix) ??
    null
  );
}

export function useVoice(options: {
  /** BCP-47 언어 코드 (예: "ko-KR") */
  lang: string;
  /** 인식된 텍스트(확정 + 진행 중)가 갱신될 때마다 호출 */
  onTranscript: (text: string) => void;
  onError?: (code: VoiceErrorCode) => void;
}) {
  const sttSupported = getRecognitionCtor() !== null;
  const ttsSupported = isTtsSupported();

  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  const langRef = useRef(options.lang);
  langRef.current = options.lang;
  const onTranscript = usePersistFn(options.onTranscript);
  const onError = usePersistFn((code: VoiceErrorCode) => options.onError?.(code));

  const recRef = useRef<RecognitionLike | null>(null);
  const wantListeningRef = useRef(false);
  const discardRef = useRef(false);
  const finalTextRef = useRef("");
  const lastActivityRef = useRef(0);
  const speakTokenRef = useRef(0);

  // ── 낭독 ────────────────────────────────────────────────────────────────
  const cancelSpeech = usePersistFn(() => {
    speakTokenRef.current += 1; // 진행 중인 낭독 콜백 무효화
    if (isTtsSupported()) window.speechSynthesis.cancel();
    setSpeaking(false);
  });

  // ── 음성 인식 ───────────────────────────────────────────────────────────
  const stopListening = usePersistFn((discard = false) => {
    wantListeningRef.current = false;
    const rec = recRef.current;
    setListening(false);
    if (!rec) return;
    if (discard) {
      discardRef.current = true;
      try { rec.abort(); } catch { /* 이미 종료됨 */ }
    } else {
      try { rec.stop(); } catch { /* 이미 종료됨 */ }
    }
  });

  const startListening = usePersistFn(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor || recRef.current) return;

    cancelSpeech(); // AI 목소리를 마이크가 다시 인식하지 않도록
    finalTextRef.current = "";
    discardRef.current = false;
    wantListeningRef.current = true;
    lastActivityRef.current = Date.now();

    const rec = new Ctor();
    rec.lang = langRef.current;
    // 모바일 Chrome은 continuous 모드에서 결과가 중복되는 문제가 있어,
    // 모바일에서는 발화 단위로 끊고 onend에서 자동 재시작한다.
    rec.continuous = !isMobileBrowser();
    rec.interimResults = true;

    rec.onresult = (e: any) => {
      if (discardRef.current) return;
      lastActivityRef.current = Date.now();
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        const transcript: string = result[0]?.transcript ?? "";
        if (result.isFinal) {
          finalTextRef.current = appendSpeech(finalTextRef.current, transcript.trim());
        } else {
          interim = appendSpeech(interim, transcript.trim());
        }
      }
      onTranscript(appendSpeech(finalTextRef.current, interim));
    };

    rec.onerror = (e: any) => {
      switch (e.error) {
        case "no-speech":
        case "aborted":
          return; // onend에서 처리
        case "not-allowed":
        case "service-not-allowed":
          wantListeningRef.current = false;
          onError("not-allowed");
          return;
        case "audio-capture":
          wantListeningRef.current = false;
          onError("no-mic");
          return;
        case "network":
          wantListeningRef.current = false;
          onError("network");
          return;
        default:
          wantListeningRef.current = false;
          onError("unknown");
      }
    };

    rec.onend = () => {
      recRef.current = null;
      const idle = Date.now() - lastActivityRef.current > IDLE_TIMEOUT_MS;
      if (wantListeningRef.current && idle) {
        wantListeningRef.current = false;
        onError("idle-timeout");
      }
      if (!wantListeningRef.current) {
        setListening(false);
        return;
      }
      // 침묵 등으로 인식이 끝났지만 사용자가 아직 마이크를 켜둔 상태 → 이어서 듣기
      setTimeout(() => {
        if (!wantListeningRef.current || recRef.current) return;
        try {
          const next = new Ctor();
          next.lang = langRef.current;
          next.continuous = rec.continuous;
          next.interimResults = true;
          next.onresult = rec.onresult;
          next.onerror = rec.onerror;
          next.onend = rec.onend;
          recRef.current = next;
          next.start();
        } catch {
          wantListeningRef.current = false;
          setListening(false);
        }
      }, RESTART_DELAY_MS);
    };

    try {
      recRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      recRef.current = null;
      wantListeningRef.current = false;
      setListening(false);
      onError("unknown");
    }
  });

  // ── 낭독 시작 ───────────────────────────────────────────────────────────
  const speak = usePersistFn((markdown: string) => {
    if (!isTtsSupported()) return;
    const text = stripMarkdownForSpeech(markdown);
    if (!text) return;

    stopListening(true);
    cancelSpeech();
    const token = speakTokenRef.current;
    const synth = window.speechSynthesis;
    const voice = pickVoice(langRef.current);
    const chunks = splitForSpeech(text);

    chunks.forEach((chunk, idx) => {
      const utter = new SpeechSynthesisUtterance(chunk);
      utter.lang = langRef.current;
      if (voice) utter.voice = voice;
      if (idx === 0) {
        utter.onstart = () => {
          if (token === speakTokenRef.current) setSpeaking(true);
        };
      }
      if (idx === chunks.length - 1) {
        utter.onend = () => {
          if (token === speakTokenRef.current) setSpeaking(false);
        };
      }
      utter.onerror = (ev) => {
        if (token !== speakTokenRef.current) return;
        if (ev.error === "canceled" || ev.error === "interrupted") return;
        setSpeaking(false);
        if (ev.error === "not-allowed") onError("tts-blocked");
      };
      synth.speak(utter);
    });
  });

  // 언마운트 시 마이크/낭독 정리
  useEffect(() => {
    return () => {
      wantListeningRef.current = false;
      discardRef.current = true;
      try { recRef.current?.abort(); } catch { /* noop */ }
      speakTokenRef.current += 1;
      if (isTtsSupported()) window.speechSynthesis.cancel();
    };
  }, []);

  return {
    sttSupported,
    ttsSupported,
    listening,
    speaking,
    startListening,
    stopListening,
    speak,
    cancelSpeech,
  };
}
