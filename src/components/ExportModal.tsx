import { useEffect, useRef, useState } from 'react';
import { Ban, CheckCircle2, Download, Film, Loader2, X } from 'lucide-react';
import { StudioProject } from '../types/studio';
import { computeTimeline } from '../utils/canvasRenderer';
import {
  ExportCancelledError,
  ExportFps,
  exportProjectToMp4,
  ExportProgress,
  ExportResolution,
  getExportDimensions,
} from '../utils/mp4Exporter';

import { RenderCacheSnapshot } from '../utils/renderCache';

interface ExportModalProps {
  project: StudioProject;
  isOpen: boolean;
  onClose: () => void;
  onGenerateAllVoices: () => Promise<void>;
  onRecordExportedVideo?: () => void;
  resolution: ExportResolution;
  onChangeResolution: (res: ExportResolution) => void;
  fps: ExportFps;
  onChangeFps: (fps: ExportFps) => void;
  cacheSnapshot?: RenderCacheSnapshot;
  onExportingChange?: (exporting: boolean) => void;
}

const RESOLUTION_CHOICES: Array<{
  id: ExportResolution;
  title: string;
  sub: string;
}> = [
  { id: '480p', title: '480p SD', sub: 'Fast Draft' },
  { id: '720p', title: '720p HD', sub: 'Balanced' },
  { id: '1080p', title: '1080p Full HD', sub: 'Crisp Best' },
];

const FPS_CHOICES: Array<{ id: ExportFps; title: string; sub: string }> = [
  { id: 24, title: '24 FPS', sub: 'Cinema' },
  { id: 30, title: '30 FPS', sub: 'Standard' },
  { id: 60, title: '60 FPS', sub: 'Ultra Smooth' },
];

