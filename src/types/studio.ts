export type VideoFormat = '16:9' | '9:16';

export type BookTheme =
  | 'parchment-book'
  | 'royal-dark'
  | 'ivory-editorial'
  | 'islamic-emerald'
  | 'midnight-sapphire'
  | 'rose-vellum'
  | 'sepia-leather'
  | 'minimal-slate'
  | 'sage-botanical';

export type TransitionStyle =
  | 'page-flip'
  | 'curl-turn'
  | 'fade'
  | 'slide'
  | 'zoom-dissolve'
  | 'wipe-ink'
  | 'book-swap';

export type FontChoice = 'noto-nastaliq' | 'gulzar' | 'amiri' | 'playfair';

export type IllustrationPreset =
  | 'digestive'
  | 'herbal'
  | 'heart'
  | 'wisdom'
  | 'none'
  | 'custom';

export type VoiceOption = 'Charon' | 'Kore' | 'Puck' | 'Fenrir' | 'Zephyr';

export type TtsProvider = 'free-unlimited' | 'gemini-ai';

export type FreeVoiceTone = 'natural' | 'deep-narrator' | 'calm-slow';

export type VoiceGenderMode = 'both' | 'male' | 'female';

export type PageVoiceGender = 'auto' | 'male' | 'female';

export interface QuotePage {
  id: string;
  headline: string;
  body: string;
  voiceoverScript: string;
  illustration: IllustrationPreset;
  scenePrompt?: string;
  customImageUrl?: string;
  accentColor: string;
  duration: number;
  durationMode?: 'auto' | 'manual';
  syncVoiceWithText?: boolean;
  voiceGender?: PageVoiceGender;
  audioBase64?: string;
  audioDuration?: number;
}

export interface StudioProject {
  title: string;
  format: VideoFormat;
  theme: BookTheme;
  transition: TransitionStyle;
  fontFamily: FontChoice;
  ttsProvider?: TtsProvider;
  freeVoiceTone?: FreeVoiceTone;
  ttsLanguage?: string;
  voiceGender?: VoiceGenderMode;
  voiceName: VoiceOption;
  voiceStyle: string;
  channelWatermark: string;
  showProgressBar: boolean;
  showDisclaimer?: boolean;
  showPageSounds?: boolean;
  disclaimerText?: string;
  videoDurationMode?: 'auto' | 'manual';
  targetVideoDuration?: number;
  aiTopic?: string;
  aiLanguage?: string;
  aiTone?: string;
  pages: QuotePage[];
}

export interface PageTiming {
  page: QuotePage;
  index: number;
  startTime: number;
  duration: number;
  endTime: number;
}

export interface UsedContentEntry {
  id: string;
  title: string;
  createdAt: string;
  items: Array<{
    headline: string;
    body: string;
  }>;
}
