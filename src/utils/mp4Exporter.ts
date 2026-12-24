import { StudioProject, VideoFormat } from '../types/studio';
import {
  computeTimeline,
  getBookSoundEvents,
  preloadProjectAssets,
  renderVideoFrame,
} from './canvasRenderer';

import {
  blobToDataUrl,
  buildFrameCacheKey,
  buildGlobalRenderSignature,
  computePageSignatures,
  renderCache,
} from './renderCache';

export type ExportResolution = '480p' | '720p' | '1080p';
export type ExportFps = 24 | 30 | 60;

export class ExportCancelledError extends Error {
  constructor(message = 'Export cancelled by user.') {
    super(message);
    this.name = 'ExportCancelledError';
  }
}

export interface ExportOptions {
  resolution: ExportResolution;
  fps: ExportFps;
  signal?: AbortSignal;
}

export interface ExportProgress {
  stage: 'preparing' | 'rendering' | 'encoding' | 'done';
  currentFrame: number;
  totalFrames: number;
  message: string;
}

export function getExportDimensions(
  format: VideoFormat,
  resolution: ExportResolution
): { width: number; height: number; label: string } {
  const isLandscape = format === '16:9';
  if (resolution === '480p') {
    const width = isLandscape ? 854 : 480;
    const height = isLandscape ? 480 : 854;
    return { width, height, label: `${width} × ${height} (480p SD)` };
  }
  if (resolution === '1080p') {
    const width = isLandscape ? 1920 : 1080;
    const height = isLandscape ? 1080 : 1920;
    return { width, height, label: `${width} × ${height} (1080p Full HD)` };
  }
  const width = isLandscape ? 1280 : 720;
  const height = isLandscape ? 720 : 1280;
  return { width, height, label: `${width} × ${height} (720p HD)` };
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new ExportCancelledError();
  }
}

function notifyCancelJob(jobId: string): void {
  void fetch('/api/export/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobId }),
  }).catch(() => {});
}

