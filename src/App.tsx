import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Film, X } from 'lucide-react';
import {
  DEFAULT_PROJECT,
  resolvePageGender,
  VOICE_OPTIONS,
} from './constants/assets';
import { ExportModal } from './components/ExportModal';
import { InspectorPanel, InspectorTab } from './components/InspectorPanel';
import { PagesRail } from './components/PagesRail';
import { PreviewVoiceEngine, StagePreview } from './components/StagePreview';
import {
  IllustrationPreset,
  QuotePage,
  StudioProject,
  UsedContentEntry,
} from './types/studio';
import {
  calcScenesForDuration,
  INTRO_TOTAL_DURATION,
  isRTLText,
} from './utils/canvasRenderer';
import {
  clearUsedHistory,
  flattenExcludedContent,
  loadUsedHistory,
  recordProjectInHistory,
  removeHistoryEntry,
} from './utils/historyStore';
import { apiPostJson } from './utils/apiHelper';
import { ExportFps, ExportResolution } from './utils/mp4Exporter';
import { renderCache, RenderCacheSnapshot } from './utils/renderCache';

const STORAGE_KEY = 'kitab_reel_project_v3';
const EXPORT_PREFS_KEY = 'kitab_reel_export_prefs_v1';

function loadExportPrefs(): { resolution: ExportResolution; fps: ExportFps } {
  try {
    const raw = localStorage.getItem(EXPORT_PREFS_KEY);
    if (!raw) return { resolution: '1080p', fps: 30 };
    const parsed = JSON.parse(raw);
    const resolution: ExportResolution =
      parsed.resolution === '480p' || parsed.resolution === '720p' || parsed.resolution === '1080p'
        ? parsed.resolution
        : '1080p';
    const fps: ExportFps =
      parsed.fps === 24 || parsed.fps === 30 || parsed.fps === 60 ? parsed.fps : 30;
    return { resolution, fps };
  } catch {
    return { resolution: '1080p', fps: 30 };
  }
}

function buildSyncedScript(headline: string, body: string): string {
  const h = headline.trim();
  const b = body
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' ');
  if (!h) return b;
  if (!b) return h;
  const hasEndPunct = /[.!؟۔?!]$/.test(h);
  const sep = hasEndPunct ? ' ' : isRTLText(h) ? '۔ ' : '. ';
  return `${h}${sep}${b}`;
}

const VOICE_ENGINE_VERSION = 'v8';
const VOICE_VER_KEY = 'kitab_reel_voice_engine_ver';

function loadSavedProject(): StudioProject {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PROJECT;
    const parsed = JSON.parse(raw) as StudioProject;
    if (Array.isArray(parsed.pages) && parsed.pages.length > 0) {
      if (!parsed.channelWatermark || parsed.channelWatermark === 'Hikmat & Quotes') {
        parsed.channelWatermark = 'HBL Quotes';
      }
      // Upgrade saved projects once to Gemini AI Pakistani Urdu studio voice (v8) & clear old cached audio
      if (localStorage.getItem(VOICE_VER_KEY) !== VOICE_ENGINE_VERSION) {
        const forceAutoGender =
          parsed.voiceGender === 'male' || parsed.voiceGender === 'female';
        parsed.ttsProvider = 'gemini-ai';
        parsed.voiceStyle =
          'Warm, calm, authentic Pakistani Urdu studio narrator with crisp pronunciation';
        parsed.pages = parsed.pages.map((p) => ({
          ...p,
          ...(forceAutoGender ? { voiceGender: 'auto' as const } : {}),
          audioBase64: undefined,
          audioDuration: undefined,
        }));
        try {
          localStorage.setItem(VOICE_VER_KEY, VOICE_ENGINE_VERSION);
        } catch {
          // Ignore
        }
      }
      return parsed;
    }
    return DEFAULT_PROJECT;
  } catch {
    return DEFAULT_PROJECT;
  }
}

