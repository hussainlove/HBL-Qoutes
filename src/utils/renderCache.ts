import { PageTiming, QuotePage, StudioProject } from '../types/studio';
import {
  computeTimeline,
  preloadProjectAssets,
  renderVideoFrame,
} from './canvasRenderer';
import { ExportFps, ExportResolution, getExportDimensions } from './mp4Exporter';

export interface RenderCacheSnapshot {
  cachedFrames: number;
  targetFrames: number;
  totalFrames: number;
  percent: number;
  isReady: boolean;
  isRendering: boolean;
  cappedByMemory: boolean;
}

interface CachedFrameEntry {
  key: string;
  blob: Blob;
  size: number;
}

const MAX_CACHED_FRAMES = 2400;
const MAX_CACHE_BYTES = 180 * 1024 * 1024; // 180 MB JPEG blob cap
const JPEG_QUALITY = 0.9;
const START_DEBOUNCE_MS = 650;
const NOTIFY_THROTTLE_MS = 220;

function fastHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function pageSignature(page?: QuotePage): string {
  if (!page) return 'none';
  const imgSig = page.customImageUrl
    ? `${page.customImageUrl.length}:${page.customImageUrl.slice(-24)}`
    : '';
  return fastHash(
    [
      page.id,
      page.headline,
      page.body,
      page.illustration,
      imgSig,
      page.accentColor ?? '',
    ].join('|')
  );
}

export function buildGlobalRenderSignature(
  project: StudioProject,
  resolution: ExportResolution,
  fps: ExportFps,
  totalDuration: number
): string {
  return fastHash(
    [
      project.format,
      resolution,
      fps,
      project.theme,
      project.transition,
      project.fontFamily,
      project.channelWatermark,
      project.showProgressBar ? '1' : '0',
      project.showDisclaimer !== false ? '1' : '0',
      project.disclaimerText ?? '',
      totalDuration.toFixed(3),
      project.pages.length,
    ].join('|')
  );
}

export function buildFrameCacheKey(
  globalSig: string,
  timings: PageTiming[],
  pageSigs: string[],
  t: number
): string {
  // Intro / disclaimer / book open
  if (timings.length === 0 || t < timings[0].startTime) {
    return `${globalSig}:intro:${t.toFixed(4)}`;
  }

  // Find active page timing
  let activeIdx = timings.length - 1;
  for (let i = 0; i < timings.length; i++) {
    if (t >= timings[i].startTime && t < timings[i].endTime) {
      activeIdx = i;
      break;
    }
  }

  const timing = timings[activeIdx];
  const prevSig = activeIdx > 0 ? pageSigs[activeIdx - 1] : 'start';
  const curSig = pageSigs[activeIdx];
  const nextSig = activeIdx < pageSigs.length - 1 ? pageSigs[activeIdx + 1] : 'end';

  return `${globalSig}:p${activeIdx}:${prevSig}:${curSig}:${nextSig}:${timing.startTime.toFixed(2)}:${timing.duration.toFixed(2)}:${t.toFixed(4)}`;
}

export function computePageSignatures(pages: QuotePage[]): string[] {
  return pages.map((p) => pageSignature(p));
}

function canvasToJpegBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', JPEG_QUALITY);
  });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode cached frame.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

class BackgroundRenderCache {
  private entries = new Map<number, CachedFrameEntry>();
  private totalBytes = 0;
  private listeners = new Set<(snap: RenderCacheSnapshot) => void>();

  private project: StudioProject | null = null;
  private resolution: ExportResolution = '1080p';
  private fps: ExportFps = 30;
  private timings: PageTiming[] = [];
  private totalDuration = 0.1;
  private totalFrames = 0;
  private targetFrames = 0;
  private globalSig = '';
  private pageSigs: string[] = [];

  private paused = false;
  private generationToken = 0;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private sliceTimer: ReturnType<typeof setTimeout> | null = null;
  private lastNotifyAt = 0;
  private isRendering = false;
  private cappedByMemory = false;

  private offscreenCanvas: HTMLCanvasElement | null = null;
  private offscreenCtx: CanvasRenderingContext2D | null = null;

