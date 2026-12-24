import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Loader2,
  Monitor,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { resolvePageGender } from '../constants/assets';
import {
  BookTheme,
  StudioProject,
  TransitionStyle,
  VideoFormat,
  VoiceGenderMode,
} from '../types/studio';
import {
  calcScenesForDuration,
  computeTimeline,
  getBookSoundEvents,
  isRTLText,
  preloadProjectAssets,
  renderVideoFrame,
} from '../utils/canvasRenderer';
import { playBookSound } from '../utils/pageSound';
import {
  detectSmartTtsLang,
  normalizeIslamicAndScriptText,
} from '../utils/pronunciation';

export type PreviewVoiceEngine = 'ai' | 'browser';

interface StagePreviewProps {
  project: StudioProject;
  selectedPageId: string;
  onSelectPage: (id: string) => void;
  onUpdateProject: (patch: Partial<StudioProject>) => void;
  onGenerateAllVoices: () => Promise<boolean>;
  isBatchGeneratingVoices: boolean;
  voiceProgressText: string;
  isGeneratingPages?: boolean;
  generationProgressText?: string;
  onGenerateForDuration?: (seconds: number) => Promise<void>;
  voiceEngine: PreviewVoiceEngine;
  onChangeVoiceEngine: (engine: PreviewVoiceEngine) => void;
  onPlayingChange?: (playing: boolean) => void;
}