export async function exportProjectToMp4(
  project: StudioProject,
  onProgress: (p: ExportProgress) => void,
  options: ExportOptions = { resolution: '720p', fps: 30 }
): Promise<{ downloadUrl: string; fileSizeBytes: number }> {
  const { signal } = options;
  const fps = options.fps || 30;
  const { width, height } = getExportDimensions(project.format, options.resolution);
  const logicalW = project.format === '16:9' ? 1280 : 720;
  const logicalH = project.format === '16:9' ? 720 : 1280;

  throwIfAborted(signal);

  onProgress({
    stage: 'preparing',
    currentFrame: 0,
    totalFrames: 0,
    message: 'Loading Urdu fonts & artwork...',
  });

  await document.fonts.ready;
  throwIfAborted(signal);
  await preloadProjectAssets(project);
  throwIfAborted(signal);

  const { timings, totalDuration } = computeTimeline(
    project.pages,
    project.videoDurationMode,
    project.targetVideoDuration,
    project.showDisclaimer !== false
  );
  const totalFrames = Math.max(fps, Math.ceil(totalDuration * fps));
  const globalSig = buildGlobalRenderSignature(
    project,
    options.resolution,
    fps,
    totalDuration
  );
  const pageSigs = computePageSignatures(project.pages);

  const initRes = await fetch('/api/export/init', {
    method: 'POST',
    signal,
  }).catch((err) => {
    if (signal?.aborted || err?.name === 'AbortError') {
      throw new ExportCancelledError();
    }
    throw err;
  });
  if (!initRes.ok) {
    throw new Error('Failed to initialize MP4 export session.');
  }
  const { jobId } = (await initRes.json()) as { jobId: string };

  renderCache.setPaused(true);

  try {
    let canvas: HTMLCanvasElement | null = null;
    let ctx: CanvasRenderingContext2D | null = null;

    const ensureCanvas = () => {
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        ctx = canvas.getContext('2d');
      }
      if (!ctx || !canvas) {
        throw new Error('Canvas 2D context is unavailable.');
      }
      return { canvas, ctx };
    };

    const batchSize = options.resolution === '1080p' ? 24 : 36;
    const maxInFlightUploads = 2;
    const inFlightUploads = new Set<Promise<void>>();
    let uploadError: unknown = null;
    let batchFrames: string[] = [];
    let batchStart = 0;
    let cacheHits = 0;

    const enqueueBatchUpload = async (startIndex: number, frames: string[]) => {
      while (inFlightUploads.size >= maxInFlightUploads) {
        await Promise.race(inFlightUploads);
        if (uploadError) throw uploadError;
        throwIfAborted(signal);
      }

      const uploadPromise = (async () => {
        const uploadRes = await fetch('/api/export/frames', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jobId,
            startIndex,
            frames,
          }),
          signal,
        });
        if (!uploadRes.ok) {
          const errData = await uploadRes.json().catch(() => ({}));
          throw new Error(errData.error || 'Failed to upload video frames.');
        }
      })().catch((err) => {
        uploadError = err;
        throw err;
      });

      inFlightUploads.add(uploadPromise);
      uploadPromise.finally(() => {
        inFlightUploads.delete(uploadPromise);
      });
    };

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      throwIfAborted(signal);
      if (uploadError) throw uploadError;

      const t = frameIdx / fps;
      const expectedKey = buildFrameCacheKey(globalSig, timings, pageSigs, t);
      const cachedBlob = renderCache.getCachedBlob(frameIdx, expectedKey);

      if (cachedBlob) {
        cacheHits++;
        batchFrames.push(await blobToDataUrl(cachedBlob));
      } else {
        const target = ensureCanvas();
        target.ctx.save();
        target.ctx.scale(width / logicalW, height / logicalH);
        renderVideoFrame(target.ctx, project, timings, totalDuration, t);
        target.ctx.restore();
        batchFrames.push(target.canvas.toDataURL('image/jpeg', 0.9));
      }

      if (batchFrames.length >= batchSize || frameIdx === totalFrames - 1) {
        throwIfAborted(signal);
        const framesToSend = batchFrames;
        const startToSend = batchStart;
        batchStart = frameIdx + 1;
        batchFrames = [];

        await enqueueBatchUpload(startToSend, framesToSend);

        const reusedPct = Math.round((cacheHits / (frameIdx + 1)) * 100);
        onProgress({
          stage: 'rendering',
          currentFrame: frameIdx + 1,
          totalFrames,
          message:
            reusedPct > 0
              ? `Fast Export (${reusedPct}% pre-rendered) · ${frameIdx + 1} / ${totalFrames}`
              : `Rendering ${options.resolution} @ ${fps}fps (${frameIdx + 1} / ${totalFrames})`,
        });

        // Yield to browser UI thread so Cancel button stays instantly responsive
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await Promise.all(inFlightUploads);
    if (uploadError) throw uploadError;
    throwIfAborted(signal);

    onProgress({
      stage: 'encoding',
      currentFrame: totalFrames,
      totalFrames,
      message: `Encoding ${width}×${height} MP4 @ ${fps} FPS...`,
    });

    const audioSegments = timings
      .filter((t) => Boolean(t.page.audioBase64))
      .map((t) => ({
        base64Wav: t.page.audioBase64!,
        startTime: t.startTime + 0.02,
        duration: t.duration,
      }));

    const soundEvents =
      project.showPageSounds !== false
        ? getBookSoundEvents(
            timings,
            totalDuration,
            project.showDisclaimer !== false
          )
        : [];

    const finalizeRes = await fetch('/api/export/finalize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jobId,
        fps,
        totalDuration,
        audioSegments,
        soundEvents,
        transitionStyle: project.transition,
      }),
      signal,
    });

    if (!finalizeRes.ok) {
      const errData = await finalizeRes.json().catch(() => ({}));
      throw new Error(errData.error || 'MP4 encoding failed on server.');
    }

    const result = (await finalizeRes.json()) as {
      downloadUrl: string;
      fileSizeBytes: number;
    };

    onProgress({
      stage: 'done',
      currentFrame: totalFrames,
      totalFrames,
      message: 'MP4 video is ready to download.',
    });

    return result;
  } catch (err: unknown) {
    if (
      err instanceof ExportCancelledError ||
      signal?.aborted ||
      (err instanceof Error && err.name === 'AbortError')
    ) {
      notifyCancelJob(jobId);
      throw new ExportCancelledError();
    }
    notifyCancelJob(jobId);
    throw err;
  } finally {
    renderCache.setPaused(false);
  }
}
