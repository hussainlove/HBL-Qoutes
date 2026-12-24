import React, { useRef, useState } from 'react';
import {
  FileText,
  History,
  Languages,
  Loader2,
  Mic,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  ACCENT_SWATCHES,
  ILLUSTRATION_OPTIONS,
  resolvePageGender,
  VOICE_OPTIONS,
} from '../constants/assets';
import {
  FontChoice,
  FreeVoiceTone,
  IllustrationPreset,
  PageVoiceGender,
  QuotePage,
  StudioProject,
  TtsProvider,
  UsedContentEntry,
  VoiceGenderMode,
  VoiceOption,
} from '../types/studio';
import { calcScenesForDuration } from '../utils/canvasRenderer';

export type InspectorTab = 'edit' | 'ai' | 'paste' | 'translate';

interface InspectorPanelProps {
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  project: StudioProject;
  selectedPage: QuotePage;
  onUpdateProject: (patch: Partial<StudioProject>) => void;
  onUpdatePage: (id: string, patch: Partial<QuotePage>) => void;
  onGenerateSingleVoice: (pageId: string) => Promise<void>;
  generatingPageVoiceId: string | null;
  onGenerateSingleScene: (pageId: string) => Promise<void>;
  generatingScenePageId: string | null;
  onAiGeneratePages: (opts: {
    topic: string;
    pageCount: number;
    language: string;
    tone: string;
    mode: 'replace' | 'append';
    targetDurationSeconds?: number;
  }) => Promise<void>;
  isGeneratingPages: boolean;
  generationProgressText?: string;
  onInstantSplitPaste: (rawText: string, mode: 'replace' | 'append') => void;
  onAiSplitPaste: (rawText: string, mode: 'replace' | 'append') => Promise<void>;
  isSplittingPaste: boolean;
  onTranslateAllPages: (opts: {
    targetLanguage: string;
    autoGenerateVoice: boolean;
  }) => Promise<void>;
  isTranslatingPages: boolean;
  onApplyDurationToAll: (seconds: number) => void;
  usedHistory: UsedContentEntry[];
  onLockCurrentToHistory: () => void;
  onRemoveHistoryEntry: (id: string) => void;
  onClearHistory: () => void;
}

const AI_PRESET_TOPICS = [
  { label: 'حضرت علیؓ کے سنہری اقوال', lang: 'Urdu', tone: 'aqwal-hazrat-ali' },
  { label: 'زندگی بدل دینے والی سنہری باتیں', lang: 'Urdu', tone: 'wisdom-quotes' },
  { label: 'معدہ اور قبض کے قدرتی اصول', lang: 'Urdu', tone: 'health-tips' },
  { label: 'دل کو سکون دینے والی اسلامی نصیحتیں', lang: 'Urdu', tone: 'islamic-reminders' },
  { label: 'کامیابی اور صبر کے اقوال زریں', lang: 'Urdu', tone: 'motivation-quotes' },
  { label: '5 Daily Habits for Mental Peace', lang: 'English', tone: 'wisdom-quotes' },
];

const TARGET_LANGUAGES = [
  'English',
  'Urdu (اردو)',
  'Urdu + Arabic',
  'Arabic (العربية)',
  'Hindi (हिन्दी)',
  'Hinglish',
  'Roman Urdu',
  'Turkish (Türkçe)',
  'Spanish (Español)',
  'French (Français)',
  'Punjabi (پنجابی)',
];