  public subscribe(listener: (snap: RenderCacheSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): RenderCacheSnapshot {
    const target = Math.max(1, this.targetFrames);
    let cachedCount = 0;
    if (this.totalFrames > 0) {
      for (let i = 0; i < this.targetFrames; i++) {
        const entry = this.entries.get(i);
        if (!entry) continue;
        const expected = buildFrameCacheKey(
          this.globalSig,
          this.timings,
          this.pageSigs,
          i / this.fps
        );
        if (entry.key === expected) cachedCount++;
      }
    }

    const percent =
      this.totalFrames > 0
        ? Math.min(100, Math.round((cachedCount / target) * 100))
        : 0;

    return {
      cachedFrames: cachedCount,
      targetFrames: this.targetFrames,
      totalFrames: this.totalFrames,
      percent,
      isReady: this.totalFrames > 0 && cachedCount >= this.targetFrames,
      isRendering: this.isRendering && !this.paused,
      cappedByMemory: this.cappedByMemory,
    };
  }

  private emit(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastNotifyAt < NOTIFY_THROTTLE_MS) return;
    this.lastNotifyAt = now;
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  public getCachedBlob(frameIdx: number, expectedKey: string): Blob | null {
    const entry = this.entries.get(frameIdx);
    if (!entry || entry.key !== expectedKey) return null;
    return entry.blob;
  }

  public setCachedBlob(frameIdx: number, key: string, blob: Blob): void {
    const existing = this.entries.get(frameIdx);
    if (existing) {
      this.totalBytes -= existing.size;
    }

    if (
      !existing &&
      (this.entries.size >= MAX_CACHED_FRAMES ||
        this.totalBytes + blob.size > MAX_CACHE_BYTES)
    ) {
      this.cappedByMemory = true;
      return;
    }

    this.entries.set(frameIdx, { key, blob, size: blob.size });
    this.totalBytes += blob.size;
  }

  private clearOutOfRange(maxFrameCount: number): void {
    for (const [idx, entry] of this.entries.entries()) {
      if (idx >= maxFrameCount) {
        this.totalBytes -= entry.size;
        this.entries.delete(idx);
      }
    }
  }

  public clear(): void {
    this.cancelTimers();
    this.generationToken++;
    this.entries.clear();
    this.totalBytes = 0;
    this.isRendering = false;
    this.cappedByMemory = false;
    this.emit(true);
  }

  public setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.cancelTimers();
      this.generationToken++;
      this.isRendering = false;
      this.emit(true);
    } else if (this.project) {
      this.scheduleStart(this.generationToken + 1);
    }
  }

  public sync(
    project: StudioProject,
    resolution: ExportResolution,
    fps: ExportFps
  ): void {
    const { timings, totalDuration } = computeTimeline(
      project.pages,
      project.videoDurationMode,
      project.targetVideoDuration,
      project.showDisclaimer !== false
    );
    const totalFrames = Math.max(fps, Math.ceil(totalDuration * fps));
    const globalSig = buildGlobalRenderSignature(
      project,
      resolution,
      fps,
      totalDuration
    );
    const pageSigs = computePageSignatures(project.pages);

    const globalChanged =
      globalSig !== this.globalSig ||
      resolution !== this.resolution ||
      fps !== this.fps;

    this.project = project;
    this.resolution = resolution;
    this.fps = fps;
    this.timings = timings;
    this.totalDuration = totalDuration;
    this.totalFrames = totalFrames;
    this.targetFrames = Math.min(totalFrames, MAX_CACHED_FRAMES);
    this.globalSig = globalSig;
    this.pageSigs = pageSigs;
    this.cappedByMemory = totalFrames > MAX_CACHED_FRAMES;

    if (globalChanged) {
      // Clear stale frames from another resolution/theme/format immediately
      this.entries.clear();
      this.totalBytes = 0;
    } else {
      this.clearOutOfRange(this.targetFrames);
      // Drop only invalidated frames whose page signature changed
      for (const [idx, entry] of this.entries.entries()) {
        const expected = buildFrameCacheKey(
          this.globalSig,
          this.timings,
          this.pageSigs,
          idx / this.fps
        );
        if (entry.key !== expected) {
          this.totalBytes -= entry.size;
          this.entries.delete(idx);
        }
      }
    }

    this.cancelTimers();
    const token = ++this.generationToken;
    this.isRendering = false;
    this.emit(true);

    if (!this.paused) {
      this.scheduleStart(token);
    }
  }

  private cancelTimers(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.sliceTimer) {
      clearTimeout(this.sliceTimer);
      this.sliceTimer = null;
    }
  }

  private scheduleStart(token: number): void {
    this.cancelTimers();
    this.generationToken = token;
    this.debounceTimer = setTimeout(() => {
      void this.beginLoop(token);
    }, START_DEBOUNCE_MS);
  }

  private async beginLoop(token: number): Promise<void> {
    if (token !== this.generationToken || this.paused || !this.project) return;

    await document.fonts.ready;
    if (token !== this.generationToken || this.paused || !this.project) return;

    await preloadProjectAssets(this.project);
    if (token !== this.generationToken || this.paused || !this.project) return;

    const { width, height } = getExportDimensions(
      this.project.format,
      this.resolution
    );
    if (!this.offscreenCanvas) {
      this.offscreenCanvas = document.createElement('canvas');
    }
    if (
      this.offscreenCanvas.width !== width ||
      this.offscreenCanvas.height !== height
    ) {
      this.offscreenCanvas.width = width;
      this.offscreenCanvas.height = height;
    }
    this.offscreenCtx = this.offscreenCanvas.getContext('2d');
    if (!this.offscreenCtx) return;

    this.isRendering = true;
    this.emit(true);
    this.runSlice(token, 0);
  }

  private runSlice(token: number, startCursor: number): void {
    if (token !== this.generationToken || this.paused || !this.project) {
      this.isRendering = false;
      this.emit(true);
      return;
    }

    const canvas = this.offscreenCanvas;
    const ctx = this.offscreenCtx;
    if (!canvas || !ctx) {
      this.isRendering = false;
      this.emit(true);
      return;
    }

    const { width, height } = getExportDimensions(
      this.project.format,
      this.resolution
    );
    const logicalW = this.project.format === '16:9' ? 1280 : 720;
    const logicalH = this.project.format === '16:9' ? 720 : 1280;

    // Find next uncached frame from startCursor
    let idx = startCursor;
    while (idx < this.targetFrames) {
      const expected = buildFrameCacheKey(
        this.globalSig,
        this.timings,
        this.pageSigs,
        idx / this.fps
      );
      if (!this.entries.has(idx) || this.entries.get(idx)?.key !== expected) {
        break;
      }
      idx++;
    }

    if (idx >= this.targetFrames) {
      this.isRendering = false;
      this.emit(true);
      return;
    }

    if (this.totalBytes >= MAX_CACHE_BYTES) {
      this.cappedByMemory = true;
      this.isRendering = false;
      this.emit(true);
      return;
    }

    const expectedKey = buildFrameCacheKey(
      this.globalSig,
      this.timings,
      this.pageSigs,
      idx / this.fps
    );
    const t = idx / this.fps;

    ctx.save();
    ctx.scale(width / logicalW, height / logicalH);
    renderVideoFrame(ctx, this.project, this.timings, this.totalDuration, t);
    ctx.restore();

    void canvasToJpegBlob(canvas).then((blob) => {
      if (token !== this.generationToken || this.paused) {
        this.isRendering = false;
        this.emit(true);
        return;
      }

      if (blob) {
        if (this.totalBytes + blob.size > MAX_CACHE_BYTES) {
          this.cappedByMemory = true;
          this.isRendering = false;
          this.emit(true);
          return;
        }
        this.setCachedBlob(idx, expectedKey, blob);
        this.emit(false);
      }

      // Yield cleanly so editor interactions stay silky smooth
      this.sliceTimer = setTimeout(() => {
        this.runSlice(token, idx + 1);
      }, 12);
    });
  }
}

export const renderCache = new BackgroundRenderCache();
