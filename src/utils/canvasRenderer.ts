import {
  ILLUSTRATION_OPTIONS,
  PARCHMENT_BOOK_BG,
  PARCHMENT_VERTICAL_BG,
} from '../constants/assets';
import { BookTheme, FontChoice, PageTiming, QuotePage, StudioProject } from '../types/studio';
import { BookSoundEvent } from './pageSound';

const imageCache = new Map<string, HTMLImageElement>();

export function loadImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  const existing = imageCache.get(url);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imageCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function getCachedImage(url?: string): HTMLImageElement | null {
  if (!url) return null;
  const img = imageCache.get(url);
  if (img && img.complete && img.naturalWidth > 0) return img;
  // Trigger background load
  void loadImage(url);
  return null;
}

export function resolveIllustrationUrl(page: QuotePage): string | undefined {
  if (page.illustration === 'none') return undefined;
  if (page.illustration === 'custom') return page.customImageUrl;
  return ILLUSTRATION_OPTIONS.find((item) => item.id === page.illustration)?.imageUrl;
}

export async function preloadProjectAssets(project: StudioProject): Promise<void> {
  const urls = new Set<string>([PARCHMENT_BOOK_BG, PARCHMENT_VERTICAL_BG]);
  for (const page of project.pages) {
    const u = resolveIllustrationUrl(page);
    if (u) urls.add(u);
  }
  await Promise.all(Array.from(urls).map((u) => loadImage(u)));
}

export const SECONDS_PER_SCENE_ESTIMATE = 8.5;
export const BOOK_OPEN_DURATION = 0.85;
export const DISCLAIMER_DURATION = 3.0;
export const INTRO_TOTAL_DURATION = BOOK_OPEN_DURATION + DISCLAIMER_DURATION;

export function calcScenesForDuration(targetSeconds: number): number {
  const safe = Math.max(20, Math.min(1200, Math.round(targetSeconds)));
  const usable = Math.max(15, safe - INTRO_TOTAL_DURATION);
  return Math.max(3, Math.min(80, Math.round(usable / SECONDS_PER_SCENE_ESTIMATE)));
}

export function computeTimeline(
  pages: QuotePage[],
  _videoDurationMode?: 'auto' | 'manual',
  _targetVideoDuration?: number,
  showDisclaimer = true
): {
  timings: PageTiming[];
  totalDuration: number;
} {
  if (pages.length === 0) {
    return { timings: [], totalDuration: 0.1 };
  }

  let cursor = showDisclaimer ? INTRO_TOTAL_DURATION : 0;
  const timings: PageTiming[] = pages.map((page, index) => {
    const dur =
      page.durationMode === 'manual' || !page.audioDuration
        ? Math.max(1, page.duration || 5)
        : Math.max(1.2, page.audioDuration + 0.08);
    const startTime = cursor;
    const endTime = cursor + dur;
    cursor = endTime;
    return { page, index, startTime, duration: dur, endTime };
  });
  return { timings, totalDuration: Math.max(0.1, cursor) };
}

export function isRTLText(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

function isDevanagariText(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

function getFontCssName(fontFamily: FontChoice, isRtl: boolean, text = ''): string {
  if (isDevanagariText(text)) {
    return '"Noto Sans Devanagari", "Plus Jakarta Sans", sans-serif';
  }
  if (fontFamily === 'noto-nastaliq') {
    return isRtl
      ? '"Noto Nastaliq Urdu", "Gulzar", serif'
      : '"Playfair Display", Georgia, serif';
  }
  if (fontFamily === 'gulzar') {
    return '"Gulzar", "Noto Nastaliq Urdu", serif';
  }
  if (fontFamily === 'amiri') {
    return '"Amiri", "Noto Nastaliq Urdu", serif';
  }
  return isRtl ? '"Noto Nastaliq Urdu", serif' : '"Playfair Display", Georgia, serif';
}

interface ThemePalette {
  isDark: boolean;
  primaryText: string;
  secondaryText: string;
  accentColor: string;
  goldColor: string;
  mutedColor: string;
  watermarkColor: string;
  upperTextColor: string;
  upperLineColor: string;
  upperStrokeHalo: string;
  bgInner: string;
  bgOuter: string;
  borderOuter: string;
  borderInner: string;
  coverGrad: [string, string, string];
  coverIsLight?: boolean;
  coverTitleColor: string;
}

function getThemePalette(theme: BookTheme): ThemePalette {
  switch (theme) {
    case 'royal-dark':
      return {
        isDark: true,
        primaryText: '#F5EFE6',
        secondaryText: '#DFD4C4',
        accentColor: '#D9B15E',
        goldColor: '#D9B15E',
        mutedColor: 'rgba(217, 179, 108, 0.72)',
        watermarkColor: '#E8C67A',
        upperTextColor: '#F3D68A',
        upperLineColor: 'rgba(217, 179, 108, 0.52)',
        upperStrokeHalo: 'rgba(12, 10, 9, 0.7)',
        bgInner: '#1D1916',
        bgOuter: '#0C0A09',
        borderOuter: 'rgba(217, 179, 108, 0.38)',
        borderInner: 'rgba(217, 179, 108, 0.18)',
        coverGrad: ['#221C18', '#15110E', '#0B0908'],
        coverTitleColor: '#F6D98F',
      };
    case 'ivory-editorial':
      return {
        isDark: false,
        primaryText: '#14110F',
        secondaryText: '#26201B',
        accentColor: '#B91C1C',
        goldColor: '#9A6F26',
        mutedColor: 'rgba(68, 53, 38, 0.62)',
        watermarkColor: '#3B2614',
        upperTextColor: '#5E1814',
        upperLineColor: 'rgba(154, 111, 38, 0.45)',
        upperStrokeHalo: 'rgba(250, 246, 238, 0.9)',
        bgInner: '#FCF9F2',
        bgOuter: '#F2EBDC',
        borderOuter: 'rgba(28, 25, 23, 0.22)',
        borderInner: 'rgba(28, 25, 23, 0.10)',
        coverGrad: ['#F3EBDC', '#E7DBC5', '#D6C6A8'],
        coverIsLight: true,
        coverTitleColor: '#1E140D',
      };
    case 'islamic-emerald':
      return {
        isDark: true,
        primaryText: '#F6F3E8',
        secondaryText: '#DAE8DE',
        accentColor: '#E2BD6B',
        goldColor: '#E2BD6B',
        mutedColor: 'rgba(226, 189, 107, 0.75)',
        watermarkColor: '#E2BD6B',
        upperTextColor: '#F3D88C',
        upperLineColor: 'rgba(226, 189, 107, 0.55)',
        upperStrokeHalo: 'rgba(6, 26, 19, 0.78)',
        bgInner: '#12402E',
        bgOuter: '#061A12',
        borderOuter: 'rgba(226, 189, 107, 0.48)',
        borderInner: 'rgba(226, 189, 107, 0.22)',
        coverGrad: ['#10422F', '#0A2B1E', '#051710'],
        coverTitleColor: '#F5DC93',
      };
    case 'midnight-sapphire':
      return {
        isDark: true,
        primaryText: '#F4F7FC',
        secondaryText: '#CFD9EC',
        accentColor: '#E0B963',
        goldColor: '#C5D5EE',
        mutedColor: 'rgba(197, 213, 238, 0.72)',
        watermarkColor: '#B8CCE8',
        upperTextColor: '#E8D196',
        upperLineColor: 'rgba(197, 213, 238, 0.48)',
        upperStrokeHalo: 'rgba(8, 14, 28, 0.78)',
        bgInner: '#152748',
        bgOuter: '#070E1C',
        borderOuter: 'rgba(197, 213, 238, 0.36)',
        borderInner: 'rgba(224, 185, 99, 0.22)',
        coverGrad: ['#182C52', '#0F1C36', '#080F20'],
        coverTitleColor: '#F1DFA9',
      };
    case 'rose-vellum':
      return {
        isDark: false,
        primaryText: '#2D1419',
        secondaryText: '#49242B',
        accentColor: '#9D2235',
        goldColor: '#A96B61',
        mutedColor: 'rgba(92, 46, 54, 0.65)',
        watermarkColor: '#5D242E',
        upperTextColor: '#8B1E2F',
        upperLineColor: 'rgba(169, 107, 97, 0.48)',
        upperStrokeHalo: 'rgba(252, 242, 240, 0.88)',
        bgInner: '#FDF4F2',
        bgOuter: '#F2DED9',
        borderOuter: 'rgba(157, 34, 53, 0.28)',
        borderInner: 'rgba(169, 107, 97, 0.22)',
        coverGrad: ['#6B2430', '#4D1720', '#310D13'],
        coverTitleColor: '#F6DFC6',
      };
    case 'sepia-leather':
      return {
        isDark: false,
        primaryText: '#221409',
        secondaryText: '#3A2311',
        accentColor: '#8C3B14',
        goldColor: '#7C4F1E',
        mutedColor: 'rgba(72, 44, 18, 0.68)',
        watermarkColor: '#4A2B10',
        upperTextColor: '#6E2A0E',
        upperLineColor: 'rgba(124, 79, 30, 0.5)',
        upperStrokeHalo: 'rgba(236, 214, 178, 0.88)',
        bgInner: '#EED9B7',
        bgOuter: '#D1AE7C',
        borderOuter: 'rgba(92, 54, 20, 0.38)',
        borderInner: 'rgba(92, 54, 20, 0.20)',
        coverGrad: ['#4E2D16', '#361D0D', '#211006'],
        coverTitleColor: '#F3D79B',
      };
    case 'minimal-slate':
      return {
        isDark: true,
        primaryText: '#F8FAFC',
        secondaryText: '#CBD5E1',
        accentColor: '#EF4444',
        goldColor: '#94A3B8',
        mutedColor: 'rgba(148, 163, 184, 0.72)',
        watermarkColor: '#CBD5E1',
        upperTextColor: '#F1F5F9',
        upperLineColor: 'rgba(148, 163, 184, 0.42)',
        upperStrokeHalo: 'rgba(17, 21, 28, 0.8)',
        bgInner: '#1E242E',
        bgOuter: '#10141B',
        borderOuter: 'rgba(226, 232, 240, 0.20)',
        borderInner: 'rgba(226, 232, 240, 0.10)',
        coverGrad: ['#262D3A', '#191E28', '#10141B'],
        coverTitleColor: '#F8FAFC',
      };
    case 'sage-botanical':
      return {
        isDark: false,
        primaryText: '#162419',
        secondaryText: '#2A3E2D',
        accentColor: '#1E6B43',
        goldColor: '#5A7A5E',
        mutedColor: 'rgba(42, 62, 45, 0.65)',
        watermarkColor: '#25422B',
        upperTextColor: '#185937',
        upperLineColor: 'rgba(90, 122, 94, 0.48)',
        upperStrokeHalo: 'rgba(241, 245, 238, 0.9)',
        bgInner: '#F3F7F0',
        bgOuter: '#DFE8D7',
        borderOuter: 'rgba(30, 107, 67, 0.28)',
        borderInner: 'rgba(90, 122, 94, 0.22)',
        coverGrad: ['#264631', '#1A3323', '#102116'],
        coverTitleColor: '#F0E6C8',
      };
    case 'parchment-book':
    default:
      return {
        isDark: false,
        primaryText: '#14110F',
        secondaryText: '#1E1915',
        accentColor: '#9F1B1B',
        goldColor: '#9B7228',
        mutedColor: 'rgba(68, 53, 38, 0.60)',
        watermarkColor: '#3B2614',
        upperTextColor: '#5E1814',
        upperLineColor: 'rgba(138, 92, 42, 0.45)',
        upperStrokeHalo: 'rgba(255, 250, 238, 0.85)',
        bgInner: '#F2E3C6',
        bgOuter: '#D9C093',
        borderOuter: 'rgba(138, 92, 42, 0.32)',
        borderInner: 'rgba(138, 92, 42, 0.16)',
        coverGrad: ['#5B201C', '#411513', '#260B0A'],
        coverTitleColor: '#F6D98F',
      };
  }
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  const safeMaxW = Math.max(40, maxWidth);

  const pushWrappedWord = (word: string) => {
    if (ctx.measureText(word).width <= safeMaxW) {
      lines.push(word);
      return;
    }
    let slice = '';
    for (const ch of Array.from(word)) {
      const next = slice + ch;
      if (ctx.measureText(next).width <= safeMaxW) {
        slice = next;
      } else {
        if (slice) lines.push(slice);
        slice = ch;
      }
    }
    if (slice) lines.push(slice);
  };

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= safeMaxW) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (ctx.measureText(word).width <= safeMaxW) {
          current = word;
        } else {
          pushWrappedWord(word);
          current = '';
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  format: '16:9' | '9:16',
  theme: BookTheme
) {
  const pal = getThemePalette(theme);

  if (theme === 'parchment-book') {
    const bgUrl = format === '16:9' ? PARCHMENT_BOOK_BG : PARCHMENT_VERTICAL_BG;
    const img = getCachedImage(bgUrl);
    if (img) {
      const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
      return;
    }
  }

  const grad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.45,
    width * 0.08,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.78
  );
  grad.addColorStop(0, pal.bgInner);
  grad.addColorStop(1, pal.bgOuter);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Double theme frame (28px outer / 38px inner)
  ctx.strokeStyle = pal.borderOuter;
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 28, width - 56, height - 56);
  ctx.strokeStyle = pal.borderInner;
  ctx.lineWidth = 1;
  ctx.strokeRect(38, 38, width - 76, height - 76);

  // Corner diamonds for ornamental book themes
  if (
    theme === 'islamic-emerald' ||
    theme === 'midnight-sapphire' ||
    theme === 'rose-vellum' ||
    theme === 'sepia-leather' ||
    theme === 'sage-botanical'
  ) {
    const corners = [
      [38, 38],
      [width - 38, 38],
      [38, height - 38],
      [width - 38, height - 38],
    ];
    ctx.fillStyle = pal.goldColor;
    for (const [cx, cy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 5);
      ctx.lineTo(cx + 5, cy);
      ctx.lineTo(cx, cy + 5);
      ctx.lineTo(cx - 5, cy);
      ctx.closePath();
      ctx.fill();
    }
  }

  if (format === '16:9') {
    const spineGrad = ctx.createLinearGradient(width / 2 - 22, 0, width / 2 + 22, 0);
    spineGrad.addColorStop(0, 'rgba(0,0,0,0)');
    spineGrad.addColorStop(0.5, pal.isDark ? 'rgba(0,0,0,0.55)' : 'rgba(60,40,20,0.14)');
    spineGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = spineGrad;
    ctx.fillRect(width / 2 - 22, 28, 44, height - 56);
  }
}