function formatTimecode(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const tenths = Math.floor((sec % 1) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths}`;
}

let activeUtteranceGuard: SpeechSynthesisUtterance | null = null;
let speakTimer: ReturnType<typeof setTimeout> | null = null;

function speakWithBrowserTts(text: string, gender: 'male' | 'female') {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  if (speakTimer) {
    clearTimeout(speakTimer);
    speakTimer = null;
  }
  window.speechSynthesis.cancel();
  const clean = text.trim();
  if (!clean) return;

  speakTimer = setTimeout(() => {
    const detected = detectSmartTtsLang(clean, 'auto');
    const shaped = normalizeIslamicAndScriptText(clean, detected);
    const utterance = new SpeechSynthesisUtterance(shaped);
    activeUtteranceGuard = utterance;
    utterance.onend = () => {
      if (activeUtteranceGuard === utterance) activeUtteranceGuard = null;
    };

    const voices = window.speechSynthesis.getVoices();
    const pickGenderedVoice = (list: SpeechSynthesisVoice[]) => {
      if (list.length === 0) return undefined;
      if (gender === 'male') {
        const maleHints =
          /male|man|david|mark|daniel|george|rishi|asif|salman|asad|hamed|shakir|prabhat|madhur|andrew|brian|william/i;
        const femaleHints =
          /female|woman|ava|aria|emma|jenny|swara|gul|uzma|zariyah|salma|neerja|samantha|zira|victoria|karen|moira|tessa/i;
        return (
          list.find((v) => maleHints.test(v.name) && !femaleHints.test(v.name)) ??
          list.find((v) => !femaleHints.test(v.name)) ??
          list[0]
        );
      }
      const femaleHints =
        /natural|ava|aria|emma|jenny|swara|gul|uzma|zariyah|salma|neerja|samantha|zira|victoria|female|woman/i;
      return list.find((v) => femaleHints.test(v.name)) ?? list[0];
    };

    if (detected === 'ar') {
      utterance.lang = 'ar-SA';
      const match = pickGenderedVoice(
        voices.filter((v) => v.lang.toLowerCase().startsWith('ar'))
      );
      if (match) utterance.voice = match;
    } else if (detected === 'ur' || detected === 'ur-ar') {
      utterance.lang = 'ur-PK';
      const candidates = voices.filter((v) =>
        v.lang.toLowerCase().startsWith('ur')
      );
      const fallback = voices.filter((v) =>
        v.lang.toLowerCase().startsWith('hi')
      );
      const match = pickGenderedVoice(
        candidates.length > 0 ? candidates : fallback
      );
      if (match) utterance.voice = match;
    } else if (detected === 'hi') {
      utterance.lang = 'hi-IN';
      const match = pickGenderedVoice(
        voices.filter((v) => v.lang.toLowerCase().startsWith('hi'))
      );
      if (match) utterance.voice = match;
    } else if (detected === 'hinglish' || detected === 'ur-latn') {
      utterance.lang = 'en-IN';
      const candidates = voices.filter((v) =>
        v.lang.toLowerCase().startsWith('en-in')
      );
      const fallback = voices.filter((v) =>
        v.lang.toLowerCase().startsWith('hi') || v.lang.toLowerCase().startsWith('en')
      );
      const match = pickGenderedVoice(
        candidates.length > 0 ? candidates : fallback
      );
      if (match) utterance.voice = match;
    } else {
      utterance.lang = 'en-US';
      const match = pickGenderedVoice(
        voices.filter((v) => v.lang.toLowerCase().startsWith('en'))
      );
      if (match) utterance.voice = match;
    }

    utterance.pitch = gender === 'male' ? 0.88 : 1.03;
    utterance.rate = gender === 'female' ? 0.92 : 0.95;
    window.speechSynthesis.speak(utterance);
  }, 25);
}

function extractProgressPercent(text: string): number {
  if (!text) return 35;
  const m = text.match(/(\d+)\s*(?:\/|of)\s*(\d+)/i);
  if (m) {
    const cur = parseInt(m[1], 10);
    const total = parseInt(m[2], 10);
    if (total > 0) return Math.min(100, Math.max(12, Math.round((cur / total) * 100)));
  }
  if (text.includes('scene') || text.includes('visual')) return 65;
  if (text.includes('voice') || text.includes('audio')) return 80;
  return 50;
}

export function StagePreview({
  project,
  selectedPageId,
  onSelectPage,
  onUpdateProject,
  onGenerateAllVoices,
  isBatchGeneratingVoices,
  voiceProgressText,
  isGeneratingPages = false,
  generationProgressText = '',
  onGenerateForDuration,
  voiceEngine,
  onChangeVoiceEngine,
  onPlayingChange,
}: StagePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    onPlayingChange?.(isPlaying);
  }, [isPlaying, onPlayingChange]);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [durationPreset, setDurationPreset] = useState<string>('current');
  const [customMins, setCustomMins] = useState(3);
  const [customSecs, setCustomSecs] = useState(0);
  const [assetsReady, setAssetsReady] = useState(false);

  const currentTimeRef = useRef(0);
  currentTimeRef.current = currentTime;

  // Web Audio API refs (unlocked synchronously on user Play click)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const decodedCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const playedPageKeyRef = useRef<string | null>(null);

  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);

  // Keep latest callbacks/ids in refs so playback RAF never restarts on page change
  const selectedPageIdRef = useRef(selectedPageId);
  selectedPageIdRef.current = selectedPageId;
  const onSelectPageRef = useRef(onSelectPage);
  onSelectPageRef.current = onSelectPage;
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const voiceEngineRef = useRef(voiceEngine);
  voiceEngineRef.current = voiceEngine;
  const voiceGenderRef = useRef(project.voiceGender);
  voiceGenderRef.current = project.voiceGender;
  const showPageSoundsRef = useRef(project.showPageSounds !== false);
  showPageSoundsRef.current = project.showPageSounds !== false;
  const transitionRef = useRef(project.transition);
  transitionRef.current = project.transition;
  const firedSoundIdxRef = useRef<Set<number>>(new Set());
  const prevPlayTimeRef = useRef<number>(0);

  const { timings, totalDuration } = useMemo(
    () =>
      computeTimeline(
        project.pages,
        project.videoDurationMode,
        project.targetVideoDuration,
        project.showDisclaimer !== false
      ),
    [
      project.pages,
      project.videoDurationMode,
      project.targetVideoDuration,
      project.showDisclaimer,
    ]
  );

  const soundEvents = useMemo(
    () =>
      getBookSoundEvents(
        timings,
        totalDuration,
        project.showDisclaimer !== false
      ),
    [timings, totalDuration, project.showDisclaimer]
  );

  const ensureAudioContext = useCallback(() => {
    if (!audioCtxRef.current) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      audioCtxRef.current = new Ctx();
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  const stopAudio = useCallback(() => {
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.stop();
        activeSourceRef.current.disconnect();
      } catch {
        // Already stopped
      }
      activeSourceRef.current = null;
    }
    if (speakTimer) {
      clearTimeout(speakTimer);
      speakTimer = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    activeUtteranceGuard = null;
    playedPageKeyRef.current = null;
  }, []);

  const playBase64AtOffset = useCallback(
    async (cacheKey: string, base64: string, offsetSeconds: number) => {
      if (isMutedRef.current) return;
      const ctx = ensureAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      let buffer = decodedCacheRef.current.get(cacheKey);
      if (!buffer) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        buffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
        decodedCacheRef.current.set(cacheKey, buffer);
      }

      if (playedPageKeyRef.current !== cacheKey || isMutedRef.current) return;

      if (activeSourceRef.current) {
        try {
          activeSourceRef.current.stop();
          activeSourceRef.current.disconnect();
        } catch {
          // Ignore
        }
      }

      const safeOffset = Math.max(0, Math.min(buffer.duration - 0.05, offsetSeconds));
      if (safeOffset >= buffer.duration - 0.05) return;

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0, safeOffset);
      activeSourceRef.current = source;
    },
    [ensureAudioContext]
  );

  // Preload fonts and images whenever project pages/theme change
  useEffect(() => {
    let active = true;
    Promise.all([document.fonts.ready, preloadProjectAssets(project)]).then(() => {
      if (active) setAssetsReady(true);
    });
    return () => {
      active = false;
    };
  }, [project]);

  // Jump playhead to start of selected page when user clicks a page while paused
  useEffect(() => {
    if (isPlaying) return;
    const match = timings.find((t) => t.page.id === selectedPageId);
    if (match) {
      currentTimeRef.current = match.startTime;
      setCurrentTime(match.startTime);
    }
  }, [selectedPageId, timings, isPlaying]);

  // Draw current frame whenever time/project/assets update
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = project.format === '16:9' ? 1280 : 720;
    const h = project.format === '16:9' ? 720 : 1280;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const isAtPageStart = timings.some(
      (t) => Math.abs(currentTime - t.startTime) < 0.02
    );
    const renderTime = !isPlaying && isAtPageStart
      ? Math.min(Math.max(0.95, totalDuration - 1.05), currentTime + 0.95)
      : currentTime;

    renderVideoFrame(ctx, project, timings, totalDuration, renderTime);
  }, [project, timings, totalDuration, currentTime, assetsReady, isPlaying]);

  useEffect(() => {
    if (isMuted) {
      stopAudio();
    } else if (isPlaying) {
      playedPageKeyRef.current = null;
    }
  }, [isMuted, isPlaying, stopAudio]);

  // Playback loop — NEVER calls external setState inside setCurrentTime updater!
  useEffect(() => {
    if (!isPlaying) {
      stopAudio();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    lastTickRef.current = performance.now();
    prevPlayTimeRef.current = currentTimeRef.current;
    firedSoundIdxRef.current = new Set(
      soundEvents
        .map((ev, idx) => (ev.time < currentTimeRef.current - 0.15 ? idx : -1))
        .filter((idx) => idx >= 0)
    );

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;

      const prevT = prevPlayTimeRef.current;
      const next = currentTimeRef.current + dt;
      if (next >= totalDuration) {
        currentTimeRef.current = 0;
        prevPlayTimeRef.current = 0;
        firedSoundIdxRef.current.clear();
        setCurrentTime(0);
        setIsPlaying(false);
        stopAudio();
        return;
      }

      currentTimeRef.current = next;
      prevPlayTimeRef.current = next;
      setCurrentTime(next);

      if (!isMutedRef.current && showPageSoundsRef.current) {
        soundEvents.forEach((ev, idx) => {
          if (
            !firedSoundIdxRef.current.has(idx) &&
            next >= ev.time &&
            prevT <= ev.time + 0.16
          ) {
            firedSoundIdxRef.current.add(idx);
            playBookSound(ensureAudioContext(), ev.kind, transitionRef.current);
          }
        });
      }

      const activeTiming = timings.find(
        (t) => next >= t.startTime && next < t.endTime
      );

      if (activeTiming) {
        if (activeTiming.page.id !== selectedPageIdRef.current) {
          onSelectPageRef.current(activeTiming.page.id);
        }

        const audioData = activeTiming.page.audioBase64;
        const spokenText =
          activeTiming.page.voiceoverScript.trim() ||
          `${activeTiming.page.headline} ${activeTiming.page.body}`.trim();
        const pageKey = `${activeTiming.page.id}:${voiceEngineRef.current}:${
          audioData ? `${audioData.length}:${audioData.slice(-20)}` : 'tts'
        }`;

        if (playedPageKeyRef.current !== pageKey && !isMutedRef.current) {
          playedPageKeyRef.current = pageKey;
          if (voiceEngineRef.current === 'ai' && audioData) {
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
              window.speechSynthesis.cancel();
            }
            const offsetInPage = Math.max(0, next - activeTiming.startTime);
            void playBase64AtOffset(pageKey, audioData, offsetInPage);
          } else {
            // Browser speech (either selected explicitly, or fallback if an individual page lacks AI audio)
            if (activeSourceRef.current) {
              try {
                activeSourceRef.current.stop();
                activeSourceRef.current.disconnect();
              } catch {
                // Ignore
              }
              activeSourceRef.current = null;
            }
            const gender = resolvePageGender(
              { voiceGender: voiceGenderRef.current },
              activeTiming.page,
              activeTiming.index
            );
            speakWithBrowserTts(spokenText, gender);
          }
        }
      }

      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      stopAudio();
    };
  }, [isPlaying, totalDuration, timings, soundEvents, ensureAudioContext, playBase64AtOffset, stopAudio]);

  const voicedCount = project.pages.filter((p) => Boolean(p.audioBase64)).length;

  const togglePlay = async () => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }

    ensureAudioContext();

    if (
      voiceEngine === 'ai' &&
      voicedCount < project.pages.length &&
      !isMuted &&
      !isBatchGeneratingVoices
    ) {
      const ok = await onGenerateAllVoices();
      if (!ok) {
        // Do not auto-play silently on quota error; user sees clear quota notice or can switch to Browser Voice
        return;
      }
      currentTimeRef.current = 0;
      setCurrentTime(0);
      playedPageKeyRef.current = null;
      setIsPlaying(true);
      return;
    }

    const isPausedAtFirstPageStart =
      Boolean(timings[0]) &&
      timings[0].startTime > 0 &&
      Math.abs(currentTimeRef.current - timings[0].startTime) < 0.05;

    if (currentTimeRef.current >= totalDuration - 0.1 || isPausedAtFirstPageStart) {
      currentTimeRef.current = 0;
      setCurrentTime(0);
    }
    playedPageKeyRef.current = null;
    setIsPlaying(true);
  };

  const jumpPage = (delta: number) => {
    setIsPlaying(false);
    const idx = timings.findIndex((t) => t.page.id === selectedPageId);
    const nextIdx = Math.max(0, Math.min(timings.length - 1, idx + delta));
    const target = timings[nextIdx];
    if (target) {
      if (nextIdx !== idx && !isMuted && project.showPageSounds !== false) {
        playBookSound(ensureAudioContext(), 'flip', project.transition);
      }
      onSelectPage(target.page.id);
      currentTimeRef.current = target.startTime;
      setCurrentTime(target.startTime);
    }
  };

  return (
    <section className="flex-1 min-w-0 min-h-0 bg-[#0D1015] flex flex-col">
      {/* Stage Controls Bar */}
      <div className="px-4 py-2.5 border-b border-[#232934] bg-[#11151C] flex flex-wrap items-center justify-between gap-2.5 shrink-0 max-h-40 overflow-y-auto">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 bg-[#1A202B] rounded-md border border-[#28303F]">
            {(['16:9', '9:16'] as VideoFormat[]).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => onUpdateProject({ format: fmt })}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  project.format === fmt
                    ? 'bg-[#DC2626] text-white shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-[#232A38]'
                }`}
              >
                {fmt === '16:9' ? (
                  <Monitor className="w-3.5 h-3.5" />
                ) : (
                  <Smartphone className="w-3.5 h-3.5" />
                )}
                {fmt === '16:9' ? '16:9 Long' : '9:16 Short'}
              </button>
            ))}
          </div>

          <select
            aria-label="Book Theme"
            value={project.theme}
            onChange={(e) =>
              onUpdateProject({ theme: e.target.value as BookTheme })
            }
            className="px-2.5 py-1.5 text-xs font-medium bg-[#1A202B] text-slate-200 border border-[#28303F] rounded-md focus:outline-none focus:border-[#DC2626]"
          >
            <option value="parchment-book">Theme: Antique Open Book</option>
            <option value="royal-dark">Theme: Royal Velvet &amp; Gold</option>
            <option value="ivory-editorial">Theme: Classic Ivory Print</option>
            <option value="islamic-emerald">Theme: Islamic Emerald &amp; Gold</option>
            <option value="midnight-sapphire">Theme: Midnight Sapphire</option>
            <option value="rose-vellum">Theme: Blush Rose Parchment</option>
            <option value="sepia-leather">Theme: Vintage Sepia Heritage</option>
            <option value="minimal-slate">Theme: Modern Slate Studio</option>
            <option value="sage-botanical">Theme: Sage Botanical Hikmat</option>
          </select>

          <select
            aria-label="Page Transition"
            value={project.transition}
            onChange={(e) =>
              onUpdateProject({ transition: e.target.value as TransitionStyle })
            }
            className="px-2.5 py-1.5 text-xs font-medium bg-[#1A202B] text-slate-200 border border-[#28303F] rounded-md focus:outline-none focus:border-[#DC2626]"
          >
            <option value="page-flip">Transition: Book Page Flip</option>
            <option value="curl-turn">Transition: Curved Page Curl</option>
            <option value="fade">Transition: Smooth Crossfade</option>
            <option value="slide">Transition: Slide Push</option>
            <option value="zoom-dissolve">Transition: Zoom Dissolve</option>
            <option value="wipe-ink">Transition: Golden Curtain Wipe</option>
            <option value="book-swap">Transition: 3D Depth Flip</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Voice Gender Mode"
            value={project.voiceGender ?? 'both'}
            onChange={(e) =>
              onUpdateProject({
                voiceGender: e.target.value as VoiceGenderMode,
              })
            }
            className="px-2.5 py-1.5 text-xs font-medium bg-[#1A202B] text-slate-200 border border-[#28303F] rounded-md focus:outline-none focus:border-[#DC2626]"
          >
            <option value="both">Gender: Male + Female</option>
            <option value="male">Gender: Male Voice</option>
            <option value="female">Gender: Female Voice</option>
          </select>

          <select
            aria-label="Preview Voice Engine"
            value={voiceEngine === 'browser' ? 'browser' : project.ttsProvider ?? 'gemini-ai'}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'browser') {
                onChangeVoiceEngine('browser');
              } else {
                onChangeVoiceEngine('ai');
                onUpdateProject({
                  ttsProvider: val as 'free-unlimited' | 'gemini-ai',
                });
              }
            }}
            className="px-2.5 py-1.5 text-xs font-medium bg-[#1A202B] text-slate-200 border border-[#28303F] rounded-md focus:outline-none focus:border-[#DC2626]"
          >
            <option value="gemini-ai">Voice: Gemini AI (Pakistani Urdu)</option>
            <option value="free-unlimited">Voice: Human Neural (Free Urdu)</option>
            <option value="browser">Voice: Browser Speech (Preview)</option>
          </select>

          <button
            type="button"
            onClick={() => void onGenerateAllVoices()}
            disabled={isBatchGeneratingVoices}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1D2430] hover:bg-[#283244] hover:border-[#475569] hover:-translate-y-[1px] text-slate-100 border border-[#303A4D] rounded-md transition-all whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
          >
            {isBatchGeneratingVoices ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DC2626]" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
            )}
            {isBatchGeneratingVoices
              ? voiceProgressText || 'Generating Voices...'
              : `Generate Voices (${voicedCount}/${project.pages.length})`}
          </button>
        </div>
      </div>

      {/* Centered Live Canvas Stage */}
      <div className="flex-1 min-h-0 p-4 lg:p-6 flex items-center justify-center overflow-auto">
        <div
          className={`relative rounded-lg overflow-hidden shadow-2xl border border-[#272E3B] bg-black flex items-center justify-center shrink-0 ${
            project.format === '16:9'
              ? 'w-full max-w-[820px] aspect-video'
              : 'h-full max-h-[540px] min-h-[320px] aspect-[9/16]'
          }`}
        >
          <canvas
            ref={canvasRef}
            className="w-full h-full object-contain block"
          />
          {(isBatchGeneratingVoices || isGeneratingPages) && (
            <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-3 px-8 text-center overflow-y-auto">
              <Loader2 className="w-8 h-8 animate-spin text-[#DC2626]" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-white">
                  {isGeneratingPages
                    ? generationProgressText || 'Generating Unique Scenes...'
                    : voiceProgressText || 'Generating AI Voiceovers...'}
                </p>
                <p className="text-xs text-slate-400">
                  {isGeneratingPages
                    ? 'Anti-repeat guard is verifying every scene is unique'
                    : 'Playback will start automatically once ready'}
                </p>
              </div>
              <div className="w-full max-w-xs space-y-1 pt-1">
                <div className="w-full h-2.5 bg-[#1A202B] rounded-full overflow-hidden border border-[#2E384A]">
                  <div
                    className="h-full bg-[#DC2626] transition-all duration-300"
                    style={{
                      width: `${extractProgressPercent(
                        isGeneratingPages ? generationProgressText : voiceProgressText
                      )}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transport & Timeline Scrub Bar */}
      <div className="px-4 py-3 border-t border-[#232934] bg-[#11151C] space-y-2.5 shrink-0">
        <div className="relative h-5 flex items-center">
          <input
            type="range"
            min={0}
            max={totalDuration}
            step={0.05}
            value={Math.min(currentTime, totalDuration)}
            onChange={(e) => {
              const val = Number(e.target.value);
              setIsPlaying(false);
              currentTimeRef.current = val;
              setCurrentTime(val);
            }}
            aria-label="Video Timeline"
            className="w-full accent-[#DC2626] h-1.5 bg-[#232934] rounded-lg cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => jumpPage(-1)}
              className="p-2 text-slate-300 hover:text-white bg-[#1A202B] hover:bg-[#262F40] hover:border-[#475569] rounded-md border border-[#28303F] transition-all cursor-pointer"
              title="Previous page"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={isBatchGeneratingVoices}
              onClick={() => void togglePlay()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] hover:shadow-[0_4px_16px_rgba(220,38,38,0.38)] hover:-translate-y-[1px] disabled:opacity-60 rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-4 h-4" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  {voiceEngine === 'ai' &&
                  voicedCount < project.pages.length &&
                  !isMuted
                    ? 'Generate Voice & Play'
                    : 'Play Preview'}
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => jumpPage(1)}
              className="p-2 text-slate-300 hover:text-white bg-[#1A202B] hover:bg-[#262F40] hover:border-[#475569] rounded-md border border-[#28303F] transition-all cursor-pointer"
              title="Next page"
            >
              <SkipForward className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              title={isMuted ? 'Unmute audio' : 'Mute audio'}
              className="p-2 text-slate-300 hover:text-white bg-[#1A202B] hover:bg-[#262F40] hover:border-[#475569] rounded-md border border-[#28303F] transition-all cursor-pointer"
            >
              {isMuted ? (
                <VolumeX className="w-4 h-4 text-slate-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-400" />
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Select Full Video Duration -> Auto-Generate All Scenes */}
            <div className="flex flex-wrap items-center gap-1.5 bg-[#1A202B] border border-[#28303F] rounded-md px-2 py-1">
              <span className="text-[11px] text-slate-400 whitespace-nowrap">
                Duration:
              </span>
              <select
                aria-label="Select full video duration to generate scenes"
                disabled={isGeneratingPages || isBatchGeneratingVoices}
                value={durationPreset}
                onChange={(e) => {
                  const val = e.target.value;
                  setDurationPreset(val);
                  if (val !== 'current' && val !== 'custom') {
                    setIsPlaying(false);
                    if (onGenerateForDuration) {
                      void onGenerateForDuration(Number(val)).finally(() =>
                        setDurationPreset('current')
                      );
                    }
                  }
                }}
                className="px-1.5 py-0.5 text-[11px] font-medium bg-[#0D1015] border border-[#2E384A] rounded text-slate-100 focus:outline-none focus:border-[#DC2626] disabled:opacity-50"
              >
                <option value="current">
                  Current ({Math.floor(totalDuration / 60)}:
                  {String(Math.round(totalDuration % 60)).padStart(2, '0')} ·{' '}
                  {project.pages.length} scenes)
                </option>
                <option value="30">0:30 Short (~4 scenes)</option>
                <option value="60">1:00 Reel (~7 scenes)</option>
                <option value="120">2:00 Video (~14 scenes)</option>
                <option value="180">3:00 Video (~21 scenes)</option>
                <option value="300">5:00 Video (~35 scenes)</option>
                <option value="465">7:45 Long (~55 scenes)</option>
                <option value="custom">Custom Min : Sec...</option>
              </select>

              {durationPreset === 'custom' && (
                <div className="flex items-center gap-1 pl-1 border-l border-[#2D3648]">
                  <input
                    type="number"
                    min={0}
                    max={20}
                    aria-label="Target minutes"
                    value={customMins}
                    onChange={(e) =>
                      setCustomMins(Math.max(0, Math.min(20, Number(e.target.value) || 0)))
                    }
                    className="w-10 px-1 py-0.5 text-[11px] font-mono tabular-nums text-center bg-[#0D1015] border border-[#2E384A] rounded text-slate-100"
                  />
                  <span className="text-[11px] text-slate-400">m</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    aria-label="Target seconds"
                    value={customSecs}
                    onChange={(e) =>
                      setCustomSecs(Math.max(0, Math.min(59, Number(e.target.value) || 0)))
                    }
                    className="w-10 px-1 py-0.5 text-[11px] font-mono tabular-nums text-center bg-[#0D1015] border border-[#2E384A] rounded text-slate-100"
                  />
                  <span className="text-[11px] text-slate-400">s</span>
                  <button
                    type="button"
                    disabled={
                      isGeneratingPages ||
                      isBatchGeneratingVoices ||
                      customMins * 60 + customSecs < 20
                    }
                    onClick={() => {
                      const secs = Math.max(20, customMins * 60 + customSecs);
                      setIsPlaying(false);
                      void onGenerateForDuration?.(secs);
                    }}
                    className="px-2 py-0.5 text-[11px] font-semibold bg-[#DC2626] hover:bg-[#B91C1C] text-white rounded disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    Generate ({calcScenesForDuration(Math.max(20, customMins * 60 + customSecs))}{' '}
                    scenes)
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-300">
              <span>{formatTimecode(currentTime)}</span>
              <span className="text-slate-600">/</span>
              <span className="text-slate-400">{formatTimecode(totalDuration)}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