export function InspectorPanel({
  activeTab,
  onTabChange,
  project,
  selectedPage,
  onUpdateProject,
  onUpdatePage,
  onGenerateSingleVoice,
  generatingPageVoiceId,
  onGenerateSingleScene,
  generatingScenePageId,
  onAiGeneratePages,
  isGeneratingPages,
  generationProgressText = '',
  onInstantSplitPaste,
  onAiSplitPaste,
  isSplittingPaste,
  onTranslateAllPages,
  isTranslatingPages,
  onApplyDurationToAll,
  usedHistory,
  onLockCurrentToHistory,
  onRemoveHistoryEntry,
  onClearHistory,
}: InspectorPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const singleAudioCtxRef = useRef<AudioContext | null>(null);
  const singleSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const [isPlayingSingle, setIsPlayingSingle] = useState(false);

  // AI Writer state
  const [topic, setTopic] = useState('حضرت علیؓ کے سنہری اقوال اور زندگی کے سبق');
  const [aiGenMode, setAiGenMode] = useState<'duration' | 'pages'>('duration');
  const [pageCount, setPageCount] = useState(7);
  const [language, setLanguage] = useState('Urdu');
  const [tone, setTone] = useState('aqwal-hazrat-ali');
  const [aiMode, setAiMode] = useState<'replace' | 'append'>('replace');
  const [targetDurationPreset, setTargetDurationPreset] = useState<string>('180');
  const [customAiMins, setCustomAiMins] = useState(7);
  const [customAiSecs, setCustomAiSecs] = useState(44);
  const [showHistoryList, setShowHistoryList] = useState(false);

  // Paste Text state
  const [pastedText, setPastedText] = useState('');
  const [pasteMode, setPasteMode] = useState<'replace' | 'append'>('replace');

  // Translate state
  const [targetLanguage, setTargetLanguage] = useState('English');
  const [customLanguage, setCustomLanguage] = useState('');
  const [autoVoiceAfterTranslate, setAutoVoiceAfterTranslate] = useState(true);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdatePage(selectedPage.id, {
          illustration: 'custom',
          customImageUrl: reader.result,
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const togglePlaySingleAudio = async () => {
    if (isPlayingSingle) {
      if (singleSourceRef.current) {
        try {
          singleSourceRef.current.stop();
        } catch {
          // Ignore
        }
        singleSourceRef.current = null;
      }
      setIsPlayingSingle(false);
      return;
    }

    if (!selectedPage.audioBase64) return;
    try {
      if (!singleAudioCtxRef.current) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        singleAudioCtxRef.current = new Ctx();
      }
      const ctx = singleAudioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const binary = atob(selectedPage.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const buffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onended = () => setIsPlayingSingle(false);
      singleSourceRef.current = source;
      setIsPlayingSingle(true);
      source.start(0);
    } catch {
      setIsPlayingSingle(false);
    }
  };

  const effectiveTranslateLanguage =
    customLanguage.trim() || targetLanguage;

  return (
    <aside className="w-full lg:w-[368px] shrink-0 lg:min-h-0 bg-[#13171F] border-t lg:border-t-0 lg:border-l border-[#232934] flex flex-col lg:overflow-hidden">
      {/* Segmented Inspector Tabs */}
      <div className="p-2.5 border-b border-[#232934] shrink-0">
        <div className="grid grid-cols-4 gap-1 p-1 bg-[#0D1015] rounded-lg border border-[#232934]">
          <button
            type="button"
            onClick={() => onTabChange('edit')}
            className={`py-1.5 px-1.5 text-xs font-medium rounded-md transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'edit'
                ? 'bg-[#1E2430] text-white shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-[#161B25]'
            }`}
          >
            Edit
          </button>
          <button
            type="button"
            onClick={() => onTabChange('ai')}
            className={`inline-flex items-center justify-center gap-1 py-1.5 px-1.5 text-xs font-medium rounded-md transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'ai'
                ? 'bg-[#1E2430] text-white shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-[#161B25]'
            }`}
          >
            <Sparkles className="w-3 h-3 text-[#DC2626]" />
            AI
          </button>
          <button
            type="button"
            onClick={() => onTabChange('paste')}
            className={`inline-flex items-center justify-center gap-1 py-1.5 px-1.5 text-xs font-medium rounded-md transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'paste'
                ? 'bg-[#1E2430] text-white shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-[#161B25]'
            }`}
          >
            <FileText className="w-3 h-3" />
            Paste
          </button>
          <button
            type="button"
            onClick={() => onTabChange('translate')}
            className={`inline-flex items-center justify-center gap-1 py-1.5 px-1.5 text-xs font-medium rounded-md transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'translate'
                ? 'bg-[#1E2430] text-white shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-[#161B25]'
            }`}
          >
            <Languages className="w-3 h-3 text-emerald-400" />
            Lang
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-5">
        {activeTab === 'edit' && (
          <>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Page Headline (Any Language)
                </label>
                <input
                  type="text"
                  dir="auto"
                  value={selectedPage.headline}
                  onChange={(e) =>
                    onUpdatePage(selectedPage.id, { headline: e.target.value })
                  }
                  placeholder="معدہ خراب رہتا ہو!"
                  className="w-full px-3 py-2 text-sm bg-[#0D1015] border border-[#272F3E] rounded-md text-slate-100 focus:outline-none focus:border-[#DC2626] font-urdu"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Underline Color
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  {ACCENT_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.label}
                      type="button"
                      title={swatch.label}
                      onClick={() =>
                        onUpdatePage(selectedPage.id, {
                          accentColor: swatch.value,
                        })
                      }
                      className={`w-7 h-7 rounded-md border transition-transform cursor-pointer ${
                        selectedPage.accentColor === swatch.value
                          ? 'border-white scale-105'
                          : 'border-[#2E3748] opacity-80 hover:opacity-100'
                      }`}
                      style={{
                        backgroundColor:
                          swatch.value === 'transparent'
                            ? '#1A202B'
                            : swatch.value,
                      }}
                    >
                      {swatch.value === 'transparent' && (
                        <span className="text-[10px] text-slate-400">Off</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Quote / Tip Body Lines
                </label>
                <textarea
                  rows={3}
                  dir="auto"
                  value={selectedPage.body}
                  onChange={(e) =>
                    onUpdatePage(selectedPage.id, { body: e.target.value })
                  }
                  placeholder="تو کھانا کھاتے وقت ایک چیز کھا لیں&#10;نہ قبض ہوگی نہ گیس؟"
                  className="w-full px-3 py-2 text-sm bg-[#0D1015] border border-[#272F3E] rounded-md text-slate-100 focus:outline-none focus:border-[#DC2626] font-urdu leading-loose"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Typography Style
                </label>
                <select
                  value={project.fontFamily}
                  onChange={(e) =>
                    onUpdateProject({ fontFamily: e.target.value as FontChoice })
                  }
                  className="w-full px-3 py-2 text-xs bg-[#0D1015] border border-[#272F3E] rounded-md text-slate-200 focus:outline-none focus:border-[#DC2626]"
                >
                  <option value="noto-nastaliq">Noto Nastaliq Urdu + Playfair</option>
                  <option value="gulzar">Gulzar Editorial Urdu</option>
                  <option value="amiri">Amiri Classic Manuscript</option>
                  <option value="playfair">Playfair Serif + Nastaliq</option>
                </select>
              </div>
            </div>

            <div className="border-t border-[#232934] pt-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-300">
                  Page Scene Illustration
                </label>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={generatingScenePageId === selectedPage.id}
                    onClick={() => void onGenerateSingleScene(selectedPage.id)}
                    className="inline-flex items-center gap-1 text-xs text-amber-300 hover:text-amber-200 disabled:opacity-50 cursor-pointer"
                  >
                    {generatingScenePageId === selectedPage.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    AI Scene
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload
                  </button>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="hidden"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                {ILLUSTRATION_OPTIONS.map((opt) => {
                  const active = selectedPage.illustration === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        onUpdatePage(selectedPage.id, {
                          illustration: opt.id as IllustrationPreset,
                        })
                      }
                      className={`p-1.5 rounded-md border text-left transition-all cursor-pointer ${
                        active
                          ? 'bg-[#1D2430] border-[#DC2626] shadow-[0_0_10px_rgba(220,38,38,0.16)]'
                          : 'bg-[#0D1015] border-[#232934] hover:bg-[#171D28] hover:border-[#475569] hover:-translate-y-[1px]'
                      }`}
                    >
                      {opt.imageUrl ? (
                        <img
                          src={opt.imageUrl}
                          alt={opt.label}
                          referrerPolicy="no-referrer"
                          className="w-full h-14 object-cover rounded bg-[#F3E8D2]"
                        />
                      ) : (
                        <div className="w-full h-14 rounded bg-[#181D26] flex items-center justify-center text-xs text-slate-400">
                          Text Only
                        </div>
                      )}
                      <span className="mt-1 block text-[11px] text-slate-300 truncate">
                        {opt.label}
                      </span>
                    </button>
                  );
                })}

                {selectedPage.customImageUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePage(selectedPage.id, { illustration: 'custom' })
                    }
                    className={`p-1.5 rounded-md border text-left transition-all cursor-pointer ${
                      selectedPage.illustration === 'custom'
                        ? 'bg-[#1D2430] border-[#DC2626] shadow-[0_0_10px_rgba(220,38,38,0.16)]'
                        : 'bg-[#0D1015] border-[#232934] hover:bg-[#171D28] hover:border-[#475569] hover:-translate-y-[1px]'
                    }`}
                  >
                    <img
                      src={selectedPage.customImageUrl}
                      alt="Custom"
                      referrerPolicy="no-referrer"
                      className="w-full h-14 object-cover rounded bg-[#F3E8D2]"
                    />
                    <span className="mt-1 block text-[11px] text-slate-300 truncate">
                      Custom Upload
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Voiceover Studio */}
            <div className="border-t border-[#232934] pt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-200">
                  <Mic className="w-3.5 h-3.5 text-[#DC2626]" />
                  Voiceover Script
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedPage.syncVoiceWithText !== false}
                    onChange={(e) => {
                      const sync = e.target.checked;
                      const syncedScript = `${selectedPage.headline}${
                        selectedPage.headline && selectedPage.body ? ' ' : ''
                      }${selectedPage.body.replace(/\n+/g, ' ')}`.trim();
                      onUpdatePage(selectedPage.id, {
                        syncVoiceWithText: sync,
                        ...(sync
                          ? {
                              voiceoverScript: syncedScript,
                              audioBase64: undefined,
                              audioDuration: undefined,
                            }
                          : {}),
                      });
                    }}
                    className="accent-[#DC2626] w-3.5 h-3.5"
                  />
                  Match Screen Text
                </label>
              </div>

              <textarea
                rows={3}
                dir="auto"
                value={selectedPage.voiceoverScript}
                onChange={(e) =>
                  onUpdatePage(selectedPage.id, {
                    syncVoiceWithText: false,
                    voiceoverScript: e.target.value,
                    audioBase64: undefined,
                    audioDuration: undefined,
                  })
                }
                placeholder="Write or paste the spoken narration for this page..."
                className="w-full px-3 py-2 text-xs bg-[#0D1015] border border-[#272F3E] rounded-md text-slate-100 focus:outline-none focus:border-[#DC2626] leading-relaxed"
              />

              <div className="space-y-3 bg-[#0D1015] border border-[#232934] rounded-lg p-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-medium text-slate-300">
                    Voice Engine
                  </label>
                  <select
                    value={project.ttsProvider ?? 'gemini-ai'}
                    onChange={(e) =>
                      onUpdateProject({
                        ttsProvider: e.target.value as TtsProvider,
                      })
                    }
                    className="px-2 py-1 text-[11px] bg-[#161C26] border border-[#272F3E] rounded text-slate-200"
                  >
                    <option value="gemini-ai">Gemini AI (Pakistani Urdu · Studio)</option>
                    <option value="free-unlimited">Human Neural (Free · Unlimited)</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Video Voice Gender
                    </label>
                    <select
                      value={project.voiceGender ?? 'both'}
                      onChange={(e) =>
                        onUpdateProject({
                          voiceGender: e.target.value as VoiceGenderMode,
                        })
                      }
                      className="w-full px-2 py-1.5 text-xs bg-[#161C26] border border-[#272F3E] rounded-md text-slate-200"
                    >
                      <option value="both">Both (Male + Female)</option>
                      <option value="male">Male Only</option>
                      <option value="female">Female Only</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      This Scene Voice
                    </label>
                    <select
                      value={selectedPage.voiceGender ?? 'auto'}
                      onChange={(e) =>
                        onUpdatePage(selectedPage.id, {
                          voiceGender: e.target.value as PageVoiceGender,
                        })
                      }
                      className="w-full px-2 py-1.5 text-xs bg-[#161C26] border border-[#272F3E] rounded-md text-slate-200"
                    >
                      {(() => {
                        const pageIdx = Math.max(
                          0,
                          project.pages.findIndex((p) => p.id === selectedPage.id)
                        );
                        const defaultG = resolvePageGender(
                          { voiceGender: project.voiceGender },
                          { voiceGender: 'auto' },
                          pageIdx
                        );
                        return (
                          <option value="auto">
                            Auto ({defaultG === 'male' ? 'Male' : 'Female'})
                          </option>
                        );
                      })()}
                      <option value="male">Force Male</option>
                      <option value="female">Force Female</option>
                    </select>
                  </div>
                </div>

                {(project.ttsProvider ?? 'gemini-ai') === 'free-unlimited' ? (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Voice Tone
                      </label>
                      <select
                        value={project.freeVoiceTone ?? 'natural'}
                        onChange={(e) =>
                          onUpdateProject({
                            freeVoiceTone: e.target.value as FreeVoiceTone,
                          })
                        }
                        className="w-full px-2 py-1.5 text-xs bg-[#161C26] border border-[#272F3E] rounded-md text-slate-200"
                      >
                        <option value="natural">Natural Clear</option>
                        <option value="deep-narrator">Deep Narrator</option>
                        <option value="calm-slow">Calm & Slow</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Voice Accent
                      </label>
                      <select
                        value={project.ttsLanguage ?? 'auto'}
                        onChange={(e) =>
                          onUpdateProject({ ttsLanguage: e.target.value })
                        }
                        className="w-full px-2 py-1.5 text-xs bg-[#161C26] border border-[#272F3E] rounded-md text-slate-200"
                      >
                        <option value="auto">Auto Detect (Smart)</option>
                        <option value="ur">Urdu (اردو)</option>
                        <option value="ur-ar">Urdu + Arabic Mixed</option>
                        <option value="ar">Arabic (العربية)</option>
                        <option value="hi">Hindi (हिन्दी)</option>
                        <option value="hinglish">Hinglish (Hindi + EN)</option>
                        <option value="ur-latn">Roman Urdu</option>
                        <option value="en">English (en)</option>
                        <option value="tr">Turkish (tr)</option>
                        <option value="es">Spanish (es)</option>
                        <option value="fr">French (fr)</option>
                      </select>
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Gemini Narrator Voice
                    </label>
                    <select
                      value={project.voiceName}
                      onChange={(e) =>
                        onUpdateProject({
                          voiceName: e.target.value as VoiceOption,
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-[#161C26] border border-[#272F3E] rounded-md text-slate-200"
                    >
                      {VOICE_OPTIONS.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label} ({v.gender === 'male' ? 'Male' : 'Female'}) ·{' '}
                          {v.tone.split(',')[0]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Manual or Auto Page Duration */}
              <div className="bg-[#0D1015] border border-[#232934] rounded-lg p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-200">
                    Page Duration
                  </span>
                  <div className="inline-flex p-0.5 bg-[#161C26] rounded border border-[#272F3E]">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePage(selectedPage.id, { durationMode: 'auto' })
                      }
                      className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                        (selectedPage.durationMode ?? 'auto') === 'auto'
                          ? 'bg-[#DC2626] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Auto
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePage(selectedPage.id, {
                          durationMode: 'manual',
                          duration:
                            selectedPage.duration ||
                            (selectedPage.audioDuration
                              ? Math.ceil(selectedPage.audioDuration + 0.75)
                              : 5),
                        })
                      }
                      className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                        selectedPage.durationMode === 'manual'
                          ? 'bg-[#DC2626] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Manual
                    </button>
                  </div>
                </div>

                {selectedPage.durationMode === 'manual' || !selectedPage.audioDuration ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={1}
                        max={60}
                        step={0.5}
                        value={Math.min(60, selectedPage.duration || 5)}
                        onChange={(e) =>
                          onUpdatePage(selectedPage.id, {
                            durationMode: 'manual',
                            duration: Number(e.target.value),
                          })
                        }
                        className="flex-1 accent-[#DC2626]"
                      />
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={1}
                          max={300}
                          step={0.5}
                          value={selectedPage.duration || 5}
                          onChange={(e) =>
                            onUpdatePage(selectedPage.id, {
                              durationMode: 'manual',
                              duration: Math.max(1, Number(e.target.value) || 5),
                            })
                          }
                          className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums text-right bg-[#161C26] border border-[#272F3E] rounded text-slate-100"
                        />
                        <span className="text-[11px] text-slate-400">s</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onApplyDurationToAll(selectedPage.duration || 5)}
                      className="text-[11px] text-slate-400 hover:text-white underline underline-offset-2 cursor-pointer"
                    >
                      Apply {selectedPage.duration || 5}s to all pages
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                    Auto · {(selectedPage.audioDuration + 0.75).toFixed(1)}s (matches voiceover)
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={
                    generatingPageVoiceId === selectedPage.id ||
                    !selectedPage.voiceoverScript.trim()
                  }
                  onClick={() => void onGenerateSingleVoice(selectedPage.id)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] hover:shadow-[0_4px_16px_rgba(220,38,38,0.35)] hover:-translate-y-[1px] disabled:opacity-50 rounded-md transition-all cursor-pointer"
                >
                  {generatingPageVoiceId === selectedPage.id ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Generating Voiceover...
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5" />
                      {selectedPage.audioBase64
                        ? 'Regenerate Voiceover'
                        : 'Generate Voiceover'}
                    </>
                  )}
                </button>

                {selectedPage.audioBase64 && (
                  <button
                    type="button"
                    onClick={() => void togglePlaySingleAudio()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-100 bg-[#1E2430] hover:bg-[#273041] border border-[#2F384A] rounded-md cursor-pointer"
                  >
                    {isPlayingSingle ? (
                      <Square className="w-3.5 h-3.5 text-[#DC2626]" />
                    ) : (
                      <Play className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                    <span className="font-mono tabular-nums">
                      {(selectedPage.audioDuration ?? 0).toFixed(1)}s
                    </span>
                  </button>
                )}
              </div>
            </div>

            <div className="border-t border-[#232934] pt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Channel Watermark (Center & Footer)
                </label>
                <input
                  type="text"
                  value={project.channelWatermark}
                  onChange={(e) =>
                    onUpdateProject({ channelWatermark: e.target.value })
                  }
                  placeholder="e.g. HBL Quotes"
                  className="w-full px-3 py-1.5 text-xs bg-[#0D1015] border border-[#272F3E] rounded-md text-slate-200 focus:outline-none focus:border-[#DC2626]"
                />
              </div>

              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>Show Bottom Progress Bar</span>
                <input
                  type="checkbox"
                  checked={project.showProgressBar}
                  onChange={(e) =>
                    onUpdateProject({ showProgressBar: e.target.checked })
                  }
                  className="accent-[#DC2626] w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>Show 3s Opening Disclaimer</span>
                <input
                  type="checkbox"
                  checked={project.showDisclaimer !== false}
                  onChange={(e) =>
                    onUpdateProject({ showDisclaimer: e.target.checked })
                  }
                  className="accent-[#DC2626] w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>Page Turn Animation Sounds</span>
                <input
                  type="checkbox"
                  checked={project.showPageSounds !== false}
                  onChange={(e) =>
                    onUpdateProject({ showPageSounds: e.target.checked })
                  }
                  className="accent-[#DC2626] w-4 h-4"
                />
              </label>

              {project.showDisclaimer !== false && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Custom Disclaimer Text (Optional)
                  </label>
                  <textarea
                    rows={2}
                    dir="auto"
                    value={project.disclaimerText ?? ''}
                    onChange={(e) =>
                      onUpdateProject({ disclaimerText: e.target.value })
                    }
                    placeholder="Auto Urdu/English disclaimer (internet research & verify yourself)"
                    className="w-full px-2.5 py-1.5 text-xs bg-[#0D1015] border border-[#272F3E] rounded-md text-slate-200 focus:outline-none focus:border-[#DC2626] resize-none"
                  />
                </div>
              )}
            </div>
          </>
        )}

        {activeTab === 'ai' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                AI Multi-Page Script Writer
              </h3>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                Works on ANY topic — Hazrat Ali (R.A) Aqwal, Sunheri Batein,
                Hikmat &amp; Health, Islamic Reminders, Stories, or Motivation in
                any language.
              </p>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-slate-400">
                Quick Topics (Or Write Your Own Below)
              </span>
              <div className="grid grid-cols-1 gap-1.5">
                {AI_PRESET_TOPICS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setTopic(preset.label);
                      setLanguage(preset.lang);
                      setTone(preset.tone);
                    }}
                    dir="auto"
                    className="text-left px-2.5 py-1.5 text-xs text-slate-300 bg-[#0D1015] hover:bg-[#19202B] hover:border-[#475569] hover:text-white hover:translate-x-0.5 border border-[#232934] rounded-md transition-all cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Topic or Prompt (Any Subject)
              </label>
              <textarea
                rows={3}
                dir="auto"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. حضرت علی کے اقوال، سنہری باتیں، معدہ کی صحت، یا کوئی بھی موضوع"
                className="w-full px-3 py-2 text-sm bg-[#0D1015] border border-[#272F3E] rounded-md text-slate-100 focus:outline-none focus:border-[#DC2626]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Language
                </label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-[#0D1015] border border-[#272F3E] rounded-md text-slate-200"
                >
                  <option value="Urdu">Urdu (اردو)</option>
                  <option value="Urdu + Arabic">Urdu + Arabic</option>
                  <option value="Arabic">Arabic (العربية)</option>
                  <option value="Hindi">Hindi (हिन्दी)</option>
                  <option value="Hinglish">Hinglish</option>
                  <option value="Roman Urdu">Roman Urdu</option>
                  <option value="English">English</option>
                  <option value="Turkish">Turkish</option>
                  <option value="Spanish">Spanish</option>
                  <option value="French">French</option>
                  <option value="Bilingual Urdu + English">Urdu + English</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Category / Tone
                </label>
                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-[#0D1015] border border-[#272F3E] rounded-md text-slate-200"
                >
                  <option value="aqwal-hazrat-ali">Hazrat Ali (R.A) Aqwal</option>
                  <option value="wisdom-quotes">Sunheri Batein &amp; Wisdom</option>
                  <option value="health-tips">Health &amp; Hikmat</option>
                  <option value="islamic-reminders">Islamic Reminders</option>
                  <option value="motivation-quotes">Motivation &amp; Mindset</option>
                  <option value="storytelling">Short Moral Story</option>
                  <option value="general">Any Custom Topic</option>
                </select>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">
                  Generate By
                </span>
                <div className="inline-flex p-0.5 bg-[#0D1015] rounded border border-[#232934]">
                  <button
                    type="button"
                    onClick={() => setAiGenMode('duration')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                      aiGenMode === 'duration'
                        ? 'bg-[#DC2626] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Video Duration
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiGenMode('pages')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                      aiGenMode === 'pages'
                        ? 'bg-[#DC2626] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Page Count
                  </button>
                </div>
              </div>

              {aiGenMode === 'duration' ? (
                <div className="bg-[#0D1015] border border-[#232934] rounded-lg p-3 space-y-2.5">
                  <select
                    value={targetDurationPreset}
                    onChange={(e) => setTargetDurationPreset(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs bg-[#161C26] border border-[#272F3E] rounded-md text-slate-200"
                  >
                    <option value="30">0:30 Short (~4 scenes)</option>
                    <option value="60">1:00 Reel / Short (~7 scenes)</option>
                    <option value="120">2:00 Video (~14 scenes)</option>
                    <option value="180">3:00 Long Video (~21 scenes)</option>
                    <option value="300">5:00 Long Video (~35 scenes)</option>
                    <option value="465">7:45 Classic Long (~55 scenes)</option>
                    <option value="custom">Custom Min : Sec...</option>
                  </select>

                  {targetDurationPreset === 'custom' && (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={20}
                        value={customAiMins}
                        onChange={(e) =>
                          setCustomAiMins(
                            Math.max(0, Math.min(20, Number(e.target.value) || 0))
                          )
                        }
                        className="w-16 px-2 py-1.5 text-xs font-mono tabular-nums text-center bg-[#161C26] border border-[#272F3E] rounded text-slate-100"
                      />
                      <span className="text-xs text-slate-400">min</span>
                      <input
                        type="number"
                        min={0}
                        max={59}
                        value={customAiSecs}
                        onChange={(e) =>
                          setCustomAiSecs(
                            Math.max(0, Math.min(59, Number(e.target.value) || 0))
                          )
                        }
                        className="w-16 px-2 py-1.5 text-xs font-mono tabular-nums text-center bg-[#161C26] border border-[#272F3E] rounded text-slate-100"
                      />
                      <span className="text-xs text-slate-400">sec</span>
                    </div>
                  )}

                  {(() => {
                    const secs =
                      targetDurationPreset === 'custom'
                        ? Math.max(20, customAiMins * 60 + customAiSecs)
                        : Number(targetDurationPreset);
                    const scenes = calcScenesForDuration(secs);
                    const m = Math.floor(secs / 60);
                    const s = secs % 60;
                    return (
                      <p className="text-[11px] text-emerald-400 font-mono tabular-nums">
                        Will generate {scenes} unique scenes for {m}:
                        {String(s).padStart(2, '0')} (~{(secs / scenes).toFixed(1)}s/scene)
                      </p>
                    );
                  })()}
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-300">
                      Number of Pages
                    </label>
                    <span className="text-xs font-mono tabular-nums text-slate-200">
                      {pageCount} scenes
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={40}
                    value={pageCount}
                    onChange={(e) => setPageCount(Number(e.target.value))}
                    className="w-full accent-[#DC2626]"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0D1015] rounded-md border border-[#232934]">
              <button
                type="button"
                onClick={() => setAiMode('replace')}
                className={`py-1.5 text-xs font-medium rounded cursor-pointer ${
                  aiMode === 'replace'
                    ? 'bg-[#1E2430] text-white'
                    : 'text-slate-400'
                }`}
              >
                Replace All Pages
              </button>
              <button
                type="button"
                onClick={() => setAiMode('append')}
                className={`py-1.5 text-xs font-medium rounded cursor-pointer ${
                  aiMode === 'append'
                    ? 'bg-[#1E2430] text-white'
                    : 'text-slate-400'
                }`}
              >
                Append Pages
              </button>
            </div>

            {(() => {
              const targetSecs =
                aiGenMode === 'duration'
                  ? targetDurationPreset === 'custom'
                    ? Math.max(20, customAiMins * 60 + customAiSecs)
                    : Number(targetDurationPreset)
                  : undefined;
              const scenesToCreate = targetSecs
                ? calcScenesForDuration(targetSecs)
                : pageCount;
              const m = targetSecs ? Math.floor(targetSecs / 60) : 0;
              const s = targetSecs ? targetSecs % 60 : 0;

              return (
                <button
                  type="button"
                  disabled={isGeneratingPages || !topic.trim()}
                  onClick={() => {
                    void onAiGeneratePages({
                      topic,
                      pageCount: scenesToCreate,
                      language,
                      tone,
                      mode: aiMode,
                      targetDurationSeconds: targetSecs,
                    });
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] hover:shadow-[0_4px_16px_rgba(220,38,38,0.35)] hover:-translate-y-[1px] disabled:opacity-50 rounded-md transition-all cursor-pointer"
                >
                  {isGeneratingPages ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {generationProgressText || `Writing ${scenesToCreate} Unique Scenes...`}
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-4 h-4" />
                      {targetSecs
                        ? `Generate ${scenesToCreate} Scenes (${m}:${String(s).padStart(2, '0')})`
                        : `Generate ${scenesToCreate} Unique Scenes`}
                    </>
                  )}
                </button>
              );
            })()}

            {/* Anti-Repeat & Authenticity Guard */}
            <div className="bg-[#0D1015] border border-[#232934] rounded-lg p-3 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Authentic & Anti-Repeat Active</span>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {usedHistory.reduce((acc, v) => acc + v.items.length, 0)} saved
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Strictly generates factual, honest tips &amp; wisdom (no bluffing or
                fake claims) and blocks any quotes/remedies used in past videos.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onLockCurrentToHistory}
                  className="px-2.5 py-1 text-[11px] font-medium bg-[#1A202B] hover:bg-[#242C3B] text-slate-200 border border-[#2B3445] rounded cursor-pointer"
                >
                  Save Current Video to Memory
                </button>
                <button
                  type="button"
                  onClick={() => setShowHistoryList((s) => !s)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-400 hover:text-white cursor-pointer"
                >
                  <History className="w-3 h-3" />
                  {showHistoryList ? 'Hide History' : `View (${usedHistory.length})`}
                </button>
              </div>

              {showHistoryList && (
                <div className="pt-2 border-t border-[#232934] space-y-2 max-h-48 overflow-y-auto">
                  {usedHistory.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      No saved videos yet. Videos are saved automatically when you
                      generate or export MP4.
                    </p>
                  ) : (
                    <>
                      {usedHistory.map((entry) => (
                        <div
                          key={entry.id}
                          className="p-2 bg-[#13171F] border border-[#232934] rounded flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p
                              dir="auto"
                              className="text-[11px] font-medium text-slate-200 truncate"
                            >
                              {entry.title}
                            </p>
                            <p className="text-[10px] text-slate-500 font-mono tabular-nums">
                              {entry.items.length} pages ·{' '}
                              {new Date(entry.createdAt).toLocaleDateString()}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onRemoveHistoryEntry(entry.id)}
                            title="Remove from history"
                            className="p-1 text-slate-500 hover:text-red-400 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={onClearHistory}
                        className="text-[11px] text-red-400 hover:text-red-300 cursor-pointer"
                      >
                        Clear All History
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'paste' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Paste Quotes or Script
              </h3>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                Paste your own Urdu, English, Hindi, or Arabic quotes or articles.
                Separate blocks with blank lines for instant split, or let AI
                format headlines and voiceovers.
              </p>
            </div>

            <textarea
              rows={9}
              dir="auto"
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder={`معدہ خراب رہتا ہو!\nتو کھانا کھاتے وقت ایک چیز کھا لیں، نہ قبض ہوگی نہ گیس۔\n\nدل کی صحت کا راز\nصبح نہار منہ زیتون کا تیل اور انار کا استعمال کریں۔`}
              className="w-full px-3 py-2.5 text-sm bg-[#0D1015] border border-[#272F3E] rounded-md text-slate-100 focus:outline-none focus:border-[#DC2626] leading-relaxed"
            />

            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0D1015] rounded-md border border-[#232934]">
              <button
                type="button"
                onClick={() => setPasteMode('replace')}
                className={`py-1.5 text-xs font-medium rounded cursor-pointer ${
                  pasteMode === 'replace'
                    ? 'bg-[#1E2430] text-white'
                    : 'text-slate-400'
                }`}
              >
                Replace Project
              </button>
              <button
                type="button"
                onClick={() => setPasteMode('append')}
                className={`py-1.5 text-xs font-medium rounded cursor-pointer ${
                  pasteMode === 'append'
                    ? 'bg-[#1E2430] text-white'
                    : 'text-slate-400'
                }`}
              >
                Append Pages
              </button>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={!pastedText.trim()}
                onClick={() => {
                  onInstantSplitPaste(pastedText, pasteMode);
                  setPastedText('');
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-100 bg-[#1E2430] hover:bg-[#283142] border border-[#303A4D] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                Instant Split by Blank Lines
              </button>

              <button
                type="button"
                disabled={isSplittingPaste || !pastedText.trim()}
                onClick={() => void onAiSplitPaste(pastedText, pasteMode)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
              >
                {isSplittingPaste ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Formatting Pages...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    AI Format & Split into Pages
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {activeTab === 'translate' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Translate Same Content to Another Language
              </h3>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                Keep all {project.pages.length} book pages, illustrations, and
                formatting, and convert every headline, quote, and voiceover
                script into another language in one click.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-300">
                Choose Target Language
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {TARGET_LANGUAGES.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => {
                      setTargetLanguage(lang);
                      setCustomLanguage('');
                    }}
                    className={`px-2.5 py-2 text-xs font-medium rounded-md border text-left transition-all cursor-pointer ${
                      !customLanguage.trim() && targetLanguage === lang
                        ? 'bg-[#1D2430] border-[#DC2626] text-white'
                        : 'bg-[#0D1015] border-[#232934] text-slate-300 hover:bg-[#171D28] hover:border-[#475569] hover:text-white'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Or Type Any Custom Language
              </label>
              <input
                type="text"
                value={customLanguage}
                onChange={(e) => setCustomLanguage(e.target.value)}
                placeholder="e.g. Indonesian, German, Bengali, Pashto..."
                className="w-full px-3 py-2 text-xs bg-[#0D1015] border border-[#272F3E] rounded-md text-slate-100 focus:outline-none focus:border-[#DC2626]"
              />
            </div>

            <label className="flex items-center justify-between gap-2 text-xs text-slate-300 bg-[#0D1015] p-3 rounded-md border border-[#232934] cursor-pointer">
              <span>Also regenerate AI Voiceovers after translating</span>
              <input
                type="checkbox"
                checked={autoVoiceAfterTranslate}
                onChange={(e) => setAutoVoiceAfterTranslate(e.target.checked)}
                className="accent-[#DC2626] w-4 h-4 shrink-0"
              />
            </label>

            <button
              type="button"
              disabled={isTranslatingPages || !effectiveTranslateLanguage}
              onClick={() =>
                void onTranslateAllPages({
                  targetLanguage: effectiveTranslateLanguage,
                  autoGenerateVoice: autoVoiceAfterTranslate,
                })
              }
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] hover:shadow-[0_4px_16px_rgba(220,38,38,0.35)] hover:-translate-y-[1px] disabled:opacity-50 rounded-md transition-all cursor-pointer"
            >
              {isTranslatingPages ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Translating {project.pages.length} Pages...
                </>
              ) : (
                <>
                  <Languages className="w-4 h-4" />
                  Convert All Pages to {effectiveTranslateLanguage}
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