export function ExportModal({
  project,
  isOpen,
  onClose,
  onGenerateAllVoices,
  onRecordExportedVideo,
  resolution,
  onChangeResolution,
  fps,
  onChangeFps,
  cacheSnapshot,
  onExportingChange,
}: ExportModalProps) {
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelledNotice, setCancelledNotice] = useState(false);
  const [result, setResult] = useState<{
    downloadUrl: string;
    fileSizeBytes: number;
  } | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    onExportingChange?.(isExporting);
  }, [isExporting, onExportingChange]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  if (!isOpen) return null;

  const { totalDuration } = computeTimeline(
    project.pages,
    project.videoDurationMode,
    project.targetVideoDuration,
    project.showDisclaimer !== false
  );
  const voicedCount = project.pages.filter((p) => Boolean(p.audioBase64)).length;
  const dimInfo = getExportDimensions(project.format, resolution);
  const formatKind =
    project.format === '16:9' ? 'Landscape Long' : 'Vertical Short';

  const handleStartExport = async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError(null);
    setCancelledNotice(false);
    setResult(null);
    setIsExporting(true);
    try {
      const res = await exportProjectToMp4(
        project,
        (p) => setProgress(p),
        { resolution, fps, signal: controller.signal }
      );
      setResult(res);
      onRecordExportedVideo?.();

      // Auto-trigger download
      const a = document.createElement('a');
      a.href = res.downloadUrl;
      a.download = `kitab-reel-${project.format === '16:9' ? 'long' : 'short'}-${resolution}-${fps}fps.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err: unknown) {
      if (
        err instanceof ExportCancelledError ||
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        setCancelledNotice(true);
        setProgress(null);
      } else {
        setError(err instanceof Error ? err.message : 'MP4 export failed.');
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsExporting(false);
    }
  };

  const handleCancelExport = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setCancelledNotice(true);
      setIsExporting(false);
      setProgress(null);
    }
  };

  const pct =
    progress && progress.totalFrames > 0
      ? Math.round((progress.currentFrame / progress.totalFrames) * 100)
      : 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-md max-h-[90vh] bg-[#13171F] border border-[#28303F] rounded-xl shadow-2xl overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-[#232934] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-[#DC2626]" />
            <h2 className="text-sm font-semibold text-white">Export MP4 Video</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              if (isExporting) {
                handleCancelExport();
              }
              onClose();
            }}
            title={isExporting ? 'Cancel export and close' : 'Close'}
            className="p-1 text-slate-400 hover:text-white hover:bg-[#1E2430] rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {/* Resolution Selector */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">
              Video Resolution
            </label>
            <div className="grid grid-cols-3 gap-2">
              {RESOLUTION_CHOICES.map((opt) => {
                const active = resolution === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isExporting}
                    onClick={() => onChangeResolution(opt.id)}
                    className={`px-2.5 py-2 rounded-lg border text-left transition-all cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'bg-[#1D2430] border-[#DC2626] text-white shadow-[0_0_12px_rgba(220,38,38,0.2)]'
                        : 'bg-[#0D1015] border-[#232934] text-slate-300 hover:bg-[#171D28] hover:border-[#3E495E] hover:text-white'
                    }`}
                  >
                    <div className="text-xs font-semibold">{opt.title}</div>
                    <div className="text-[10px] text-slate-400">{opt.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* FPS Selector */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">
              Frame Rate (FPS)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {FPS_CHOICES.map((opt) => {
                const active = fps === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isExporting}
                    onClick={() => onChangeFps(opt.id)}
                    className={`px-2.5 py-2 rounded-lg border text-left transition-all cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'bg-[#1D2430] border-[#DC2626] text-white shadow-[0_0_12px_rgba(220,38,38,0.2)]'
                        : 'bg-[#0D1015] border-[#232934] text-slate-300 hover:bg-[#171D28] hover:border-[#3E495E] hover:text-white'
                    }`}
                  >
                    <div className="text-xs font-semibold">{opt.title}</div>
                    <div className="text-[10px] text-slate-400">{opt.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-[#0D1015] border border-[#232934] rounded-lg p-3.5 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-400">Format &amp; Resolution</span>
              <span className="text-slate-100 font-medium">
                {dimInfo.label} · {formatKind}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Frame Rate</span>
              <span className="text-slate-100 font-mono tabular-nums">
                {fps} FPS ({Math.ceil(totalDuration * fps)} frames)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Total Pages</span>
              <span className="text-slate-100 font-mono tabular-nums">
                {project.pages.length} pages
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Estimated Duration</span>
              <span className="text-slate-100 font-mono tabular-nums">
                {totalDuration.toFixed(1)}s
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">AI Voiceover Track</span>
              <span
                className={`font-mono tabular-nums ${
                  voicedCount === project.pages.length
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              >
                {voicedCount} / {project.pages.length} pages voiced
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Page Turn Sounds</span>
              <span
                className={`font-medium ${
                  project.showPageSounds !== false
                    ? 'text-emerald-400'
                    : 'text-slate-500'
                }`}
              >
                {project.showPageSounds !== false ? 'Synced with Animation' : 'Muted'}
              </span>
            </div>
            {cacheSnapshot && (
              <div className="flex justify-between items-center pt-1 border-t border-[#1D2430]">
                <span className="text-slate-400">Pre-rendered Frames</span>
                <span
                  className={`font-mono tabular-nums font-medium ${
                    cacheSnapshot.isReady
                      ? 'text-emerald-400'
                      : cacheSnapshot.isRendering
                      ? 'text-amber-300'
                      : 'text-slate-300'
                  }`}
                >
                  {cacheSnapshot.isReady
                    ? cacheSnapshot.cappedByMemory
                      ? `${cacheSnapshot.cachedFrames} Ready (Fast Start)`
                      : '100% Ready (Fast Export)'
                    : `${cacheSnapshot.percent}%${
                        cacheSnapshot.isRendering ? ' Rendering...' : ' Ready'
                      }`}
                </span>
              </div>
            )}
          </div>

          {voicedCount < project.pages.length && !isExporting && !result && (
            <div className="bg-amber-950/30 border border-amber-800/50 rounded-lg p-3 flex items-center justify-between gap-3">
              <p className="text-xs text-amber-200 leading-snug">
                Some pages do not have voiceover audio yet.
              </p>
              <button
                type="button"
                onClick={onGenerateAllVoices}
                className="px-2.5 py-1.5 text-xs font-medium bg-amber-600 hover:bg-amber-500 text-white rounded shrink-0 cursor-pointer"
              >
                Generate Missing
              </button>
            </div>
          )}

          {isExporting && progress && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DC2626] shrink-0" />
                  <span className="truncate">{progress.message}</span>
                </span>
                <span className="font-mono tabular-nums shrink-0">{pct}%</span>
              </div>
              <div className="w-full h-2 bg-[#0D1015] rounded-full overflow-hidden border border-[#232934]">
                <div
                  className="h-full bg-[#DC2626] transition-all duration-150"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}

          {cancelledNotice && !isExporting && (
            <div className="p-3 bg-amber-950/40 border border-amber-800/60 rounded-lg text-xs text-amber-200 flex items-center gap-2">
              <Ban className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Export cancelled. You can change settings or start again anytime.</span>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-950/40 border border-red-800/60 rounded-lg text-xs text-red-200">
              {error}
            </div>
          )}

          {result && (
            <div className="p-3.5 bg-emerald-950/30 border border-emerald-800/60 rounded-lg space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  MP4 Ready (
                  {(result.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB)
                </span>
              </div>
              <a
                href={result.downloadUrl}
                download={`kitab-reel-${project.format === '16:9' ? 'long' : 'short'}-${resolution}-${fps}fps.mp4`}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 hover:shadow-[0_4px_14px_rgba(16,185,129,0.3)] rounded-md transition-all"
              >
                <Download className="w-4 h-4" />
                Download MP4 File
              </a>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#232934] bg-[#10141B] flex items-center justify-end gap-2 shrink-0">
          {isExporting ? (
            <button
              type="button"
              onClick={handleCancelExport}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-red-200 bg-red-950/60 hover:bg-red-900/70 border border-red-700/70 rounded-md transition-all cursor-pointer"
            >
              <Ban className="w-3.5 h-3.5" />
              Cancel Export
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-[#1E2430] rounded-md cursor-pointer"
            >
              Close
            </button>
          )}
          <button
            type="button"
            disabled={isExporting}
            onClick={handleStartExport}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] hover:shadow-[0_4px_16px_rgba(220,38,38,0.38)] disabled:opacity-50 rounded-md transition-all cursor-pointer"
          >
            {isExporting ? 'Rendering MP4...' : `Render ${resolution} · ${fps}fps`}
          </button>
        </div>
      </div>
    </div>
  );
}