function makeId(): string {
  return `page-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

const VALID_ILLUSTRATIONS: IllustrationPreset[] = [
  'digestive',
  'herbal',
  'heart',
  'wisdom',
  'none',
];

function sanitizeIllustration(val: string | undefined): IllustrationPreset {
  if (val && VALID_ILLUSTRATIONS.includes(val as IllustrationPreset)) {
    return val as IllustrationPreset;
  }
  return 'wisdom';
}

export default function App() {
  const [project, setProject] = useState<StudioProject>(loadSavedProject);
  const projectRef = useRef(project);
  projectRef.current = project;

  const [selectedPageId, setSelectedPageId] = useState<string>(
    () => project.pages[0]?.id ?? DEFAULT_PROJECT.pages[0].id
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('edit');
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [voiceEngine, setVoiceEngine] = useState<PreviewVoiceEngine>('ai');
  const [exportResolution, setExportResolution] = useState<ExportResolution>(
    () => loadExportPrefs().resolution
  );
  const [exportFps, setExportFps] = useState<ExportFps>(() => loadExportPrefs().fps);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [isExportingMp4, setIsExportingMp4] = useState(false);
  const [cacheSnapshot, setCacheSnapshot] = useState<RenderCacheSnapshot>(() =>
    renderCache.getSnapshot()
  );

  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [generatingPageVoiceId, setGeneratingPageVoiceId] = useState<string | null>(null);
  const [isBatchGeneratingVoices, setIsBatchGeneratingVoices] = useState(false);
  const [voiceProgressText, setVoiceProgressText] = useState('');
  const [isGeneratingPages, setIsGeneratingPages] = useState(false);
  const [generationProgressText, setGenerationProgressText] = useState('');
  const [isSplittingPaste, setIsSplittingPaste] = useState(false);
  const [isTranslatingPages, setIsTranslatingPages] = useState(false);
  const [generatingScenePageId, setGeneratingScenePageId] = useState<string | null>(null);
  const [usedHistory, setUsedHistory] = useState<UsedContentEntry[]>(() => {
    const existing = loadUsedHistory();
    if (existing.length === 0) {
      return recordProjectInHistory(DEFAULT_PROJECT);
    }
    return existing;
  });

  // Persist project text/settings safely in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    } catch {
      try {
        const slim: StudioProject = {
          ...project,
          pages: project.pages.map((p) => ({
            ...p,
            audioBase64: undefined,
            audioDuration: undefined,
          })),
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
      } catch {
        try {
          const ultraSlim: StudioProject = {
            ...project,
            pages: project.pages.map((p) => ({
              ...p,
              audioBase64: undefined,
              audioDuration: undefined,
              customImageUrl: undefined,
              illustration:
                p.illustration === 'custom' ? 'wisdom' : p.illustration,
            })),
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(ultraSlim));
        } catch {
          // Ignore storage errors
        }
      }
    }
  }, [project]);

  useEffect(() => {
    try {
      localStorage.setItem(
        EXPORT_PREFS_KEY,
        JSON.stringify({ resolution: exportResolution, fps: exportFps })
      );
    } catch {
      // Ignore storage errors
    }
  }, [exportResolution, exportFps]);

  useEffect(() => {
    return renderCache.subscribe(setCacheSnapshot);
  }, []);

  useEffect(() => {
    renderCache.setPaused(
      isPreviewPlaying ||
        isExportingMp4 ||
        isGeneratingPages ||
        isBatchGeneratingVoices
    );
  }, [
    isPreviewPlaying,
    isExportingMp4,
    isGeneratingPages,
    isBatchGeneratingVoices,
  ]);

  useEffect(() => {
    renderCache.sync(project, exportResolution, exportFps);
  }, [project, exportResolution, exportFps]);

  const selectedPage =
    project.pages.find((p) => p.id === selectedPageId) ?? project.pages[0];

  const updateProject = (patch: Partial<StudioProject>) => {
    setProject((prev) => {
      const voiceChanged =
        (patch.ttsProvider && patch.ttsProvider !== prev.ttsProvider) ||
        (patch.freeVoiceTone && patch.freeVoiceTone !== prev.freeVoiceTone) ||
        (patch.voiceGender && patch.voiceGender !== prev.voiceGender) ||
        (patch.ttsLanguage !== undefined && patch.ttsLanguage !== prev.ttsLanguage) ||
        (patch.voiceName && patch.voiceName !== prev.voiceName) ||
        (patch.voiceStyle !== undefined && patch.voiceStyle !== prev.voiceStyle);
      const resetPerPageGender =
        (patch.voiceGender === 'male' || patch.voiceGender === 'female') &&
        patch.voiceGender !== prev.voiceGender;
      return {
        ...prev,
        ...patch,
        ...(voiceChanged
          ? {
              pages: prev.pages.map((p) => ({
                ...p,
                ...(resetPerPageGender ? { voiceGender: 'auto' as const } : {}),
                audioBase64: undefined,
                audioDuration: undefined,
              })),
            }
          : {}),
      };
    });
  };

  const updatePage = (id: string, patch: Partial<QuotePage>) => {
    setProject((prev) => ({
      ...prev,
      pages: prev.pages.map((p) => {
        if (p.id !== id) return p;
        const next = { ...p, ...patch };
        const textChanged =
          patch.headline !== undefined || patch.body !== undefined;
        const voiceGenderChanged =
          patch.voiceGender !== undefined && patch.voiceGender !== p.voiceGender;
        if (textChanged && next.syncVoiceWithText !== false) {
          next.voiceoverScript = buildSyncedScript(next.headline, next.body);
          next.audioBase64 = undefined;
          next.audioDuration = undefined;
        } else if (voiceGenderChanged) {
          next.audioBase64 = undefined;
          next.audioDuration = undefined;
        }
        return next;
      }),
    }));
  };

  const handleAddPage = () => {
    const newPage: QuotePage = {
      id: makeId(),
      headline: 'نیا صفحہ',
      body: 'اپنا قول یا پیغام یہاں لکھیں\nدوسری سطر یہاں شامل کریں',
      voiceoverScript: 'اپنا قول یا پیغام یہاں لکھیں',
      illustration: 'wisdom',
      accentColor: '#DC2626',
      duration: 5,
    };
    setProject((prev) => ({ ...prev, pages: [...prev.pages, newPage] }));
    setSelectedPageId(newPage.id);
    setInspectorTab('edit');
  };

  const handleDuplicatePage = (id: string) => {
    const idx = project.pages.findIndex((p) => p.id === id);
    if (idx === -1) return;
    const copy: QuotePage = {
      ...project.pages[idx],
      id: makeId(),
    };
    const nextPages = [...project.pages];
    nextPages.splice(idx + 1, 0, copy);
    setProject((prev) => ({ ...prev, pages: nextPages }));
    setSelectedPageId(copy.id);
  };

  const handleDeletePage = (id: string) => {
    if (project.pages.length <= 1) return;
    const idx = project.pages.findIndex((p) => p.id === id);
    const nextPages = project.pages.filter((p) => p.id !== id);
    setProject((prev) => ({ ...prev, pages: nextPages }));
    if (selectedPageId === id) {
      const nextTarget = nextPages[Math.min(idx, nextPages.length - 1)];
      if (nextTarget) setSelectedPageId(nextTarget.id);
    }
  };

  const handleMovePage = (id: string, direction: 'up' | 'down') => {
    const idx = project.pages.findIndex((p) => p.id === id);
    if (idx === -1) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= project.pages.length) return;
    const nextPages = [...project.pages];
    const [moved] = nextPages.splice(idx, 1);
    nextPages.splice(targetIdx, 0, moved);
    setProject((prev) => ({ ...prev, pages: nextPages }));
  };

  const requestTtsForPage = async (
    page: QuotePage,
    proj: StudioProject,
    pageIndex: number
  ): Promise<{
    audioBase64: string;
    durationSeconds: number;
  }> => {
    const textToSpeak =
      page.voiceoverScript.trim() ||
      `${page.headline} ${page.body}`.trim();
    const resolvedGender = resolvePageGender(proj, page, pageIndex);

    // Pick a matching Gemini prebuilt voice if gender doesn't match selected voiceName
    const selectedGeminiMeta = VOICE_OPTIONS.find((v) => v.id === proj.voiceName);
    let geminiVoice = proj.voiceName;
    if (!selectedGeminiMeta || selectedGeminiMeta.gender !== resolvedGender) {
      geminiVoice = resolvedGender === 'female' ? 'Kore' : 'Charon';
    }

    const data = await apiPostJson<{ audioBase64: string; durationSeconds: number }>('/api/ai/tts', {
      text: textToSpeak,
      provider: proj.ttsProvider ?? 'gemini-ai',
      freeTone: proj.freeVoiceTone ?? 'natural',
      voiceGender: resolvedGender,
      language: proj.ttsLanguage ?? 'auto',
      voiceName: geminiVoice,
      style: proj.voiceStyle,
    });
    return data;
  };

  const handleGenerateSingleVoice = async (pageId: string) => {
    const idx = project.pages.findIndex((p) => p.id === pageId);
    const target = project.pages[idx];
    if (!target) return;
    setErrorBanner(null);
    setGeneratingPageVoiceId(pageId);
    try {
      const { audioBase64, durationSeconds } = await requestTtsForPage(
        target,
        projectRef.current,
        idx
      );
      updatePage(pageId, {
        audioBase64,
        audioDuration: durationSeconds,
      });
    } catch (err: unknown) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Failed to generate voiceover.'
      );
    } finally {
      setGeneratingPageVoiceId(null);
    }
  };

  const generateVoicesForList = async (
    pagesList: QuotePage[],
    forceAll = false
  ): Promise<boolean> => {
    setErrorBanner(null);
    setIsBatchGeneratingVoices(true);
    try {
      const missing = pagesList.filter((p) => !p.audioBase64);
      const targets = forceAll || missing.length === 0 ? pagesList : missing;
      const snap = projectRef.current;
      const concurrency =
        (snap.ttsProvider ?? 'gemini-ai') === 'free-unlimited' ? 2 : 1;

      let completed = 0;
      let nextIdx = 0;

      const worker = async () => {
        while (nextIdx < targets.length) {
          const idx = nextIdx++;
          const p = targets[idx];
          const realIdx = snap.pages.findIndex((item) => item.id === p.id);
          const { audioBase64, durationSeconds } = await requestTtsForPage(
            p,
            snap,
            realIdx >= 0 ? realIdx : idx
          );
          completed++;
          setVoiceProgressText(`Voicing scene ${completed} / ${targets.length}`);
          updatePage(p.id, {
            audioBase64,
            audioDuration: durationSeconds,
          });
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(concurrency, targets.length) }, () => worker())
      );
      return true;
    } catch (err: unknown) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Batch voiceover generation failed.'
      );
      return false;
    } finally {
      setIsBatchGeneratingVoices(false);
      setVoiceProgressText('');
    }
  };

  const handleApplyDurationToAll = (seconds: number) => {
    const safeSec = Math.max(1, Math.min(300, seconds));
    setProject((prev) => ({
      ...prev,
      pages: prev.pages.map((p) => ({
        ...p,
        durationMode: 'manual',
        duration: safeSec,
      })),
    }));
  };

  const handleGenerateAllVoices = async (): Promise<boolean> => {
    return generateVoicesForList(projectRef.current.pages, false);
  };

  const requestSceneImageForPage = async (
    scenePrompt: string
  ): Promise<{ imageUrl: string | null; quotaReached?: boolean }> => {
    try {
      const res = await apiPostJson<{ imageUrl: string | null; quotaReached?: boolean }>(
        '/api/ai/scene-image',
        { scenePrompt }
      );
      return res;
    } catch {
      return { imageUrl: null };
    }
  };

  const handleGenerateSingleScene = async (pageId: string) => {
    const target = project.pages.find((p) => p.id === pageId);
    if (!target) return;
    const prompt =
      target.scenePrompt?.trim() ||
      `Vintage book illustration representing: ${target.headline} ${target.body}`.slice(
        0,
        140
      );
    setGeneratingScenePageId(pageId);
    try {
      const res = await requestSceneImageForPage(prompt);
      if (res.imageUrl) {
        updatePage(pageId, {
          illustration: 'custom',
          customImageUrl: res.imageUrl,
          scenePrompt: prompt,
        });
      } else if (res.quotaReached) {
        setErrorBanner(
          'AI Scene image daily free-tier limit reached; keeping preset book illustration.'
        );
      }
    } finally {
      setGeneratingScenePageId(null);
    }
  };

  const applyGeneratedPages = (
    rawPages: Array<{
      headline?: string;
      body?: string;
      voiceoverScript?: string;
      illustration?: string;
      scenePrompt?: string;
    }>,
    mode: 'replace' | 'append',
    defaultPageDuration = 6
  ): QuotePage[] => {
    if (!Array.isArray(rawPages) || rawPages.length === 0) {
      throw new Error('No pages were returned.');
    }
    const created: QuotePage[] = rawPages.map((item) => {
      const headline = String(item.headline ?? '').trim();
      const body = String(item.body ?? '').trim();
      return {
        id: makeId(),
        headline,
        body,
        voiceoverScript: buildSyncedScript(headline, body),
        syncVoiceWithText: true,
        illustration: sanitizeIllustration(item.illustration),
        scenePrompt: String(item.scenePrompt ?? '').trim() || undefined,
        accentColor: '#DC2626',
        duration: defaultPageDuration,
        durationMode: 'auto',
      };
    });

    setProject((prev) => ({
      ...prev,
      pages: mode === 'replace' ? created : [...prev.pages, ...created],
    }));
    setSelectedPageId(created[0].id);
    setInspectorTab('edit');
    return created;
  };

  const handleAiGeneratePages = async (opts: {
    topic: string;
    pageCount: number;
    language: string;
    tone: string;
    mode: 'replace' | 'append';
    targetDurationSeconds?: number;
  }) => {
    setErrorBanner(null);
    setIsGeneratingPages(true);
    try {
      // Save current project into Anti-Repeat memory before generating new scenes
      const historyAfterSavingCurrent = recordProjectInHistory(projectRef.current);
      setUsedHistory(historyAfterSavingCurrent);

      const baseExcluded = flattenExcludedContent(
        historyAfterSavingCurrent,
        projectRef.current.pages
      );

      const totalScenes = opts.targetDurationSeconds
        ? calcScenesForDuration(opts.targetDurationSeconds)
        : Math.max(2, Math.min(40, opts.pageCount || 5));
      const perSceneDuration = opts.targetDurationSeconds
        ? Math.max(4, Number((opts.targetDurationSeconds / totalScenes).toFixed(1)))
        : 6;

      const chunkSize = 12;
      const allGenerated: Array<{
        headline?: string;
        body?: string;
        voiceoverScript?: string;
        illustration?: string;
        scenePrompt?: string;
      }> = [];

      while (allGenerated.length < totalScenes) {
        const remaining = totalScenes - allGenerated.length;
        const batchCount = Math.min(chunkSize, remaining);
        const startNum = allGenerated.length + 1;
        const endNum = allGenerated.length + batchCount;

        setGenerationProgressText(
          `Writing pages ${startNum}–${endNum} of ${totalScenes}...`
        );

        const batchExcluded = [
          ...allGenerated.map((p) => ({
            headline: String(p.headline ?? '').trim(),
            body: String(p.body ?? '').trim(),
          })),
          ...baseExcluded,
        ].slice(0, 150);

        const data = await apiPostJson<{ pages: any[] }>('/api/ai/generate-pages', {
          topic: opts.topic,
          pageCount: batchCount,
          language: opts.language,
          tone: opts.tone,
          targetDurationSeconds: opts.targetDurationSeconds
            ? Math.round(batchCount * perSceneDuration)
            : undefined,
          excludedContent: batchExcluded,
        });
        const batchPages = Array.isArray(data.pages) ? data.pages : [];
        if (batchPages.length === 0) break;
        allGenerated.push(...batchPages);
      }

      if (allGenerated.length === 0) {
        throw new Error('No scenes were generated.');
      }

      let createdPages = applyGeneratedPages(allGenerated, opts.mode, perSceneDuration);

      // Helper to generate matching AI scenes + synchronized voiceovers for a list of pages
      const enrichScenesAndVoices = async (
        targetPages: QuotePage[],
        startIndexOffset: number,
        projSnap: StudioProject
      ) => {
        // 1. Matching Scene Visuals (gracefully falls back to preset if quota limit hits)
        let imageQuotaHit = false;
        let imgDone = 0;
        let imgNext = 0;
        const imgWorker = async () => {
          while (imgNext < targetPages.length && !imageQuotaHit) {
            const idx = imgNext++;
            const p = targetPages[idx];
            if (!p.scenePrompt) {
              imgDone++;
              continue;
            }
            const imgRes = await requestSceneImageForPage(p.scenePrompt);
            imgDone++;
            if (imgRes.quotaReached) {
              imageQuotaHit = true;
              break;
            }
            setGenerationProgressText(
              `Creating visual scene ${imgDone} / ${targetPages.length}...`
            );
            if (imgRes.imageUrl) {
              p.illustration = 'custom';
              p.customImageUrl = imgRes.imageUrl;
              updatePage(p.id, {
                illustration: 'custom',
                customImageUrl: imgRes.imageUrl,
              });
            }
          }
        };
        await Promise.all([imgWorker(), imgWorker()]);

        // 2. Same-text Synchronized Voiceover for all generated pages
        const voiceConc =
          (projSnap.ttsProvider ?? 'gemini-ai') === 'free-unlimited' ? 2 : 1;
        let vDone = 0;
        let vNext = 0;
        const voiceWorker = async () => {
          while (vNext < targetPages.length) {
            const idx = vNext++;
            const p = targetPages[idx];
            try {
              const ttsRes = await requestTtsForPage(
                p,
                projSnap,
                startIndexOffset + idx
              );
              vDone++;
              setGenerationProgressText(
                `Generating voiceover ${vDone} / ${targetPages.length}...`
              );
              p.audioBase64 = ttsRes.audioBase64;
              p.audioDuration = ttsRes.durationSeconds;
              updatePage(p.id, {
                audioBase64: ttsRes.audioBase64,
                audioDuration: ttsRes.durationSeconds,
              });
            } catch {
              vDone++;
            }
          }
        };
        await Promise.all(
          Array.from(
            { length: Math.min(voiceConc, targetPages.length) },
            () => voiceWorker()
          )
        );
      };

      await enrichScenesAndVoices(createdPages, 0, projectRef.current);

      // 3. Calibrate against Full Video Target Duration (top-up extra scenes if noticeably short, and smooth pause padding)
      if (opts.targetDurationSeconds && opts.mode === 'replace') {
        const introOffset =
          projectRef.current.showDisclaimer !== false ? INTRO_TOTAL_DURATION : 0;
        const speechTarget = Math.max(10, opts.targetDurationSeconds - introOffset);
        const calcVoicedSum = (list: QuotePage[]) =>
          list.reduce((sum, p) => sum + ((p.audioDuration ?? p.duration ?? 6) + 0.75), 0);

        let actualTotal = calcVoicedSum(createdPages);
        const shortfall = speechTarget - actualTotal;

        if (shortfall > 14 && createdPages.length < 80) {
          const avgPerScene = Math.max(4, actualTotal / createdPages.length);
          const extraNeeded = Math.min(
            15,
            80 - createdPages.length,
            Math.max(1, Math.round(shortfall / avgPerScene))
          );
          if (extraNeeded > 0) {
            setGenerationProgressText(
              `Adding ${extraNeeded} extra scenes to match full duration...`
            );
            const extraExcluded = [
              ...createdPages.map((p) => ({
                headline: p.headline,
                body: p.body,
              })),
              ...baseExcluded,
            ].slice(0, 150);

            try {
              const extraData = await apiPostJson<{ pages: any[] }>('/api/ai/generate-pages', {
                topic: opts.topic,
                pageCount: extraNeeded,
                language: opts.language,
                tone: opts.tone,
                targetDurationSeconds: Math.round(extraNeeded * avgPerScene),
                excludedContent: extraExcluded,
              });
              if (Array.isArray(extraData.pages) && extraData.pages.length > 0) {
                  const extraCreated = applyGeneratedPages(
                    extraData.pages,
                    'append',
                    perSceneDuration
                  );
                  await enrichScenesAndVoices(
                    extraCreated,
                    createdPages.length,
                    projectRef.current
                  );
                  createdPages = [...createdPages, ...extraCreated];
                }
            } catch {
              // Keep existing pages if top-up fails
            }
          }
        }

        // Gently adjust breathing pause between page turns so total length matches target cleanly
        const rawSpeechSum = createdPages.reduce(
          (sum, p) => sum + (p.audioDuration ?? p.duration ?? 6),
          0
        );
        const delta = speechTarget - rawSpeechSum;
        const pausePerScene =
          delta > 0
            ? Math.max(0.45, Math.min(2.0, delta / createdPages.length))
            : 0.45;

        const idSet = new Set(createdPages.map((p) => p.id));
        setProject((prev) => ({
          ...prev,
          pages: prev.pages.map((p) =>
            idSet.has(p.id) && p.audioDuration
              ? {
                  ...p,
                  durationMode: 'manual',
                  duration: Number((p.audioDuration + pausePerScene).toFixed(2)),
                }
              : p
          ),
        }));
      }

      // Update project metadata and immediately record in Anti-Repeat memory
      setProject((prev) => {
        const nextProject: StudioProject = {
          ...prev,
          title: opts.topic,
          aiTopic: opts.topic,
          aiLanguage: opts.language,
          aiTone: opts.tone,
          videoDurationMode: 'auto',
          targetVideoDuration: opts.targetDurationSeconds,
        };
        const updatedHist = recordProjectInHistory(nextProject);
        setUsedHistory(updatedHist);
        return nextProject;
      });
    } catch (err: unknown) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Failed to generate AI pages.'
      );
    } finally {
      setIsGeneratingPages(false);
      setGenerationProgressText('');
    }
  };

  const handleGenerateForDuration = async (targetSeconds: number) => {
    const snap = projectRef.current;
    const sampleText = snap.pages
      .map((p) => `${p.headline} ${p.body}`)
      .join(' ')
      .trim();
    const detectedLang =
      snap.aiLanguage ||
      (snap.ttsLanguage === 'en'
        ? 'English'
        : snap.ttsLanguage === 'hi'
        ? 'Hindi'
        : snap.ttsLanguage === 'ar'
        ? 'Arabic'
        : isRTLText(sampleText)
        ? 'Urdu'
        : /[\u0900-\u097F]/.test(sampleText)
        ? 'Hindi'
        : 'English');

    const inferredTopic =
      snap.aiTopic ||
      snap.title ||
      snap.pages[0]?.headline ||
      'Health & Wisdom Quotes';
    const inferredTone = snap.aiTone || 'health-tips';
    const sceneCount = calcScenesForDuration(targetSeconds);

    await handleAiGeneratePages({
      topic: inferredTopic,
      pageCount: sceneCount,
      language: detectedLang,
      tone: inferredTone,
      mode: 'replace',
      targetDurationSeconds: targetSeconds,
    });
  };

  const handleInstantSplitPaste = (
    rawText: string,
    mode: 'replace' | 'append'
  ) => {
    const blocks = rawText
      .split(/\n\s*\n+/)
      .map((b) => b.trim())
      .filter(Boolean);
    if (blocks.length === 0) return;

    const presets: IllustrationPreset[] = ['digestive', 'herbal', 'heart', 'wisdom'];
    const created: QuotePage[] = blocks.map((block, i) => {
      const lines = block
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const headline = lines.length > 1 ? lines[0] : '';
      const body = lines.length > 1 ? lines.slice(1).join('\n') : lines[0];
      return {
        id: makeId(),
        headline,
        body,
        voiceoverScript: lines.join(' '),
        illustration: presets[i % presets.length],
        accentColor: '#DC2626',
        duration: 5.5,
      };
    });

    setProject((prev) => ({
      ...prev,
      pages: mode === 'replace' ? created : [...prev.pages, ...created],
    }));
    setSelectedPageId(created[0].id);
    setInspectorTab('edit');
  };

  const handleAiSplitPaste = async (
    rawText: string,
    mode: 'replace' | 'append'
  ) => {
    setErrorBanner(null);
    setIsSplittingPaste(true);
    try {
      const data = await apiPostJson<{ pages: any[] }>('/api/ai/split-text', { text: rawText });
      applyGeneratedPages(data.pages, mode);
    } catch (err: unknown) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Failed to split pasted text.'
      );
    } finally {
      setIsSplittingPaste(false);
    }
  };

  const handleTranslateAllPages = async (opts: {
    targetLanguage: string;
    autoGenerateVoice: boolean;
  }) => {
    setErrorBanner(null);
    setIsTranslatingPages(true);
    try {
      const data = await apiPostJson<{ pages: any[] }>('/api/ai/translate-pages', {
        pages: project.pages,
        targetLanguage: opts.targetLanguage,
      });
      const translatedList = data.pages as Array<{
        headline?: string;
        body?: string;
        voiceoverScript?: string;
      }>;
      if (!Array.isArray(translatedList) || translatedList.length === 0) {
        throw new Error('No translated pages were returned.');
      }

      const updatedPages: QuotePage[] = project.pages.map((orig, idx) => {
        const tr = translatedList[idx];
        if (!tr) return orig;
        return {
          ...orig,
          headline: String(tr.headline ?? orig.headline).trim(),
          body: String(tr.body ?? orig.body).trim(),
          voiceoverScript: String(tr.voiceoverScript ?? orig.voiceoverScript).trim(),
          audioBase64: undefined,
          audioDuration: undefined,
        };
      });

      const lowerLang = opts.targetLanguage.toLowerCase();
      let matchedTtsLang = 'auto';
      if (lowerLang.includes('urdu') && lowerLang.includes('arabic')) {
        matchedTtsLang = 'ur-ar';
      } else if (lowerLang.includes('hinglish')) {
        matchedTtsLang = 'hinglish';
      } else if (lowerLang.includes('roman urdu')) {
        matchedTtsLang = 'ur-latn';
      } else {
        const langMap: Record<string, string> = {
          english: 'en',
          urdu: 'ur',
          arabic: 'ar',
          hindi: 'hi',
          turkish: 'tr',
          spanish: 'es',
          french: 'fr',
        };
        matchedTtsLang =
          Object.entries(langMap).find(([k]) => lowerLang.includes(k))?.[1] ?? 'auto';
      }

      setProject((prev) => ({
        ...prev,
        ttsLanguage: matchedTtsLang,
        pages: updatedPages,
      }));
      setInspectorTab('edit');

      if (opts.autoGenerateVoice) {
        setTimeout(() => {
          void generateVoicesForList(updatedPages, true);
        }, 0);
      }
    } catch (err: unknown) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Failed to translate pages.'
      );
    } finally {
      setIsTranslatingPages(false);
    }
  };

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-[#0D1015] text-slate-100 overflow-x-hidden lg:overflow-hidden">
      {/* Strict 3-Zone Top Bar */}
      <header className="h-14 px-5 border-b border-[#232934] bg-[#11151C] flex items-center justify-between gap-8 shrink-0">
        <a
          href="/"
          className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 font-display"
        >
          KitabReel
        </a>

        <nav className="hidden md:flex items-center gap-4 text-xs font-medium text-slate-400 overflow-x-auto">
          <button
            type="button"
            onClick={() => setInspectorTab('edit')}
            className={`px-2.5 py-1.5 rounded-md hover:text-white hover:bg-[#1C222D] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              inspectorTab === 'edit' ? 'text-white bg-[#1C222D]' : ''
            }`}
          >
            Page Editor
          </button>
          <button
            type="button"
            onClick={() => setInspectorTab('ai')}
            className={`px-2.5 py-1.5 rounded-md hover:text-white hover:bg-[#1C222D] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              inspectorTab === 'ai' ? 'text-white bg-[#1C222D]' : ''
            }`}
          >
            AI Writer
          </button>
          <button
            type="button"
            onClick={() => setInspectorTab('paste')}
            className={`px-2.5 py-1.5 rounded-md hover:text-white hover:bg-[#1C222D] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              inspectorTab === 'paste' ? 'text-white bg-[#1C222D]' : ''
            }`}
          >
            Paste Script
          </button>
          <button
            type="button"
            onClick={() => setInspectorTab('translate')}
            className={`px-2.5 py-1.5 rounded-md hover:text-white hover:bg-[#1C222D] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              inspectorTab === 'translate' ? 'text-white bg-[#1C222D]' : ''
            }`}
          >
            Translate Languages
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setIsExportOpen(true)}
            title={
              cacheSnapshot.isReady
                ? 'Frames pre-rendered — ready for fast MP4 export'
                : `Pre-rendering in background (${cacheSnapshot.percent}%)`
            }
            className="relative overflow-hidden inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] hover:shadow-[0_4px_16px_rgba(220,38,38,0.38)] hover:-translate-y-[1px] rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Film className="w-3.5 h-3.5" />
            <span>
              Export MP4
              {cacheSnapshot.totalFrames > 0 && !cacheSnapshot.isReady && cacheSnapshot.percent > 0
                ? ` · ${cacheSnapshot.percent}%`
                : ''}
            </span>
            {cacheSnapshot.totalFrames > 0 && (
              <span
                aria-hidden="true"
                className={`absolute left-0 bottom-0 h-[2px] transition-all duration-300 ${
                  cacheSnapshot.isReady ? 'bg-emerald-300' : 'bg-white/70'
                }`}
                style={{ width: `${cacheSnapshot.percent}%` }}
              />
            )}
          </button>
        </div>
      </header>

      {errorBanner && (
        <div className="px-5 py-2.5 bg-red-950/60 border-b border-red-800/70 flex flex-wrap items-center justify-between gap-3 text-xs text-red-200 shrink-0">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{errorBanner}</span>
          </div>
          <div className="flex items-center gap-2">
            {(errorBanner.includes('limit') || errorBanner.includes('quota')) &&
              voiceEngine !== 'browser' && (
                <button
                  type="button"
                  onClick={() => {
                    setVoiceEngine('browser');
                    setErrorBanner(null);
                  }}
                  className="px-2.5 py-1 text-xs font-medium bg-amber-600 hover:bg-amber-500 text-white rounded cursor-pointer whitespace-nowrap"
                >
                  Use Browser Voice Preview
                </button>
              )}
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-red-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main 3-Pane Studio Workspace */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <PagesRail
          pages={project.pages}
          selectedId={selectedPage.id}
          projectVoiceGender={project.voiceGender}
          videoDurationMode={project.videoDurationMode}
          targetVideoDuration={project.targetVideoDuration}
          showDisclaimer={project.showDisclaimer}
          onSelect={setSelectedPageId}
          onAddPage={handleAddPage}
          onDuplicatePage={handleDuplicatePage}
          onDeletePage={handleDeletePage}
          onMovePage={handleMovePage}
        />

        <StagePreview
          project={project}
          selectedPageId={selectedPage.id}
          onSelectPage={setSelectedPageId}
          onUpdateProject={updateProject}
          onGenerateAllVoices={handleGenerateAllVoices}
          isBatchGeneratingVoices={isBatchGeneratingVoices}
          voiceProgressText={voiceProgressText}
          isGeneratingPages={isGeneratingPages}
          generationProgressText={generationProgressText}
          onGenerateForDuration={handleGenerateForDuration}
          voiceEngine={voiceEngine}
          onChangeVoiceEngine={setVoiceEngine}
          onPlayingChange={setIsPreviewPlaying}
        />

        <InspectorPanel
          activeTab={inspectorTab}
          onTabChange={setInspectorTab}
          project={project}
          selectedPage={selectedPage}
          onUpdateProject={updateProject}
          onUpdatePage={updatePage}
          onGenerateSingleVoice={handleGenerateSingleVoice}
          generatingPageVoiceId={generatingPageVoiceId}
          onGenerateSingleScene={handleGenerateSingleScene}
          generatingScenePageId={generatingScenePageId}
          onAiGeneratePages={handleAiGeneratePages}
          isGeneratingPages={isGeneratingPages}
          generationProgressText={generationProgressText}
          onInstantSplitPaste={handleInstantSplitPaste}
          onAiSplitPaste={handleAiSplitPaste}
          isSplittingPaste={isSplittingPaste}
          onTranslateAllPages={handleTranslateAllPages}
          isTranslatingPages={isTranslatingPages}
          onApplyDurationToAll={handleApplyDurationToAll}
          usedHistory={usedHistory}
          onLockCurrentToHistory={() =>
            setUsedHistory(recordProjectInHistory(projectRef.current))
          }
          onRemoveHistoryEntry={(id) => setUsedHistory(removeHistoryEntry(id))}
          onClearHistory={() => setUsedHistory(clearUsedHistory())}
        />
      </main>

      <ExportModal
        project={project}
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        onGenerateAllVoices={async () => {
          await handleGenerateAllVoices();
        }}
        onRecordExportedVideo={() =>
          setUsedHistory(recordProjectInHistory(projectRef.current))
        }
        resolution={exportResolution}
        onChangeResolution={setExportResolution}
        fps={exportFps}
        onChangeFps={setExportFps}
        cacheSnapshot={cacheSnapshot}
        onExportingChange={setIsExportingMp4}
      />
    </div>
  );
}