function drawSinglePageContent(
  ctx: CanvasRenderingContext2D,
  page: QuotePage,
  pageIndex: number,
  totalPages: number,
  project: StudioProject,
  width: number,
  height: number,
  localTime: number
) {
  ctx.save();
  drawBackground(ctx, width, height, project.format, project.theme);

  const pal = getThemePalette(project.theme);
  const isDarkTheme = pal.isDark;
  const primaryTextColor = pal.primaryText;
  const secondaryTextColor = pal.secondaryText;
  const mutedColor = pal.mutedColor;

  const illusUrl = resolveIllustrationUrl(page);
  const illusImg = illusUrl ? getCachedImage(illusUrl) : null;
  const hasIllustration = page.illustration !== 'none' && Boolean(illusUrl);

  // Subtle entrance animation over first 0.55s
  const enterProgress = Math.min(1, localTime / 0.55);
  const easedEnter = 1 - Math.pow(1 - enterProgress, 3);

  const isBookScroll = project.theme === 'parchment-book';

  const drawCenterBrandWatermark = () => {
    const brandText = project.channelWatermark.trim() || 'HBL Quotes';
    if (!brandText) return;
    const isRtlBrand = isRTLText(brandText);
    const brandFont = isRtlBrand
      ? '"Noto Nastaliq Urdu", serif'
      : '"Plus Jakarta Sans", "Outfit", sans-serif';
    const maxW =
      project.format === '9:16' && isBookScroll ? width * 0.52 : width * 0.80;
    let wmSize =
      project.format === '16:9' ? 102 : isBookScroll ? 54 : 70;

    ctx.save();
    ctx.font = `900 ${wmSize}px ${brandFont}`;
    while (ctx.measureText(brandText).width > maxW && wmSize > 26) {
      wmSize -= 4;
      ctx.font = `900 ${wmSize}px ${brandFont}`;
    }

    ctx.globalAlpha = isDarkTheme ? 0.085 : 0.075;
    const wmColor = pal.watermarkColor;
    ctx.fillStyle = wmColor;
    ctx.strokeStyle = wmColor;
    ctx.lineWidth = Math.max(1.2, wmSize * 0.025);
    ctx.lineJoin = 'round';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = isRtlBrand ? 'rtl' : 'ltr';
    ctx.strokeText(brandText, width / 2, height / 2);
    ctx.fillText(brandText, width / 2, height / 2);
    ctx.restore();
  };

  const drawUpperImageWatermark = (centerX: number, yPos: number, maxAvailW: number) => {
    const brandText = project.channelWatermark.trim();
    if (!brandText) return;

    const isRtlBrand = isRTLText(brandText);
    const brandFont = isRtlBrand
      ? '"Noto Nastaliq Urdu", serif'
      : '"Plus Jakarta Sans", "Outfit", sans-serif';
    let fontSize = project.format === '16:9' ? 17 : isBookScroll ? 16 : 19;

    ctx.save();
    ctx.font = `800 ${fontSize}px ${brandFont}`;
    while (ctx.measureText(brandText).width > maxAvailW - 24 && fontSize > 11) {
      fontSize -= 1;
      ctx.font = `800 ${fontSize}px ${brandFont}`;
    }
    ctx.direction = isRtlBrand ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const textW = Math.min(maxAvailW - 36, ctx.measureText(brandText).width);
    const lineColor = pal.upperLineColor;
    const textColor = pal.upperTextColor;
    const wingLen = Math.max(14, Math.min(54, (maxAvailW - textW - 32) / 2));

    if (wingLen > 12) {
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(centerX - textW / 2 - 12 - wingLen, yPos);
      ctx.lineTo(centerX - textW / 2 - 12, yPos);
      ctx.moveTo(centerX + textW / 2 + 12, yPos);
      ctx.lineTo(centerX + textW / 2 + 12 + wingLen, yPos);
      ctx.stroke();
    }

    ctx.fillStyle = textColor;
    ctx.strokeStyle = pal.upperStrokeHalo;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeText(brandText, centerX, yPos);
    ctx.fillText(brandText, centerX, yPos);
    ctx.restore();
  };

  if (project.format === '16:9') {
    // Landscape spread (1280 x 720) — safely inside book pages / 38px inner frame
    const imgBoxX = isBookScroll ? 84 : 76;
    const imgBoxW = isBookScroll ? width * 0.39 : width * 0.405;

    if (hasIllustration && illusImg) {
      const boxX = imgBoxX;
      const boxY = 82;
      const boxW = imgBoxW;
      const boxH = height - 154;

      ctx.save();
      ctx.globalAlpha = 0.25 + 0.75 * easedEnter;
      const scale = Math.min(boxW / illusImg.naturalWidth, boxH / illusImg.naturalHeight);
      const kenBurns = 1 + Math.min(0.03, localTime * 0.004);
      const dw = illusImg.naturalWidth * scale * kenBurns;
      const dh = illusImg.naturalHeight * scale * kenBurns;
      const dx = boxX + (boxW - dw) / 2;
      const dy = boxY + (boxH - dh) / 2;

      if (!isDarkTheme) {
        ctx.globalCompositeOperation = 'multiply';
      } else {
        // Soft rounded parchment card for dark themes
        ctx.beginPath();
        ctx.roundRect(dx - 8, dy - 8, dw + 16, dh + 16, 14);
        ctx.fillStyle = '#F3E8D2';
        ctx.fill();
        ctx.clip();
      }
      ctx.drawImage(illusImg, dx, dy, dw, dh);
      ctx.restore();
    }

    // Large bold low-opacity brand watermark centered behind page quote text
    drawCenterBrandWatermark();

    // Clear upper watermark above the image side (or top center if text-only)
    drawUpperImageWatermark(
      hasIllustration ? imgBoxX + imgBoxW / 2 : width / 2,
      56,
      hasIllustration ? imgBoxW : width * 0.48
    );

    // Text zone: right page if illustration exists (safely inset inside right inner frame & spine), otherwise centered
    const textCenterX = hasIllustration ? width * 0.738 : width * 0.5;
    const textMaxWidth = hasIllustration
      ? width * (isBookScroll ? 0.355 : 0.37)
      : width * (isBookScroll ? 0.70 : 0.74);

    drawTypographyBlock(ctx, {
      page,
      project,
      centerX: textCenterX,
      topY: 96,
      maxWidth: textMaxWidth,
      maxHeight: height - 168,
      primaryTextColor,
      secondaryTextColor,
      enterProgress: easedEnter,
      underlineProgress: Math.min(1, Math.max(0, (localTime - 0.1) / 0.5)),
      baseHeadlineSize: hasIllustration ? 50 : 60,
      baseBodySize: hasIllustration ? 35 : 42,
    });
  } else {
    // Portrait Short (720 x 1280)
    // On 'parchment-book', the ornate inner scroll border occupies x=142..578, y=195..1085 (436x890)
    // On other themes, the double border is at x=38..682, y=38..1242
    if (hasIllustration && illusImg) {
      const boxX = isBookScroll ? 186 : 88;
      const boxY = isBookScroll ? 242 : 134;
      const boxW = isBookScroll ? 348 : width - 176;
      const boxH = isBookScroll ? 286 : 420;

      ctx.save();
      ctx.globalAlpha = 0.25 + 0.75 * easedEnter;
      const scale = Math.min(boxW / illusImg.naturalWidth, boxH / illusImg.naturalHeight);
      const kenBurns = 1 + Math.min(0.03, localTime * 0.004);
      const dw = illusImg.naturalWidth * scale * kenBurns;
      const dh = illusImg.naturalHeight * scale * kenBurns;
      const dx = boxX + (boxW - dw) / 2;
      const dy = boxY + (boxH - dh) / 2;

      if (!isDarkTheme) {
        ctx.globalCompositeOperation = 'multiply';
      } else {
        ctx.beginPath();
        ctx.roundRect(dx - 8, dy - 8, dw + 16, dh + 16, 14);
        ctx.fillStyle = '#F3E8D2';
        ctx.fill();
        ctx.clip();
      }
      ctx.drawImage(illusImg, dx, dy, dw, dh);
      ctx.restore();
    }

    // Large bold low-opacity brand watermark centered behind page quote text
    drawCenterBrandWatermark();

    // Clear upper watermark cleanly inside the top scroll / theme inner border
    drawUpperImageWatermark(
      width / 2,
      isBookScroll ? 214 : 86,
      isBookScroll ? 330 : width - 160
    );

    const textTopY = isBookScroll
      ? hasIllustration
        ? 546
        : 274
      : hasIllustration
      ? 584
      : 240;
    const textMaxH = isBookScroll
      ? hasIllustration
        ? 492
        : 740
      : hasIllustration
      ? 565
      : 820;
    const textMaxW = isBookScroll ? 402 : width - 168;

    drawTypographyBlock(ctx, {
      page,
      project,
      centerX: width / 2,
      topY: textTopY,
      maxWidth: textMaxW,
      maxHeight: textMaxH,
      primaryTextColor,
      secondaryTextColor,
      enterProgress: easedEnter,
      underlineProgress: Math.min(1, Math.max(0, (localTime - 0.1) / 0.5)),
      baseHeadlineSize: isBookScroll ? 38 : 48,
      baseBodySize: isBookScroll ? 27 : 34,
    });
  }

  // Page index inside bottom-left of inner frame
  ctx.save();
  ctx.font = '600 14px "JetBrains Mono", monospace';
  ctx.fillStyle = mutedColor;
  ctx.direction = 'ltr';
  ctx.textBaseline = 'bottom';

  const pad = project.format === '16:9' ? (isBookScroll ? 84 : 54) : isBookScroll ? 168 : 64;
  const bottomY =
    project.format === '16:9' ? height - 50 : isBookScroll ? 1068 : height - 56;

  ctx.textAlign = 'left';
  ctx.fillText(
    `${String(pageIndex + 1).padStart(2, '0')} / ${String(totalPages).padStart(2, '0')}`,
    pad,
    bottomY
  );
  ctx.restore();

  ctx.restore();
}

