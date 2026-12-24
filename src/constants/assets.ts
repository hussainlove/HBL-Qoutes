import {
  IllustrationPreset,
  QuotePage,
  StudioProject,
  VoiceOption,
} from '../types/studio';

export const PARCHMENT_BOOK_BG = '/src/assets/images/parchment_open_book_1797061553979.jpg';
export const PARCHMENT_VERTICAL_BG = '/src/assets/images/parchment_vertical_scroll_1797061554397.jpg';

export const ILLUSTRATION_OPTIONS: Array<{
  id: IllustrationPreset;
  label: string;
  imageUrl?: string;
}> = [
  {
    id: 'digestive',
    label: 'Digestive Anatomy',
    imageUrl: '/src/assets/images/digestive_anatomy_art_1797061554347.jpg',
  },
  {
    id: 'herbal',
    label: 'Herbal Remedies',
    imageUrl: '/src/assets/images/herbal_remedies_art_1797061554845.jpg',
  },
  {
    id: 'heart',
    label: 'Heart & Olives',
    imageUrl: '/src/assets/images/heart_wellness_art_1797061555245.jpg',
  },
  {
    id: 'wisdom',
    label: 'Lantern & Qalam',
    imageUrl: '/src/assets/images/wisdom_lantern_art_1797061556112.jpg',
  },
  {
    id: 'none',
    label: 'Text Only',
  },
];

export const VOICE_OPTIONS: Array<{
  id: VoiceOption;
  label: string;
  gender: 'male' | 'female';
  tone: string;
}> = [
  { id: 'Charon', label: 'Charon', gender: 'male', tone: 'Deep, calm & authoritative' },
  { id: 'Kore', label: 'Kore', gender: 'female', tone: 'Clear, warm & articulate' },
  { id: 'Fenrir', label: 'Fenrir', gender: 'male', tone: 'Strong, storytelling resonance' },
  { id: 'Zephyr', label: 'Zephyr', gender: 'female', tone: 'Gentle, reflective & soft' },
  { id: 'Puck', label: 'Puck', gender: 'male', tone: 'Energetic Shorts narrator' },
];

export function resolvePageGender(
  project: Pick<StudioProject, 'voiceGender'>,
  page: Pick<QuotePage, 'voiceGender'>,
  pageIndex: number
): 'male' | 'female' {
  if (page.voiceGender === 'male' || page.voiceGender === 'female') {
    return page.voiceGender;
  }
  const mode = project.voiceGender ?? 'both';
  if (mode === 'male') return 'male';
  if (mode === 'female') return 'female';
  return pageIndex % 2 === 0 ? 'male' : 'female';
}

export const ACCENT_SWATCHES = [
  { label: 'Crimson', value: '#DC2626' },
  { label: 'Amber Gold', value: '#B45309' },
  { label: 'Emerald', value: '#047857' },
  { label: 'Ink Black', value: '#1C1917' },
  { label: 'None', value: 'transparent' },
];

export const DEFAULT_PROJECT: StudioProject = {
  title: 'معدہ اور صحت کے سنہری اصول',
  format: '16:9',
  theme: 'parchment-book',
  transition: 'page-flip',
  fontFamily: 'noto-nastaliq',
  ttsProvider: 'gemini-ai',
  freeVoiceTone: 'natural',
  ttsLanguage: 'auto',
  voiceGender: 'both',
  voiceName: 'Charon',
  voiceStyle: 'Warm, calm, authentic Pakistani Urdu studio narrator with crisp pronunciation',
  channelWatermark: 'HBL Quotes',
  showProgressBar: true,
  pages: [
    {
      id: 'page-1',
      headline: 'معدہ خراب رہتا ہو!',
      body: 'تو کھانا کھاتے وقت ایک چیز کھا لیں\nنہ قبض ہوگی نہ گیس؟',
      voiceoverScript: 'معدہ خراب رہتا ہو! تو کھانا کھاتے وقت ایک چیز کھا لیں، نہ قبض ہوگی نہ گیس؟',
      syncVoiceWithText: true,
      illustration: 'digestive',
      accentColor: '#DC2626',
      duration: 6,
    },
    {
      id: 'page-2',
      headline: 'ادرک اور پودینہ کا نسخہ',
      body: 'کھانے کے درمیان تھوڑا سا ادرک اور پودینہ\nہاضمے کو فوراً بہتر کر دیتا ہے',
      voiceoverScript: 'ادرک اور پودینہ کا نسخہ۔ کھانے کے درمیان تھوڑا سا ادرک اور پودینہ ہاضمے کو فوراً بہتر کر دیتا ہے۔',
      syncVoiceWithText: true,
      illustration: 'herbal',
      accentColor: '#DC2626',
      duration: 6,
    },
    {
      id: 'page-3',
      headline: 'دل اور شریانوں کی حفاظت',
      body: 'صبح نہار منہ زیتون کا تیل اور انار\nخون کی روانی کو بہترین رکھتا ہے',
      voiceoverScript: 'دل اور شریانوں کی حفاظت۔ صبح نہار منہ زیتون کا تیل اور انار خون کی روانی کو بہترین رکھتا ہے۔',
      syncVoiceWithText: true,
      illustration: 'heart',
      accentColor: '#DC2626',
      duration: 5.5,
    },
    {
      id: 'page-4',
      headline: 'خاموشی اور شکر گزاری',
      body: 'جو دل شکر گزار رہتا ہے\nاس میں غم زیادہ دیر نہیں ٹھہرتا',
      voiceoverScript: 'خاموشی اور شکر گزاری۔ جو دل شکر گزار رہتا ہے، اس میں غم زیادہ دیر نہیں ٹھہرتا۔',
      syncVoiceWithText: true,
      illustration: 'wisdom',
      accentColor: '#B45309',
      duration: 5.5,
    },
  ],
};