function drawTypographyBlock(
  ctx: CanvasRenderingContext2D,
  opts: {
    page: QuotePage;
    project: StudioProject;
    centerX: number;
    topY: number;
    maxWidth: number;
    maxHeight: number;
    primaryTextColor: string;
    secondaryTextColor: string;
    enterProgress: number;
    underlineProgress: number;
    baseHeadlineSize: number;
    baseBodySize: number;
    headlineWeight?: number;
    bodyWeight?: number;
    boldStroke?: boolean;
  }
) {
  const {
    page,
    project,
    centerX,
    topY,
    maxWidth,
    maxHeight,
    primaryTextColor,
    secondaryTextColor,
    enterProgress,
    underlineProgress,
    baseHeadlineSize,
    baseBodySize,
    headlineWeight = 700,
    bodyWeight = 600,
    boldStroke = false,
  } = opts;

  const headlineText = page.headline.trim();
  const bodyText = page.body.trim();
  const headlineRtl = isRTLText(headlineText || bodyText);
  const bodyRtl = isRTLText(bodyText || headlineText);

  const headlineFontFamily = getFontCssName(project.fontFamily, headlineRtl, headlineText);
  const bodyFontFamily = getFontCssName(project.fontFamily, bodyRtl, bodyText);

  // Measure and fit headline + body strictly inside maxWidth & maxHeight
  let hSize = baseHeadlineSize;
  let bSize = baseBodySize;

  let hLines: string[] = [];
  let bLines: string[] = [];
  let hLineHeight = 0;
  let bLineHeight = 0;

  const safeMaxW = Math.max(80, maxWidth);
  const safeMaxH = Math.max(80, maxHeight);
  // Keep Nastaliq diagonal tails/diacritics slightly inside safeMaxW so glyphs never kiss border edges
  const wrapTargetW = headlineRtl || bodyRtl ? safeMaxW * 0.90 : safeMaxW * 0.96;

  for (let attempt = 0; attempt < 18; attempt++) {
    ctx.font = `${headlineWeight} ${hSize}px ${headlineFontFamily}`;
    hLines = headlineText ? wrapLines(ctx, headlineText, wrapTargetW) : [];
    hLineHeight = headlineRtl ? hSize * 1.9 : hSize * 1.32;

    ctx.font = `${bodyWeight} ${bSize}px ${bodyFontFamily}`;
    bLines = bodyText ? wrapLines(ctx, bodyText, wrapTargetW) : [];
    bLineHeight = bodyRtl ? bSize * 2.0 : bSize * 1.46;

    const topAscenderPad = headlineRtl || bodyRtl ? Math.round(hSize * 0.25) : 0;
    const totalH =
      topAscenderPad +
      hLines.length * hLineHeight +
      (hLines.length > 0 && bLines.length > 0 ? 32 : 0) +
      bLines.length * bLineHeight;

    if (totalH <= safeMaxH) break;
    hSize = Math.max(13, Math.round(hSize * 0.89));
    bSize = Math.max(11, Math.round(bSize * 0.89));
  }

  const topAscenderPad = headlineRtl || bodyRtl ? Math.round(hSize * 0.22) : 0;
  const totalBlockH =
    topAscenderPad +
    hLines.length * hLineHeight +
    (hLines.length > 0 && bLines.length > 0 ? 32 : 0) +
    bLines.length * bLineHeight;

  let cursorY =
    topY +
    topAscenderPad +
    Math.max(0, (safeMaxH - totalBlockH) * 0.28) +
    (1 - enterProgress) * 10;

  ctx.save();
  // Strict inner frame clip so no glyph/ascender ever spills out of the book/theme border
  ctx.beginPath();
  ctx.rect(centerX - safeMaxW / 2 - 4, topY - 4, safeMaxW + 8, safeMaxH + 8);
  ctx.clip();

  ctx.globalAlpha = enterProgress;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Draw Headline
  if (hLines.length > 0) {
    ctx.font = `${headlineWeight} ${hSize}px ${headlineFontFamily}`;
    ctx.fillStyle = primaryTextColor;
    ctx.direction = headlineRtl ? 'rtl' : 'ltr';

    for (const line of hLines) {
      const yPos = cursorY + hLineHeight / 2;
      if (boldStroke) {
        ctx.strokeStyle = primaryTextColor;
        ctx.lineWidth = Math.max(0.8, hSize * 0.025);
        ctx.lineJoin = 'round';
        ctx.strokeText(line, centerX, yPos);
      }
      ctx.fillText(line, centerX, yPos);
      cursorY += hLineHeight;
    }

    // Accent underline (signature bar)
    if (page.accentColor && page.accentColor !== 'transparent') {
      const barWidth = Math.min(safeMaxW * 0.78, 360) * underlineProgress;
      const barY = cursorY + 8;
      ctx.fillStyle = page.accentColor;
      ctx.beginPath();
      ctx.roundRect(centerX - barWidth / 2, barY, barWidth, 7, 3.5);
      ctx.fill();
    }
    cursorY += 32;
  }

  // Draw Body Lines
  if (bLines.length > 0) {
    ctx.font = `${bodyWeight} ${bSize}px ${bodyFontFamily}`;
    ctx.fillStyle = secondaryTextColor;
    ctx.direction = bodyRtl ? 'rtl' : 'ltr';

    for (const line of bLines) {
      if (line) {
        const yPos = cursorY + bLineHeight / 2;
        if (boldStroke) {
          ctx.strokeStyle = secondaryTextColor;
          ctx.lineWidth = Math.max(0.55, bSize * 0.022);
          ctx.lineJoin = 'round';
          ctx.strokeText(line, centerX, yPos);
        }
        ctx.fillText(line, centerX, yPos);
      }
      cursorY += bLineHeight;
    }
  }

  ctx.restore();
}

function drawDeskBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
) {
  const grad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.45,
    width * 0.1,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.78
  );
  grad.addColorStop(0, '#2A1B12');
  grad.addColorStop(0.6, '#180F0A');
  grad.addColorStop(1, '#0B0704');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle horizontal wood-table sheen
  ctx.save();
  ctx.strokeStyle = 'rgba(217, 179, 108, 0.035)';
  ctx.lineWidth = 1;
  for (let y = 24; y < height; y += 34) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHardcoverFront(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  project: StudioProject,
  isClosing: boolean
) {
  ctx.save();

  const pal = getThemePalette(project.theme);
  const isLightCover = Boolean(pal.coverIsLight);

  // Cream stacked page-edge thickness peeking on right & bottom fore-edges
  const edgeThick = Math.max(8, Math.round(w * 0.022));
  ctx.fillStyle = '#E8DAC0';
  ctx.beginPath();
  ctx.roundRect(x + 8, y + 6, w + edgeThick - 4, h + edgeThick * 0.45, [4, 14, 14, 4]);
  ctx.fill();
  ctx.strokeStyle = 'rgba(110, 82, 48, 0.35)';
  ctx.lineWidth = 1;
  for (let i = 3; i < edgeThick - 1; i += 3) {
    ctx.beginPath();
    ctx.moveTo(x + w + i - 2, y + 10);
    ctx.lineTo(x + w + i - 2, y + h - 4);
    ctx.stroke();
  }

  // Main Leather / Cloth Hardcover matching selected Theme
  const coverGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  coverGrad.addColorStop(0, pal.coverGrad[0]);
  coverGrad.addColorStop(0.5, pal.coverGrad[1]);
  coverGrad.addColorStop(1, pal.coverGrad[2]);

  ctx.fillStyle = coverGrad;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, [4, 16, 16, 4]);
  ctx.fill();

  // Spine binding band & stitched crease along left edge
  const spineW = Math.max(22, w * 0.075);
  const spineGrad = ctx.createLinearGradient(x, 0, x + spineW, 0);
  if (isLightCover) {
    spineGrad.addColorStop(0, '#4A1817');
    spineGrad.addColorStop(0.7, '#6A2523');
    spineGrad.addColorStop(1, 'rgba(74, 24, 23, 0)');
  } else {
    spineGrad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    spineGrad.addColorStop(0.65, 'rgba(255, 220, 160, 0.08)');
    spineGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  }
  ctx.fillStyle = spineGrad;
  ctx.fillRect(x, y, spineW, h);

  ctx.strokeStyle = isLightCover ? 'rgba(212, 168, 83, 0.7)' : 'rgba(217, 179, 108, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + spineW, y + 12);
  ctx.lineTo(x + spineW, y + h - 12);
  ctx.stroke();

  // Gold foil borders
  const inset = Math.max(20, Math.round(w * 0.055));
  const frameX = x + spineW + inset * 0.55;
  const frameY = y + inset;
  const frameW = w - spineW - inset * 1.45;
  const frameH = h - inset * 2;
  const goldColor = pal.goldColor;

  ctx.strokeStyle = goldColor;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(frameX, frameY, frameW, frameH);

  ctx.strokeStyle = isLightCover ? 'rgba(154, 111, 38, 0.45)' : 'rgba(217, 177, 94, 0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(frameX + 8, frameY + 8, frameW - 16, frameH - 16);

  // Ornamental gold diamond emblem at top & bottom center
  const cx = frameX + frameW / 2;
  const drawDiamond = (cy: number, r: number) => {
    ctx.fillStyle = goldColor;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 1.35, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r * 1.35, cy);
    ctx.closePath();
    ctx.fill();
  };
  drawDiamond(frameY + 34, 9);
  drawDiamond(frameY + frameH - 34, 9);

  // Clip strictly inside the hardcover inner foil border so title/badge never spill out
  ctx.save();
  ctx.beginPath();
  ctx.rect(frameX + 12, frameY + 12, frameW - 24, frameH - 24);
  ctx.clip();

  // Embossed Title auto-fitted inside frame
  const coverTitle =
    project.title.trim() ||
    project.pages[0]?.headline.trim() ||
    'KitabReel';
  const titleRtl = isRTLText(coverTitle);
  const titleFont = getFontCssName(project.fontFamily, titleRtl, coverTitle);

  const safeTitleMaxW = Math.max(80, frameW - 44);
  const safeTitleMaxH = frameH * 0.48;
  let fontSize = Math.min(48, Math.round(frameW * 0.105));
  let titleLines: string[] = [];
  let lineH = 0;

  for (let attempt = 0; attempt < 10; attempt++) {
    ctx.font = `800 ${fontSize}px ${titleFont}`;
    titleLines = wrapLines(ctx, coverTitle, safeTitleMaxW);
    lineH = titleRtl ? fontSize * 1.85 : fontSize * 1.3;
    if (titleLines.length * lineH <= safeTitleMaxH && titleLines.length <= 4) break;
    fontSize = Math.max(18, Math.round(fontSize * 0.88));
  }

  const blockH = titleLines.length * lineH;
  let ty = Math.max(frameY + 56, frameY + frameH * 0.42 - blockH / 2);

  const titleColor = pal.coverTitleColor;
  ctx.fillStyle = titleColor;
  ctx.strokeStyle = titleColor;
  ctx.lineWidth = Math.max(0.85, fontSize * 0.024);
  ctx.lineJoin = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = titleRtl ? 'rtl' : 'ltr';
  for (const line of titleLines) {
    const yPos = ty + lineH / 2;
    ctx.strokeText(line, cx, yPos);
    ctx.fillText(line, cx, yPos);
    ty += lineH;
  }

  // Subtle decorative divider line under title
  ctx.fillStyle = goldColor;
  ctx.fillRect(cx - frameW * 0.22, Math.min(frameY + frameH - 104, ty + 14), frameW * 0.44, 2.5);

  // Subtitle / Closing badge (bold brand imprint at video start & end)
  const brandName = project.channelWatermark.trim() || 'HBL Quotes';
  const badgeText = isClosing ? `${brandName} · ختمِ کتاب` : brandName;
  const badgeRtl = isRTLText(badgeText);
  let badgeSize = 24;
  const badgeFontFamily = badgeRtl
    ? '"Noto Nastaliq Urdu", serif'
    : '"Plus Jakarta Sans", "Playfair Display", sans-serif';
  ctx.font = `900 ${badgeSize}px ${badgeFontFamily}`;
  while (ctx.measureText(badgeText).width > frameW - 36 && badgeSize > 14) {
    badgeSize -= 1;
    ctx.font = `900 ${badgeSize}px ${badgeFontFamily}`;
  }
  ctx.fillStyle = titleColor;
  ctx.strokeStyle = titleColor;
  ctx.lineWidth = 0.8;
  ctx.lineJoin = 'round';
  ctx.direction = badgeRtl ? 'rtl' : 'ltr';
  ctx.strokeText(badgeText, cx, frameY + frameH - 68);
  ctx.fillText(badgeText, cx, frameY + frameH - 68);

  ctx.restore();
  ctx.restore();
}

let coverOffscreenCanvas: HTMLCanvasElement | null = null;

function getCoverOffscreenCanvas(width: number, height: number): HTMLCanvasElement {
  if (!coverOffscreenCanvas) {
    coverOffscreenCanvas = document.createElement('canvas');
  }
  if (coverOffscreenCanvas.width !== width || coverOffscreenCanvas.height !== height) {
    coverOffscreenCanvas.width = width;
    coverOffscreenCanvas.height = height;
  }
  return coverOffscreenCanvas;
}

function drawBookCoverTransition(
  ctx: CanvasRenderingContext2D,
  project: StudioProject,
  page: QuotePage,
  pageIndex: number,
  totalPages: number,
  width: number,
  height: number,
  localTime: number,
  openAmount: number,
  isClosing: boolean
) {
  const clampedOpen = Math.max(0, Math.min(1, openAmount));
  const eased =
    clampedOpen < 0.5
      ? 4 * clampedOpen * clampedOpen * clampedOpen
      : 1 - Math.pow(-2 * clampedOpen + 2, 3) / 2;

  drawDeskBackdrop(ctx, width, height);

  // Offscreen render of the open page spread so we can smoothly split & reveal it behind the swinging cover
  const off = getCoverOffscreenCanvas(width, height);
  const offCtx = off.getContext('2d');
  if (offCtx) {
    offCtx.clearRect(0, 0, width, height);
    drawSinglePageContent(
      offCtx,
      page,
      pageIndex,
      totalPages,
      project,
      width,
      height,
      localTime
    );
  }

  if (project.format === '16:9') {
    const pageW = width * (0.45 + 0.05 * eased);
    const pageH = height * (0.86 + 0.14 * eased);
    const topY = (height - pageH) / 2;
    const spineX = width * (0.275 + 0.225 * eased);

    // Table shadow beneath book
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    ctx.shadowBlur = 36;
    ctx.shadowOffsetY = 18;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    if (eased < 0.5) {
      ctx.fillRect(spineX, topY, pageW, pageH);
    } else {
      ctx.fillRect(spineX - pageW, topY, pageW * 2, pageH);
    }
    ctx.restore();

    // Right page is always visible underneath once cover starts lifting
    if (offCtx) {
      ctx.drawImage(
        off,
        width / 2,
        0,
        width / 2,
        height,
        spineX,
        topY,
        pageW,
        pageH
      );
    }

    // Left page is revealed once cover crosses 90 degrees
    if (eased >= 0.5 && offCtx) {
      ctx.drawImage(
        off,
        0,
        0,
        width / 2,
        height,
        spineX - pageW,
        topY,
        pageW,
        pageH
      );
    }

    // Hinged swinging book cover around spineX
    const angle = eased * Math.PI;
    const cosAngle = Math.cos(angle);
    const sinLift = Math.sin(angle);
    const coverScaleX = Math.max(0.015, Math.abs(cosAngle));

    if (cosAngle >= 0) {
      // Cast subtle shadow onto the right page underneath
      ctx.save();
      ctx.fillStyle = `rgba(0, 0, 0, ${(1 - eased * 2) * 0.32 + 0.08})`;
      ctx.fillRect(spineX, topY, pageW * coverScaleX, pageH);
      ctx.restore();

      ctx.save();
      ctx.translate(spineX, topY - sinLift * 10);
      ctx.scale(coverScaleX, 1 + sinLift * 0.025);
      drawHardcoverFront(ctx, 0, 0, pageW, pageH, project, isClosing);
      ctx.restore();
    } else {
      // Backside / endpaper swinging onto left side and blending into left open page
      const leftAlpha = Math.max(0, 1 - (eased - 0.5) * 2);
      if (leftAlpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = leftAlpha;
        ctx.translate(spineX, topY - sinLift * 10);
        ctx.scale(-coverScaleX, 1 + sinLift * 0.025);
        // Classic marbled parchment endpaper inside front cover
        const endGrad = ctx.createLinearGradient(0, 0, pageW, pageH);
        endGrad.addColorStop(0, '#E9DAC0');
        endGrad.addColorStop(1, '#D2BD99');
        ctx.fillStyle = endGrad;
        ctx.fillRect(0, 0, pageW, pageH);
        ctx.strokeStyle = 'rgba(130, 95, 52, 0.35)';
        ctx.lineWidth = 3;
        ctx.strokeRect(20, 20, pageW - 40, pageH - 40);
        ctx.restore();
      }
    }
  } else {
    // 9:16 Portrait hardcover open & close around left spine
    const bookW = width * (0.78 + 0.22 * eased);
    const bookH = height * (0.82 + 0.18 * eased);
    const bookX = (width - bookW) / 2;
    const bookY = (height - bookH) / 2;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 16;
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(bookX, bookY, bookW, bookH);
    ctx.restore();

    if (offCtx) {
      ctx.drawImage(off, 0, 0, width, height, bookX, bookY, bookW, bookH);
    }

    const coverScaleX = Math.max(0, 1 - eased * 1.15);
    if (coverScaleX > 0.01) {
      ctx.save();
      ctx.fillStyle = `rgba(0, 0, 0, ${coverScaleX * 0.35})`;
      ctx.fillRect(bookX, bookY, bookW, bookH);

      ctx.translate(bookX, bookY);
      ctx.scale(coverScaleX, 1);
      drawHardcoverFront(ctx, 0, 0, bookW, bookH, project, isClosing);
      ctx.restore();
    }
  }
}

function drawDisclaimerPage(
  ctx: CanvasRenderingContext2D,
  project: StudioProject,
  width: number,
  height: number,
  localTime: number
) {
  ctx.save();
  drawBackground(ctx, width, height, project.format, project.theme);

  const pal = getThemePalette(project.theme);
  const isDarkTheme = pal.isDark;
  const primaryColor = pal.primaryText;
  const secondaryColor = pal.secondaryText;
  const accentColor = pal.accentColor;
  const goldAccent = pal.goldColor;
  const mutedColor = pal.mutedColor;

  // 1. Rich Atmospheric Backdrop Over Book Spread (Vignette + Warm Spotlight)
  const ambientTint = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    width * 0.08,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.74
  );
  if (isDarkTheme) {
    ambientTint.addColorStop(0, 'rgba(138, 96, 38, 0.28)');
    ambientTint.addColorStop(0.55, 'rgba(24, 17, 12, 0.35)');
    ambientTint.addColorStop(1, 'rgba(5, 4, 3, 0.65)');
  } else {
    ambientTint.addColorStop(0, 'rgba(255, 249, 234, 0.42)');
    ambientTint.addColorStop(0.55, 'rgba(224, 198, 152, 0.24)');
    ambientTint.addColorStop(1, 'rgba(62, 40, 18, 0.38)');
  }
  ctx.fillStyle = ambientTint;
  ctx.fillRect(0, 0, width, height);

  // Subtle radial manuscript sunburst watermark behind plaque
  ctx.save();
  ctx.translate(width / 2, height * 0.48);
  ctx.strokeStyle = isDarkTheme
    ? 'rgba(217, 177, 94, 0.06)'
    : 'rgba(138, 96, 42, 0.07)';
  ctx.lineWidth = 1.2;
  const maxRadius = Math.max(width, height) * 0.52;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 60, Math.sin(a) * 60);
    ctx.lineTo(Math.cos(a) * maxRadius, Math.sin(a) * maxRadius);
    ctx.stroke();
  }
  ctx.restore();

  // Detect whether project content is Urdu/RTL
  const sample = `${project.title} ${project.pages[0]?.headline ?? ''} ${
    project.pages[0]?.body ?? ''
  }`;
  const isUrdu =
    isRTLText(sample) ||
    String(project.aiLanguage ?? '').toLowerCase().includes('urdu') ||
    project.ttsLanguage === 'ur';

  const customText = project.disclaimerText?.trim();
  const headline = isUrdu ? 'اہم وضاحت (Disclaimer)' : 'Important Disclaimer';
  const bodyText =
    customText ||
    (isUrdu
      ? 'اس ویڈیو میں پیش کی گئی تمام معلومات عمومی و مستند انٹرنیٹ ذرائع سے لی گئی ہیں۔\nاپنے مکمل اطمینان اور تصدیق کے لیے آپ خود بھی مزید تحقیق یا ماہرین سے مشورہ کر سکتے ہیں۔'
      : 'All information presented in this video is compiled from general public and internet research sources.\nFor your own assurance, please feel free to research further or consult a qualified specialist.');

  const enterProgress = Math.min(1, localTime / 0.55);
  const easedEnter = 1 - Math.pow(1 - enterProgress, 3);

  // 2. Illuminated Frontispiece Plaque (strictly clear of scroll / theme inner borders)
  const isBookScroll = project.theme === 'parchment-book';
  const padX = project.format === '16:9' ? 120 : isBookScroll ? 150 : 62;
  const padY = project.format === '16:9' ? 76 : isBookScroll ? 210 : 168;
  const cardX = padX;
  const cardY = padY;
  const cardW = width - padX * 2;
  const cardH = height - padY * 2;
  const cornerR = 18;

  const drawRoundedCardPath = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  };

  ctx.save();
  ctx.shadowColor = isDarkTheme ? 'rgba(0, 0, 0, 0.72)' : 'rgba(42, 26, 10, 0.28)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 14;
  drawRoundedCardPath(cardX, cardY, cardW, cardH, cornerR);
  const plaqueGrad = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH);
  if (isDarkTheme) {
    plaqueGrad.addColorStop(0, 'rgba(28, 22, 16, 0.90)');
    plaqueGrad.addColorStop(0.5, 'rgba(20, 16, 12, 0.94)');
    plaqueGrad.addColorStop(1, 'rgba(15, 11, 8, 0.92)');
  } else {
    plaqueGrad.addColorStop(0, 'rgba(255, 250, 238, 0.90)');
    plaqueGrad.addColorStop(0.5, 'rgba(250, 241, 222, 0.92)');
    plaqueGrad.addColorStop(1, 'rgba(241, 227, 200, 0.90)');
  }
  ctx.fillStyle = plaqueGrad;
  ctx.fill();
  ctx.restore();

  // Outer gold frame + inner fine crimson/gold rule
  ctx.save();
  drawRoundedCardPath(cardX, cardY, cardW, cardH, cornerR);
  ctx.strokeStyle = isDarkTheme
    ? 'rgba(217, 177, 94, 0.55)'
    : 'rgba(155, 114, 40, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  drawRoundedCardPath(cardX + 10, cardY + 10, cardW - 20, cardH - 20, cornerR - 6);
  ctx.strokeStyle = isDarkTheme
    ? 'rgba(217, 177, 94, 0.24)'
    : 'rgba(159, 27, 27, 0.22)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // 4 Ornamental corner diamonds
  const cornerPts = [
    [cardX + 20, cardY + 20],
    [cardX + cardW - 20, cardY + 20],
    [cardX + 20, cardY + cardH - 20],
    [cardX + cardW - 20, cardY + cardH - 20],
  ];
  ctx.fillStyle = goldAccent;
  for (const [cx, cy] of cornerPts) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx + 5, cy);
    ctx.lineTo(cx, cy + 5);
    ctx.lineTo(cx - 5, cy);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const centerX = width / 2;
  const maxWidth = project.format === '16:9' ? cardW * 0.84 : cardW * 0.84;

  // 3. Ornate Top Seal Crest + Bold Brand Label + Horizontal Filigree Wings
  const crestY = cardY + (project.format === '16:9' ? 74 : isBookScroll ? 74 : 96);
  ctx.save();
  ctx.globalAlpha = 0.35 + 0.65 * easedEnter;

  const wingGap = 42;
  const wingLen = project.format === '16:9' ? 140 : isBookScroll ? 54 : 88;
  ctx.strokeStyle = isDarkTheme
    ? 'rgba(217, 177, 94, 0.45)'
    : 'rgba(155, 114, 40, 0.42)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(centerX - wingGap - wingLen, crestY);
  ctx.lineTo(centerX - wingGap, crestY);
  ctx.moveTo(centerX + wingGap, crestY);
  ctx.lineTo(centerX + wingGap + wingLen, crestY);
  ctx.stroke();

  // Double ring crest
  ctx.strokeStyle = goldAccent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(centerX, crestY, 27, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(centerX, crestY, 21, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = accentColor;
  ctx.font = '800 24px "Playfair Display", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'ltr';
  ctx.fillText('i', centerX, crestY + 1);

  // Bold Brand Name at Start (e.g. HBL Quotes)
  const disclaimerBrand = project.channelWatermark.trim() || 'HBL Quotes';
  const disclaimerBrandRtl = isRTLText(disclaimerBrand);
  let dBrandSize = project.format === '16:9' ? 22 : isBookScroll ? 18 : 20;
  const dBrandFont = disclaimerBrandRtl
    ? '"Noto Nastaliq Urdu", serif'
    : '"Plus Jakarta Sans", "Outfit", sans-serif';
  ctx.font = `900 ${dBrandSize}px ${dBrandFont}`;
  while (ctx.measureText(disclaimerBrand).width > cardW - 56 && dBrandSize > 12) {
    dBrandSize -= 1;
    ctx.font = `900 ${dBrandSize}px ${dBrandFont}`;
  }
  ctx.fillStyle = primaryColor;
  ctx.strokeStyle = primaryColor;
  ctx.lineWidth = 0.65;
  ctx.lineJoin = 'round';
  ctx.direction = disclaimerBrandRtl ? 'rtl' : 'ltr';
  ctx.strokeText(disclaimerBrand, centerX, crestY + 46);
  ctx.fillText(disclaimerBrand, centerX, crestY + 46);
  ctx.restore();

  const syntheticDisclaimerPage: QuotePage = {
    id: 'disclaimer',
    headline,
    body: bodyText,
    voiceoverScript: '',
    illustration: 'none',
    accentColor,
    duration: DISCLAIMER_DURATION,
  };

  drawTypographyBlock(ctx, {
    page: syntheticDisclaimerPage,
    project,
    centerX,
    topY: crestY + (project.format === '16:9' ? 66 : 70),
    maxWidth,
    maxHeight: cardH - (project.format === '16:9' ? 220 : 246),
    primaryTextColor: primaryColor,
    secondaryTextColor: secondaryColor,
    enterProgress: easedEnter,
    underlineProgress: Math.min(1, Math.max(0, (localTime - 0.1) / 0.5)),
    baseHeadlineSize: project.format === '16:9' ? 42 : isBookScroll ? 32 : 38,
    baseBodySize: project.format === '16:9' ? 28 : isBookScroll ? 22 : 26,
    headlineWeight: 800,
    bodyWeight: 700,
    boldStroke: true,
  });

  // Subtle 3-second pace rule inside plaque bottom + bold clean footer
  const footerPad = cardX + (isBookScroll && project.format === '9:16' ? 24 : 36);
  const footerY = cardY + cardH - 26;
  const barY = footerY - 28;
  const barW = cardW - (footerPad - cardX) * 2;
  const stayProgress = Math.min(1, Math.max(0, localTime / DISCLAIMER_DURATION));

  ctx.save();
  ctx.fillStyle = isDarkTheme
    ? 'rgba(217, 177, 94, 0.14)'
    : 'rgba(155, 114, 40, 0.14)';
  ctx.fillRect(footerPad, barY, barW, 3);
  ctx.fillStyle = accentColor;
  ctx.fillRect(footerPad, barY, barW * stayProgress, 3);

  const labelFontSize = isBookScroll && project.format === '9:16' ? 11 : 13;
  ctx.font = `700 ${labelFontSize}px "JetBrains Mono", monospace`;
  ctx.fillStyle = mutedColor;
  ctx.direction = 'ltr';
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  ctx.fillText('DISCLAIMER · NOTICE', footerPad, footerY);
  if (disclaimerBrand) {
    ctx.textAlign = 'right';
    ctx.font = `800 ${isBookScroll && project.format === '9:16' ? 13 : 16}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = primaryColor;
    ctx.fillText(disclaimerBrand, width - footerPad, footerY);
  }
  ctx.restore();

  ctx.restore();
}

export function renderVideoFrame(
  ctx: CanvasRenderingContext2D,
  project: StudioProject,
  timings: PageTiming[],
  totalDuration: number,
  currentTime: number
) {
  const width = project.format === '16:9' ? 1280 : 720;
  const height = project.format === '16:9' ? 720 : 1280;

  if (timings.length === 0) {
    drawBackground(ctx, width, height, project.format, project.theme);
    return;
  }

  const clampedTime = Math.max(0, Math.min(totalDuration - 0.001, currentTime));
  const hasDisclaimer = project.showDisclaimer !== false;
  const firstPage = timings[0];

  if (hasDisclaimer) {
    // 1. Hardcover Book Opens (0.0s -> 0.85s) directly onto the Disclaimer Page
    if (clampedTime < BOOK_OPEN_DURATION) {
      const off = getCoverOffscreenCanvas(width, height);
      const offCtx = off.getContext('2d');
      if (offCtx) {
        offCtx.clearRect(0, 0, width, height);
        drawDisclaimerPage(offCtx, project, width, height, Math.max(0.25, clampedTime));
      }

      const openAmount = clampedTime / BOOK_OPEN_DURATION;
      const eased =
        openAmount < 0.5
          ? 4 * openAmount * openAmount * openAmount
          : 1 - Math.pow(-2 * openAmount + 2, 3) / 2;

      drawDeskBackdrop(ctx, width, height);

      if (project.format === '16:9') {
        const pageW = width * (0.45 + 0.05 * eased);
        const pageH = height * (0.86 + 0.14 * eased);
        const topY = (height - pageH) / 2;
        const spineX = width * (0.275 + 0.225 * eased);

        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
        ctx.shadowBlur = 36;
        ctx.shadowOffsetY = 18;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fillRect(
          eased < 0.5 ? spineX : spineX - pageW,
          topY,
          eased < 0.5 ? pageW : pageW * 2,
          pageH
        );
        ctx.restore();

        ctx.drawImage(off, width / 2, 0, width / 2, height, spineX, topY, pageW, pageH);
        if (eased >= 0.5) {
          ctx.drawImage(off, 0, 0, width / 2, height, spineX - pageW, topY, pageW, pageH);
        }

        const angle = eased * Math.PI;
        const cosAngle = Math.cos(angle);
        const sinLift = Math.sin(angle);
        const coverScaleX = Math.max(0.015, Math.abs(cosAngle));

        if (cosAngle >= 0) {
          ctx.save();
          ctx.fillStyle = `rgba(0, 0, 0, ${(1 - eased * 2) * 0.32 + 0.08})`;
          ctx.fillRect(spineX, topY, pageW * coverScaleX, pageH);
          ctx.restore();

          ctx.save();
          ctx.translate(spineX, topY - sinLift * 10);
          ctx.scale(coverScaleX, 1 + sinLift * 0.025);
          drawHardcoverFront(ctx, 0, 0, pageW, pageH, project, false);
          ctx.restore();
        } else {
          const leftAlpha = Math.max(0, 1 - (eased - 0.5) * 2);
          if (leftAlpha > 0.01) {
            ctx.save();
            ctx.globalAlpha = leftAlpha;
            ctx.translate(spineX, topY - sinLift * 10);
            ctx.scale(-coverScaleX, 1 + sinLift * 0.025);
            const endGrad = ctx.createLinearGradient(0, 0, pageW, pageH);
            endGrad.addColorStop(0, '#E9DAC0');
            endGrad.addColorStop(1, '#D2BD99');
            ctx.fillStyle = endGrad;
            ctx.fillRect(0, 0, pageW, pageH);
            ctx.strokeStyle = 'rgba(130, 95, 52, 0.35)';
            ctx.lineWidth = 3;
            ctx.strokeRect(20, 20, pageW - 40, pageH - 40);
            ctx.restore();
          }
        }
      } else {
        const bookW = width * (0.78 + 0.22 * eased);
        const bookH = height * (0.82 + 0.18 * eased);
        const bookX = (width - bookW) / 2;
        const bookY = (height - bookH) / 2;

        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
        ctx.shadowBlur = 32;
        ctx.shadowOffsetY = 16;
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fillRect(bookX, bookY, bookW, bookH);
        ctx.restore();

        ctx.drawImage(off, 0, 0, width, height, bookX, bookY, bookW, bookH);
        const coverScaleX = Math.max(0, 1 - eased * 1.15);
        if (coverScaleX > 0.01) {
          ctx.save();
          ctx.fillStyle = `rgba(0, 0, 0, ${coverScaleX * 0.35})`;
          ctx.fillRect(bookX, bookY, bookW, bookH);
          ctx.translate(bookX, bookY);
          ctx.scale(coverScaleX, 1);
          drawHardcoverFront(ctx, 0, 0, bookW, bookH, project, false);
          ctx.restore();
        }
      }

      if (project.showProgressBar) {
        const progress = clampedTime / totalDuration;
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
        ctx.fillRect(0, height - 6, width, 6);
        ctx.fillStyle = '#DC2626';
        ctx.fillRect(0, height - 6, width * progress, 6);
        ctx.restore();
      }
      return;
    }

    // 2. 3-Second Disclaimer Page (0.85s -> 3.85s), flipping into Page 1 over final 0.45s
    if (clampedTime < INTRO_TOTAL_DURATION) {
      const disclaimerLocal = clampedTime - BOOK_OPEN_DURATION;
      const flipDur = 0.45;
      const timeLeft = INTRO_TOTAL_DURATION - clampedTime;

      if (timeLeft < flipDur) {
        const t = 1 - timeLeft / flipDur;
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

        drawSinglePageContent(
          ctx,
          firstPage.page,
          0,
          timings.length,
          project,
          width,
          height,
          0.55
        );

        if (project.format === '16:9') {
          if (eased < 0.5) {
            drawDisclaimerPage(ctx, project, width, height, disclaimerLocal);
            const foldScale = 1 - eased * 2;
            ctx.save();
            ctx.beginPath();
            ctx.rect(width / 2, 0, width / 2, height);
            ctx.clip();
            drawSinglePageContent(ctx, firstPage.page, 0, timings.length, project, width, height, 0.55);
            ctx.restore();

            ctx.save();
            ctx.translate(width / 2, 0);
            ctx.scale(Math.max(0.01, foldScale), 1);
            ctx.translate(-width / 2, 0);
            ctx.beginPath();
            ctx.rect(width / 2, 0, width / 2, height);
            ctx.clip();
            drawDisclaimerPage(ctx, project, width, height, disclaimerLocal);
            ctx.fillStyle = `rgba(0,0,0,${eased * 0.45})`;
            ctx.fillRect(width / 2, 0, width / 2, height);
            ctx.restore();
          } else {
            const foldScale = (eased - 0.5) * 2;
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, width / 2, height);
            ctx.clip();
            drawDisclaimerPage(ctx, project, width, height, disclaimerLocal);
            ctx.restore();

            ctx.save();
            ctx.translate(width / 2, 0);
            ctx.scale(Math.max(0.01, foldScale), 1);
            ctx.translate(-width / 2, 0);
            ctx.beginPath();
            ctx.rect(0, 0, width / 2, height);
            ctx.clip();
            drawSinglePageContent(ctx, firstPage.page, 0, timings.length, project, width, height, 0.55);
            ctx.fillStyle = `rgba(0,0,0,${(1 - eased) * 0.4})`;
            ctx.fillRect(0, 0, width / 2, height);
            ctx.restore();
          }
        } else {
          ctx.save();
          ctx.scale(Math.max(0.01, 1 - eased), 1);
          drawDisclaimerPage(ctx, project, width, height, disclaimerLocal);
          ctx.fillStyle = `rgba(0,0,0,${eased * 0.35})`;
          ctx.fillRect(0, 0, width, height);
          ctx.restore();
        }
      } else {
        drawDisclaimerPage(ctx, project, width, height, disclaimerLocal);
      }

      if (project.showProgressBar) {
        const progress = clampedTime / totalDuration;
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
        ctx.fillRect(0, height - 6, width, 6);
        ctx.fillStyle = '#DC2626';
        ctx.fillRect(0, height - 6, width * progress, 6);
        ctx.restore();
      }
      return;
    }
  } else {
    // No Disclaimer: Book Opens (0.0s -> 0.85s) directly onto Page 1
    const openDuration = Math.min(BOOK_OPEN_DURATION, totalDuration * 0.25);
    if (clampedTime < openDuration) {
      const openAmount = clampedTime / Math.max(0.01, openDuration);
      drawBookCoverTransition(
        ctx,
        project,
        firstPage.page,
        0,
        timings.length,
        width,
        height,
        Math.max(0.35, clampedTime),
        openAmount,
        false
      );
      if (project.showProgressBar) {
        const progress = clampedTime / totalDuration;
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
        ctx.fillRect(0, height - 6, width, 6);
        ctx.fillStyle = '#DC2626';
        ctx.fillRect(0, height - 6, width * progress, 6);
        ctx.restore();
      }
      return;
    }
  }

  // Book Closing Outro (last 0.95s of video)
  const closeDuration = Math.min(0.95, totalDuration * 0.25);
  const closeStart = totalDuration - closeDuration;
  if (clampedTime >= closeStart) {
    const lastIdx = timings.length - 1;
    const lastTiming = timings[lastIdx];
    const closeProgress = (clampedTime - closeStart) / Math.max(0.01, closeDuration);
    drawBookCoverTransition(
      ctx,
      project,
      lastTiming.page,
      lastIdx,
      timings.length,
      width,
      height,
      clampedTime - lastTiming.startTime,
      1 - closeProgress,
      true
    );
    if (project.showProgressBar) {
      const progress = clampedTime / totalDuration;
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.fillRect(0, height - 6, width, 6);
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(0, height - 6, width * progress, 6);
      ctx.restore();
    }
    return;
  }

  let currentIdx = timings.findIndex(
    (t) => clampedTime >= t.startTime && clampedTime < t.endTime
  );
  if (currentIdx === -1) currentIdx = timings.length - 1;

  const currentTiming = timings[currentIdx];
  const localTime = clampedTime - currentTiming.startTime;
  const transDuration = 0.38;
  const hasNext = currentIdx < timings.length - 1;
  const timeLeft = currentTiming.endTime - clampedTime;

  if (hasNext && timeLeft < transDuration) {
    const t = 1 - timeLeft / transDuration; // 0 -> 1
    const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const nextTiming = timings[currentIdx + 1];

    if (project.transition === 'fade') {
      drawSinglePageContent(
        ctx,
        currentTiming.page,
        currentIdx,
        timings.length,
        project,
        width,
        height,
        localTime
      );
      ctx.save();
      ctx.globalAlpha = eased;
      drawSinglePageContent(
        ctx,
        nextTiming.page,
        currentIdx + 1,
        timings.length,
        project,
        width,
        height,
        0.55
      );
      ctx.restore();
    } else if (project.transition === 'slide') {
      drawSinglePageContent(
        ctx,
        nextTiming.page,
        currentIdx + 1,
        timings.length,
        project,
        width,
        height,
        0.55
      );
      ctx.save();
      const offsetX = project.format === '16:9' ? -width * eased : 0;
      const offsetY = project.format === '9:16' ? -height * eased : 0;
      ctx.translate(offsetX, offsetY);
      drawSinglePageContent(
        ctx,
        currentTiming.page,
        currentIdx,
        timings.length,
        project,
        width,
        height,
        localTime
      );
      ctx.restore();
    } else if (project.transition === 'zoom-dissolve') {
      drawSinglePageContent(
        ctx,
        nextTiming.page,
        currentIdx + 1,
        timings.length,
        project,
        width,
        height,
        0.55
      );
      ctx.save();
      const zoom = 1 + 0.06 * eased;
      ctx.globalAlpha = 1 - eased;
      ctx.translate(width / 2, height / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-width / 2, -height / 2);
      drawSinglePageContent(
        ctx,
        currentTiming.page,
        currentIdx,
        timings.length,
        project,
        width,
        height,
        localTime
      );
      ctx.restore();
    } else if (project.transition === 'wipe-ink') {
      drawSinglePageContent(
        ctx,
        currentTiming.page,
        currentIdx,
        timings.length,
        project,
        width,
        height,
        localTime
      );
      const wipeX = project.format === '16:9' ? width * (1 - eased) : 0;
      const wipeY = project.format === '9:16' ? height * (1 - eased) : 0;
      ctx.save();
      ctx.beginPath();
      if (project.format === '16:9') {
        ctx.rect(wipeX, 0, width - wipeX, height);
      } else {
        ctx.rect(0, wipeY, width, height - wipeY);
      }
      ctx.clip();
      drawSinglePageContent(
        ctx,
        nextTiming.page,
        currentIdx + 1,
        timings.length,
        project,
        width,
        height,
        0.55
      );
      ctx.restore();

      // Delicate glowing gold leading edge during wipe
      ctx.save();
      const beamColor = 'rgba(217, 179, 108, 0.72)';
      if (project.format === '16:9') {
        const g = ctx.createLinearGradient(wipeX - 18, 0, wipeX + 18, 0);
        g.addColorStop(0, 'rgba(217,179,108,0)');
        g.addColorStop(0.5, beamColor);
        g.addColorStop(1, 'rgba(217,179,108,0)');
        ctx.fillStyle = g;
        ctx.fillRect(wipeX - 18, 0, 36, height);
      } else {
        const g = ctx.createLinearGradient(0, wipeY - 18, 0, wipeY + 18);
        g.addColorStop(0, 'rgba(217,179,108,0)');
        g.addColorStop(0.5, beamColor);
        g.addColorStop(1, 'rgba(217,179,108,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, wipeY - 18, width, 36);
      }
      ctx.restore();
    } else if (project.transition === 'book-swap') {
      drawDeskBackdrop(ctx, width, height);
      ctx.save();
      if (eased < 0.5) {
        const sx = Math.max(0.02, 1 - eased * 2);
        ctx.translate(width / 2, height / 2);
        ctx.scale(sx, 0.94 + 0.06 * sx);
        ctx.translate(-width / 2, -height / 2);
        drawSinglePageContent(
          ctx,
          currentTiming.page,
          currentIdx,
          timings.length,
          project,
          width,
          height,
          localTime
        );
      } else {
        const sx = Math.max(0.02, (eased - 0.5) * 2);
        ctx.translate(width / 2, height / 2);
        ctx.scale(sx, 0.94 + 0.06 * sx);
        ctx.translate(-width / 2, -height / 2);
        drawSinglePageContent(
          ctx,
          nextTiming.page,
          currentIdx + 1,
          timings.length,
          project,
          width,
          height,
          0.55
        );
      }
      ctx.restore();
    } else if (project.transition === 'curl-turn') {
      // Curved Page Curl Peel with angled fold highlight & shadow
      drawSinglePageContent(
        ctx,
        nextTiming.page,
        currentIdx + 1,
        timings.length,
        project,
        width,
        height,
        0.55
      );
      const peelX = width * (1 - eased);
      const skew = Math.sin(eased * Math.PI) * (project.format === '16:9' ? 85 : 55);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(peelX + skew * 0.4, 0);
      ctx.quadraticCurveTo(peelX - skew, height * 0.5, peelX + skew * 0.4, height);
      ctx.lineTo(0, height);
      ctx.closePath();
      ctx.clip();
      drawSinglePageContent(
        ctx,
        currentTiming.page,
        currentIdx,
        timings.length,
        project,
        width,
        height,
        localTime
      );
      ctx.restore();

      // Warm rolled-paper shadow strip along curved edge
      ctx.save();
      ctx.strokeStyle = 'rgba(42, 24, 10, 0.28)';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(peelX + skew * 0.4, 0);
      ctx.quadraticCurveTo(peelX - skew, height * 0.5, peelX + skew * 0.4, height);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 248, 228, 0.55)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    } else {
      // Authentic Page-Flip Transition
      drawSinglePageContent(
        ctx,
        nextTiming.page,
        currentIdx + 1,
        timings.length,
        project,
        width,
        height,
        0.55
      );

      ctx.save();
      if (project.format === '16:9') {
        // Left half of current page stays until fold crosses spine
        if (eased < 0.5) {
          drawSinglePageContent(
            ctx,
            currentTiming.page,
            currentIdx,
            timings.length,
            project,
            width,
            height,
            localTime
          );
          // Turning right half
          const foldScale = 1 - eased * 2;
          ctx.save();
          ctx.beginPath();
          ctx.rect(width / 2, 0, width / 2, height);
          ctx.clip();
          drawSinglePageContent(
            ctx,
            nextTiming.page,
            currentIdx + 1,
            timings.length,
            project,
            width,
            height,
            0.55
          );
          ctx.restore();

          ctx.save();
          ctx.translate(width / 2, 0);
          ctx.scale(Math.max(0.01, foldScale), 1);
          ctx.translate(-width / 2, 0);
          ctx.beginPath();
          ctx.rect(width / 2, 0, width / 2, height);
          ctx.clip();
          drawSinglePageContent(
            ctx,
            currentTiming.page,
            currentIdx,
            timings.length,
            project,
            width,
            height,
            localTime
          );
          ctx.fillStyle = `rgba(0,0,0,${eased * 0.45})`;
          ctx.fillRect(width / 2, 0, width / 2, height);
          ctx.restore();
        } else {
          // Second half of turn onto left side
          const foldScale = (eased - 0.5) * 2;
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, width / 2, height);
          ctx.clip();
          drawSinglePageContent(
            ctx,
            currentTiming.page,
            currentIdx,
            timings.length,
            project,
            width,
            height,
            localTime
          );
          ctx.restore();

          ctx.save();
          ctx.translate(width / 2, 0);
          ctx.scale(Math.max(0.01, foldScale), 1);
          ctx.translate(-width / 2, 0);
          ctx.beginPath();
          ctx.rect(0, 0, width / 2, height);
          ctx.clip();
          drawSinglePageContent(
            ctx,
            nextTiming.page,
            currentIdx + 1,
            timings.length,
            project,
            width,
            height,
            0.55
          );
          ctx.fillStyle = `rgba(0,0,0,${(1 - eased) * 0.4})`;
          ctx.fillRect(0, 0, width / 2, height);
          ctx.restore();
        }
      } else {
        // 9:16 Vertical curl sweep
        ctx.save();
        ctx.scale(Math.max(0.01, 1 - eased), 1);
        drawSinglePageContent(
          ctx,
          currentTiming.page,
          currentIdx,
          timings.length,
          project,
          width,
          height,
          localTime
        );
        ctx.fillStyle = `rgba(0,0,0,${eased * 0.35})`;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
      ctx.restore();
    }
  } else {
    drawSinglePageContent(
      ctx,
      currentTiming.page,
      currentIdx,
      timings.length,
      project,
      width,
      height,
      localTime
    );
  }

  // Optional bottom video progress strip (like YouTube screenshot)
  if (project.showProgressBar) {
    const progress = clampedTime / totalDuration;
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fillRect(0, height - 6, width, 6);
    ctx.fillStyle = '#DC2626';
    ctx.fillRect(0, height - 6, width * progress, 6);
    ctx.restore();
  }
}

export function getBookSoundEvents(
  timings: PageTiming[],
  totalDuration: number,
  showDisclaimer = true
): BookSoundEvent[] {
  if (timings.length === 0 || totalDuration <= 0.2) return [];
  const events: BookSoundEvent[] = [];

  // 1. Hardcover book opens at 0.06s
  events.push({ time: 0.06, kind: 'open' });

  const closeDuration = Math.min(0.95, totalDuration * 0.25);
  const closeStart = totalDuration - closeDuration;

  // 2. Disclaimer page turns onto Page 1
  if (showDisclaimer) {
    const disclaimerFlipTime = INTRO_TOTAL_DURATION - 0.45;
    if (disclaimerFlipTime > 0.5 && disclaimerFlipTime < closeStart - 0.15) {
      events.push({ time: Number(disclaimerFlipTime.toFixed(3)), kind: 'flip' });
    }
  }

  // 3. Page turn sound synchronized with every inter-page transition animation
  for (let i = 0; i < timings.length - 1; i++) {
    const tTime = timings[i].endTime - 0.38;
    if (tTime > 0.25 && tTime < closeStart - 0.15) {
      events.push({ time: Number(tTime.toFixed(3)), kind: 'flip' });
    }
  }

  // 4. Hardcover book closes smoothly at end
  if (closeStart > 0.4) {
    events.push({ time: Number((closeStart + 0.1).toFixed(3)), kind: 'close' });
  }

  return events.sort((a, b) => a.time - b.time);
}
