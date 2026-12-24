export type SmartTtsLang =
  | 'ur'
  | 'ur-ar'
  | 'ar'
  | 'hi'
  | 'hinglish'
  | 'ur-latn'
  | 'en'
  | 'bn'
  | 'tr'
  | 'es'
  | 'fr';

export interface SpeechSegment {
  lang: 'ur' | 'ar' | 'hi' | 'en';
  text: string;
}

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const DEVANAGARI_RE = /[\u0900-\u097F]/;
const BENGALI_RE = /[\u0980-\u09FF]/;
const URDU_UNIQUE_LETTERS_RE = /[ٹڈڑںےھپچژگۂۓ]/;
const ARABIC_DIACRITICS_RE = /[\u064B-\u0652\u0670]/g;
const ARABIC_SPECIFIC_RE = /[\u0629\u0623\u0625\u0649\u0624\u0626\uFDFA-\uFDFD\u0610-\u0613]/;

const URDU_STOPWORDS = new Set([
  'اور', 'ہے', 'ہیں', 'میں', 'کا', 'کی', 'کے', 'کو', 'سے', 'نہیں', 'پر', 'یہ',
  'وہ', 'تھا', 'تھی', 'تھے', 'لیے', 'لئے', 'کر', 'کرتا', 'کرتی', 'کرتے', 'کرنا',
  'ہوتا', 'ہوتی', 'ہوتے', 'ہونا', 'ہوگا', 'ہوگی', 'ہوں', 'گیا', 'گئی', 'گئے',
  'بھی', 'تو', 'ہی', 'اب', 'جب', 'تب', 'سب', 'کچھ', 'کوئی', 'ہر', 'اپنا', 'اپنی',
  'اپنے', 'ہم', 'تم', 'آپ', 'بہت', 'زیادہ', 'کم', 'اچھا', 'اچھی', 'برا', 'صبر',
  'شکر', 'دل', 'زندگی', 'وقت', 'بات', 'لوگ', 'انسان', 'خوشی', 'غم', 'صحت', 'فائدہ',
  'صبح', 'رات', 'پانی', 'کھانا', 'ایک', 'دو', 'کیونکہ', 'لیکن', 'مگر', 'پھر',
  'ضرور', 'بالکل', 'ہمارا', 'ہماری', 'ہمارے', 'ان', 'اس', 'اسے', 'انہیں',
]);

const ARABIC_STOPWORDS = new Set([
  'في', 'من', 'إلى', 'الى', 'على', 'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي',
  'الذين', 'إن', 'أن', 'عن', 'مع', 'كان', 'كانت', 'ليس', 'قال', 'قالوا', 'الله',
  'اللهم', 'ربنا', 'رسول', 'صلى', 'عليه', 'وسلم', 'رضي', 'عنه', 'عنها', 'عنهم',
  'سبحان', 'الحمد', 'لله', 'بسم', 'الرحمن', 'الرحيم', 'شاء', 'أستغفر', 'السلام',
  'عليكم', 'ورحمة', 'وبركاته', 'إنا', 'وإنا', 'إليه', 'راجعون', 'جزاك', 'أعوذ',
  'بالله', 'الشيطان', 'الرجيم', 'تبارك', 'وتعالى', 'جل', 'جلاله', 'عز', 'وجل',
  'لا', 'إله', 'إلا', 'محمد', 'أكبر', 'ولقد', 'وإن', 'فإن', 'ثم', 'بين',
]);

const ROMAN_URDU_MARKERS = new Set([
  'hai', 'hain', 'nahi', 'nahin', 'nhi', 'nai', 'aur', 'bhi', 'mein', 'mai',
  'kya', 'kyun', 'kyu', 'kaise', 'kahan', 'kaun', 'kitna', 'kitni', 'kitne',
  'aap', 'hum', 'tum', 'yeh', 'woh', 'apna', 'apni', 'apne', 'hamara', 'hamari',
  'hamare', 'uska', 'uski', 'uske', 'unka', 'unki', 'unke', 'iska', 'iski', 'iske',
  'mera', 'meri', 'mere', 'tera', 'teri', 'tere', 'hota', 'hoti', 'hote', 'hona',
  'hoga', 'hogi', 'honge', 'karo', 'karen', 'karke', 'karta', 'karti', 'karte',
  'krna', 'krty', 'karni', 'rha', 'rhi', 'rhe', 'rahe', 'rahega', 'rahegi',
  'sakta', 'sakti', 'sakte', 'chahiye', 'chahte', 'wala', 'wali', 'wale',
  'lekin', 'magar', 'phir', 'abhi', 'jab', 'tab', 'tak', 'bahut', 'bohat',
  'zyada', 'kam', 'acha', 'accha', 'achha', 'bura', 'sahi', 'sai', 'galat',
  'zaroor', 'zaroori', 'bilkul', 'hamesha', 'kabhi', 'kuch', 'koi', 'sab', 'har',
  'ek', 'aik', 'baat', 'baatein', 'kaam', 'log', 'insaan', 'zindagi', 'waqt',
  'dil', 'khushi', 'gham', 'sabr', 'shukr', 'dua', 'namaz', 'quran', 'hadees',
  'hadith', 'allah', 'rasool', 'nabi', 'inshallah', 'mashallah', 'subhanallah',
  'alhamdulillah', 'assalam', 'alaikum', 'salam', 'barkat', 'rizq', 'nemat',
  'rehm', 'deen', 'duniya', 'akhirat', 'aqwal', 'hikmat', 'nuskha', 'ilaj',
  'sehat', 'fayda', 'fayde', 'subah', 'raat', 'khana', 'paani', 'pani', 'dost',
  'yaar', 'bhai', 'dosto', 'pehle', 'baad', 'saath', 'sath', 'paas', 'andar',
  'bahar', 'upar', 'neeche', 'samajh', 'sunheri', 'sikho', 'banao', 'rakhna',
  'milega', 'milegi', 'milta', 'milti', 'yaad', 'dimag', 'pyar', 'mohabbat',
  'gussa', 'mehnat', 'kamyabi', 'tawakkal', 'tawakkul', 'batao', 'bataye',
  'zaroorat', 'mushkil', 'asan', 'aasan', 'sukoon', 'cheez', 'waise', 'jaise',
  'jaisa', 'jaisi', 'kitab', 'safha', 'lafz', 'alfaz', 'zuban', 'zaban',
]);

const HINDI_ROMAN_LEAN_MARKERS = new Set([
  'dhyan', 'shanti', 'dhairya', 'jivan', 'jeevan', 'swasthya', 'kripya',
  'namaste', 'namaskar', 'dhanyawad', 'dhanyabad', 'vishwas', 'sapna',
  'bhagwan', 'ishwar', 'shubh', 'samay', 'prem', 'safalta', 'gyan', 'vichar',
  'shakti', 'kshamta', 'anubhav', 'samasya', 'upay', 'lakshya', 'koshish',
  'bharat', 'mitra', 'sathiya', 'suprabhat', 'surya', 'sharir', 'mann',
]);

const URDU_ROMAN_LEAN_MARKERS = new Set([
  'sabr', 'shukr', 'allah', 'inshallah', 'mashallah', 'subhanallah',
  'alhamdulillah', 'assalam', 'alaikum', 'dua', 'namaz', 'quran', 'hadees',
  'rasool', 'nabi', 'barkat', 'rizq', 'nemat', 'rehm', 'deen', 'duniya',
  'akhirat', 'aqwal', 'hikmat', 'nuskha', 'ilaj', 'zindagi', 'waqt', 'bohat',
  'aik', 'zyada', 'mehnat', 'kamyabi', 'tawakkal', 'tawakkul', 'alfaz',
  'sukoon', 'mohabbat', 'insaan', 'sunheri', 'baatein', 'sehat', 'fayda',
  'fayde', 'janab', 'shukriya', 'meherbani', 'khuda', 'hazrat', 'sahib',
]);

function countLatinMarkers(text: string): {
  totalWords: number;
  southAsianHits: number;
  urduLean: number;
  hindiLean: number;
} {
  const words = text
    .toLowerCase()
    .replace(/[^a-z'\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  let southAsianHits = 0;
  let urduLean = 0;
  let hindiLean = 0;
  for (const w of words) {
    if (ROMAN_URDU_MARKERS.has(w) || HINDI_ROMAN_LEAN_MARKERS.has(w)) {
      southAsianHits++;
    }
    if (URDU_ROMAN_LEAN_MARKERS.has(w)) urduLean++;
    if (HINDI_ROMAN_LEAN_MARKERS.has(w)) hindiLean++;
  }
  return { totalWords: words.length, southAsianHits, urduLean, hindiLean };
}

function stripDiacritics(str: string): string {
  return str.replace(ARABIC_DIACRITICS_RE, '');
}

function stripUrduTanweenAdverbs(str: string): string {
  // In Urdu, words ending in اً (e.g. فوراً, تقریباً, یقیناً, مثلاً, عموماً, خصوصاً) and تعالیٰ are everyday Urdu words.
  return str
    .replace(/[\u0600-\u06FF\u0750-\u077F]+\u0627\u064B/g, '')
    .replace(/[\u0600-\u06FF\u0750-\u077F]+\u064B\u0627/g, '')
    .replace(/تعالیٰ|تعالٰی/g, '');
}

function countScriptWords(text: string): {
  urduScore: number;
  arabicScore: number;
  diacriticCount: number;
  hasUrduUnique: boolean;
  hasArabicSpecific: boolean;
} {
  const withoutUrduTanween = stripUrduTanweenAdverbs(text);
  const diacriticCount = (withoutUrduTanween.match(ARABIC_DIACRITICS_RE) ?? []).length;
  const hasUrduUnique = URDU_UNIQUE_LETTERS_RE.test(text);
  const hasArabicSpecific = ARABIC_SPECIFIC_RE.test(withoutUrduTanween);
  const tokens = stripDiacritics(text)
    .replace(/[^\u0600-\u06FF\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let urduScore = 0;
  let arabicScore = 0;
  for (const tok of tokens) {
    const normUrdu = tok.replace(/ي/g, 'ی').replace(/ك/g, 'ک');
    const normAr = tok.replace(/ی/g, 'ي').replace(/ک/g, 'ك');
    if (URDU_STOPWORDS.has(normUrdu)) urduScore++;
    if (ARABIC_STOPWORDS.has(normAr)) arabicScore++;
  }
  return { urduScore, arabicScore, diacriticCount, hasUrduUnique, hasArabicSpecific };
}

export function detectSmartTtsLang(
  text: string,
  requestedLang?: string
): SmartTtsLang {
  const req = (requestedLang || 'auto').toLowerCase().trim();
  if (
    req === 'ur' ||
    req === 'ur-ar' ||
    req === 'ar' ||
    req === 'hi' ||
    req === 'hinglish' ||
    req === 'ur-latn' ||
    req === 'en' ||
    req === 'bn' ||
    req === 'tr' ||
    req === 'es' ||
    req === 'fr'
  ) {
    // Even if user picked Urdu explicitly, upgrade automatically to mixed Urdu+Arabic if classical Arabic phrases/harakaat are present
    if (req === 'ur' && hasEmbeddedArabicPhrase(text)) {
      return 'ur-ar';
    }
    return req;
  }

  if (DEVANAGARI_RE.test(text)) return 'hi';
  if (BENGALI_RE.test(text)) return 'bn';

  if (ARABIC_SCRIPT_RE.test(text)) {
    const stats = countScriptWords(text);
    const embeddedArabic = hasEmbeddedArabicPhrase(text);

    // Mixed Urdu + Arabic (Urdu script + classical Arabic verse/dua/honorific)
    if (
      (stats.hasUrduUnique || stats.urduScore >= 1) &&
      (embeddedArabic || stats.arabicScore >= 2 || stats.diacriticCount >= 3)
    ) {
      return 'ur-ar';
    }

    // Pure Arabic
    if (
      !stats.hasUrduUnique &&
      stats.urduScore === 0 &&
      (stats.arabicScore >= 1 || stats.hasArabicSpecific || stats.diacriticCount >= 2)
    ) {
      return 'ar';
    }

    return 'ur';
  }

  // Latin script: check Roman Urdu vs Hinglish vs English
  const latin = countLatinMarkers(text);
  const ratio = latin.totalWords > 0 ? latin.southAsianHits / latin.totalWords : 0;
  if (latin.southAsianHits >= 2 || (latin.southAsianHits >= 1 && ratio >= 0.25)) {
    if (latin.hindiLean > latin.urduLean) {
      return 'hinglish';
    }
    return 'ur-latn';
  }

  return 'en';
}

const KNOWN_ARABIC_PHRASE_PATTERNS: RegExp[] = [
  /ب[\u064B-\u0652]*س[\u064B-\u0652]*م[\u064B-\u0652]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*[هہ][\u064B-\u0652]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*ر[\u064B-\u0652]*ح[\u064B-\u0652]*م[\u064B-\u0652\u0670]*ن[\u064B-\u0652]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*ر[\u064B-\u0652]*ح[\u064B-\u0652]*[يی][\u064B-\u0652]*م[\u064B-\u0652]*/g,
  /ص[\u064B-\u0652]*ل[\u064B-\u0652]*[ىی][\u064B-\u0652\u0670]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*[هہ][\u064B-\u0652]*\s+ع[\u064B-\u0652]*ل[\u064B-\u0652]*[يی][\u064B-\u0652]*[هہ][\u064B-\u0652]*(?:\s+و[\u064B-\u0652]*آ[\u064B-\u0652]*ل[\u064B-\u0652]*[هہ][\u064B-\u0652]*)?\s+و[\u064B-\u0652]*س[\u064B-\u0652]*ل[\u064B-\u0652]*م[\u064B-\u0652]*/g,
  /ر[\u064B-\u0652]*ض[\u064B-\u0652]*[يی][\u064B-\u0652]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*[هہ][\u064B-\u0652]*\s+ع[\u064B-\u0652]*ن[\u064B-\u0652]*[هہ](?:ا|م|ما)?[\u064B-\u0652]*/g,
  /ر[\u064B-\u0652]*ح[\u064B-\u0652]*م[\u064B-\u0652]*[ةۃهہ][\u064B-\u0652]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*[هہ][\u064B-\u0652]*\s+ع[\u064B-\u0652]*ل[\u064B-\u0652]*[يی][\u064B-\u0652]*[هہ][\u064B-\u0652]*/g,
  /ع[\u064B-\u0652]*ل[\u064B-\u0652]*[يی][\u064B-\u0652]*[هہ][\u064B-\u0652]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*س[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*ا[\u064B-\u0652]*م[\u064B-\u0652]*/g,
  /ج[\u064B-\u0652]*ل[\u064B-\u0652]*\s+ج[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*ا[\u064B-\u0652]*ل[\u064B-\u0652]*[هہ][\u064B-\u0652]*/g,
  /إ[\u064B-\u0652]*ن[\u064B-\u0652]*ا\s+ل[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*[هہ][\u064B-\u0652]*\s+و[\u064B-\u0652]*إ[\u064B-\u0652]*ن[\u064B-\u0652]*ا\s+إ[\u064B-\u0652]*ل[\u064B-\u0652]*[يی][\u064B-\u0652]*[هہ][\u064B-\u0652]*\s+ر[\u064B-\u0652]*ا[\u064B-\u0652]*ج[\u064B-\u0652]*ع[\u064B-\u0652]*و[\u064B-\u0652]*ن/g,
  /س[\u064B-\u0652]*ب[\u064B-\u0652]*ح[\u064B-\u0652]*ا[\u064B-\u0652]*ن[\u064B-\u0652]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*[هہ][\u064B-\u0652]*/g,
  /ا[\u064B-\u0652]*ل[\u064B-\u0652]*ح[\u064B-\u0652]*م[\u064B-\u0652]*د[\u064B-\u0652]*\s+ل[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*[هہ][\u064B-\u0652]*/g,
  /[إا][\u064B-\u0652]*ن[\u064B-\u0652]*\s+ش[\u064B-\u0652]*ا[\u064B-\u0652]*ء[\u064B-\u0652]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*[هہ][\u064B-\u0652]*/g,
  /م[\u064B-\u0652]*ا[\u064B-\u0652]*\s+ش[\u064B-\u0652]*ا[\u064B-\u0652]*ء[\u064B-\u0652]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*[هہ][\u064B-\u0652]*/g,
  /[أا][\u064B-\u0652]*س[\u064B-\u0652]*ت[\u064B-\u0652]*غ[\u064B-\u0652]*ف[\u064B-\u0652]*ر[\u064B-\u0652]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*[هہ][\u064B-\u0652]*/g,
  /ب[\u064B-\u0652]*س[\u064B-\u0652]*م[\u064B-\u0652]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*[هہ][\u064B-\u0652]*/g,
  /ج[\u064B-\u0652]*ز[\u064B-\u0652]*ا[\u064B-\u0652]*[كک][\u064B-\u0652]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*[هہ][\u064B-\u0652]*/g,
  /ا[\u064B-\u0652]*ل[\u064B-\u0652]*س[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*ا[\u064B-\u0652]*م[\u064B-\u0652]*\s+ع[\u064B-\u0652]*ل[\u064B-\u0652]*[يی][\u064B-\u0652]*[كک][\u064B-\u0652]*م[\u064B-\u0652]*/g,
  /و[\u064B-\u0652]*ع[\u064B-\u0652]*ل[\u064B-\u0652]*[يی][\u064B-\u0652]*[كک][\u064B-\u0652]*م[\u064B-\u0652]*\s+ا[\u064B-\u0652]*ل[\u064B-\u0652]*س[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*ا[\u064B-\u0652]*م[\u064B-\u0652]*/g,
  /[أا][\u064B-\u0652]*ع[\u064B-\u0652]*و[\u064B-\u0652]*ذ[\u064B-\u0652]*\s+ب[\u064B-\u0652]*ا[\u064B-\u0652]*ل[\u064B-\u0652]*ل[\u064B-\u0652\u0670]*[هہ][\u064B-\u0652]*/g,
];

function hasEmbeddedArabicPhrase(text: string): boolean {
  if (/[\uFDFA-\uFDFD\u0610-\u0613]/.test(text)) return true;
  if (/(?:\(\s*(?:R\.?A\.?|A\.?S\.?|R\.?H\.?|PBUH|SAW|S\.A\.W\.?|رض|رح)\s*\))/i.test(text)) {
    return true;
  }
  const cleaned = stripUrduTanweenAdverbs(text);
  const diacritics = (cleaned.match(ARABIC_DIACRITICS_RE) ?? []).length;
  if (diacritics >= 2) return true;
  return KNOWN_ARABIC_PHRASE_PATTERNS.some((re) => {
    re.lastIndex = 0;
    return re.test(text);
  });
}

export function normalizeIslamicAndScriptText(
  text: string,
  lang: SmartTtsLang
): string {
  const isLatinMode =
    lang === 'en' || lang === 'ur-latn' || lang === 'hinglish' || lang === 'tr' || lang === 'es' || lang === 'fr';

  let out = text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u200B\u200D\uFEFF\u0640]/g, '')
    .replace(/\u200C/g, ' ') // ZWNJ -> space so compound Urdu words aren't fused wrongly
    .replace(/&/g, isLatinMode ? ' and ' : ' اور ')
    .replace(/[<>]/g, ' ');

  if (isLatinMode) {
    out = out
      .replace(/\uFDFD/g, ' Bismillahir Rahmanir Rahim ')
      .replace(/\uFDFA|\u0610/g, ' Sallallahu Alaihi Wasallam ')
      .replace(/\uFDFB/g, ' Jalla Jalaluhu ')
      .replace(/\uFDF2/g, ' Allah ')
      .replace(/\u0613/g, ' Radi Allahu Anhu ')
      .replace(/\u0611/g, ' Alaihis Salam ')
      .replace(/\u0612/g, ' Rahmatullahi Alaih ')
      .replace(/\(\s*PBUH\s*\)|\bPBUH\b/gi, ' Sallallahu Alaihi Wasallam ')
      .replace(/\(\s*S\.?A\.?W\.?\s*\)/gi, ' Sallallahu Alaihi Wasallam ')
      .replace(/\(\s*R\.?A\.?\s*\)/gi, ' Radi Allahu Anhu ')
      .replace(/\(\s*A\.?S\.?\s*\)/gi, ' Alaihis Salam ')
      .replace(/\(\s*R\.?H\.?\s*\)/gi, ' Rahmatullahi Alaih ');
  } else {
    // Expand Islamic honorific Unicode ligatures & abbreviations into full vocalized Arabic phrases
    out = out
      .replace(/\uFDFD/g, ' بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيمِ ')
      .replace(/\uFDFA|\u0610/g, ' صَلَّى اللّٰهُ عَلَيْهِ وَآلِهِ وَسَلَّمَ ')
      .replace(/\uFDFB/g, ' جَلَّ جَلَالُهُ ')
      .replace(/\uFDF2/g, ' اللّٰه ')
      .replace(/\u0613/g, ' رَضِيَ اللّٰهُ عَنْهُ ')
      .replace(/\u0611/g, ' عَلَيْهِ السَّلَامُ ')
      .replace(/\u0612/g, ' رَحْمَةُ اللّٰهِ عَلَيْهِ ')
      .replace(/\(\s*R\.?A\.?\s*\)|\(\s*رض\s*\)/gi, ' رَضِيَ اللّٰهُ عَنْهُ ')
      .replace(/\(\s*A\.?S\.?\s*\)|\(\s*ع\s*\)/gi, ' عَلَيْهِ السَّلَامُ ')
      .replace(/\(\s*R\.?H\.?\s*\)|\(\s*رح\s*\)/gi, ' رَحْمَةُ اللّٰهِ عَلَيْهِ ')
      .replace(/\(\s*(?:PBUH|S\.?A\.?W\.?|ص)\s*\)/gi, ' صَلَّى اللّٰهُ عَلَيْهِ وَآلِهِ وَسَلَّمَ ')
      // Fix common fused Urdu/Islamic words so TTS never garbles them
      .replace(/ماشاء\s*اللہ/g, ' مَا شَاءَ اللّٰهُ ')
      .replace(/انشاء\s*اللہ/g, ' إِنْ شَاءَ اللّٰهُ ')
      .replace(/سبحان\s*اللہ/g, ' سُبْحَانَ اللّٰهِ ')
      .replace(/الحمد\s*للہ/g, ' اَلْحَمْدُ لِلّٰهِ ')
      .replace(/استغفر\s*اللہ/g, ' أَسْتَغْفِرُ اللّٰهَ ')
      .replace(/جزاک\s*اللہ/g, ' جَزَاكَ اللّٰهُ ')
      .replace(/اعوذ\s*باللہ/g, ' أَعُوذُ بِاللّٰهِ ')
      .replace(/بسم\s*اللہ/g, ' بِسْمِ اللّٰهِ ')
      .replace(/انا\s*للہ\s*وانا\s*الیہ\s*راجعون/g, ' إِنَّا لِلّٰهِ وَإِنَّا إِلَيْهِ رَاجِعُونَ ')
      .replace(/عزوجل/g, ' عَزَّ وَجَلَّ ');

    if (lang === 'ur' || lang === 'ur-ar') {
      // Clarify common Urdu words that TTS misreads when written with archaic ۃ/ٰ
      out = out
        .replace(/صلوٰۃ/g, 'صلات')
        .replace(/زکوٰۃ/g, 'زکات')
        .replace(/رحمۃ\s+اللہ/g, 'رَحْمَةُ اللّٰهِ')
        .replace(/تبارک\s*و\s*تعالیٰ/g, 'تبارک و تعالیٰ');
    }
  }

  return out
    .replace(/([۔।॥.!?؟])\s*/g, '$1  ')
    .replace(/([،,;:])\s*/g, '$1 ')
    .replace(/\s{3,}/g, '  ')
    .trim();
}

function toArabicOrthography(text: string): string {
  return text.replace(/ی/g, 'ي').replace(/ک/g, 'ك').replace(/ہ/g, 'ه').replace(/ۃ/g, 'ة');
}

function toUrduOrthography(text: string): string {
  return text.replace(/ي/g, 'ی').replace(/ك/g, 'ک');
}

function isArabicToken(token: string): boolean {
  const clean = token.trim();
  if (!clean) return false;
  if (URDU_UNIQUE_LETTERS_RE.test(clean)) return false;
  // Urdu tanween adverbs (فوراً، تقریباً، مثلاً، یقیناً، عموماً، خصوصاً، لہٰذا) belong to Urdu
  if (/(?:\u0627\u064B|\u064B\u0627)$/.test(clean) || /^تعال[یٰ]+$/.test(clean) || clean === 'لہٰذا') {
    return false;
  }
  const diacritics = (clean.match(ARABIC_DIACRITICS_RE) ?? []).length;
  if (diacritics >= 1) return true;
  if (ARABIC_SPECIFIC_RE.test(clean)) return true;
  const bare = stripDiacritics(clean).replace(/[^\u0600-\u06FF]/g, '');
  if (!bare) return false;
  const arForm = bare.replace(/ی/g, 'ي').replace(/ک/g, 'ك');
  const urForm = bare.replace(/ي/g, 'ی').replace(/ك/g, 'ک');
  if (URDU_STOPWORDS.has(urForm) && !ARABIC_STOPWORDS.has(arForm)) return false;
  return ARABIC_STOPWORDS.has(arForm);
}

/**
 * Splits mixed Urdu + Arabic text into ordered segments so Arabic verses/duas/honorifics
 * can be spoken with a genuine Arabic Neural voice and surrounding Urdu with an Urdu Neural voice.
 */
export function splitUrduArabicSegments(text: string): SpeechSegment[] {
  const normalized = normalizeIslamicAndScriptText(text, 'ur-ar');
  const tokens = normalized.split(/(\s+)/);

  const rawSegments: SpeechSegment[] = [];
  let currentLang: 'ur' | 'ar' | null = null;
  let currentBuf = '';

  const flush = () => {
    const trimmed = currentBuf.trim();
    if (trimmed && currentLang) {
      rawSegments.push({
        lang: currentLang,
        text:
          currentLang === 'ar'
            ? toArabicOrthography(trimmed)
            : toUrduOrthography(trimmed),
      });
    }
    currentBuf = '';
  };

  // Track Arabic run length so single isolated loanwords like "اللہ" in an Urdu sentence
  // stay smooth inside Urdu, while >= 2-word Arabic phrases/verses switch to Arabic voice!
  const classified = tokens.map((tok) => {
    if (/^\s+$/.test(tok)) return { tok, type: 'ws' as const };
    if (/^[۔،,.;:!?؟"'()«»\-—–]+$/.test(tok)) return { tok, type: 'punct' as const };
    if (isArabicToken(tok)) return { tok, type: 'ar' as const };
    return { tok, type: 'ur' as const };
  });

  // Compute word-only run lengths for Arabic
  const wordIndices = classified
    .map((c, idx) => (c.type === 'ar' || c.type === 'ur' ? idx : -1))
    .filter((idx) => idx >= 0);

  const promoteArabicWordIdx = new Set<number>();
  let runStart = 0;
  while (runStart < wordIndices.length) {
    if (classified[wordIndices[runStart]].type !== 'ar') {
      runStart++;
      continue;
    }
    let runEnd = runStart;
    while (
      runEnd < wordIndices.length &&
      classified[wordIndices[runEnd]].type === 'ar'
    ) {
      runEnd++;
    }
    const runLen = runEnd - runStart;
    const runText = wordIndices
      .slice(runStart, runEnd)
      .map((i) => classified[i].tok)
      .join(' ');
    const hasHarakaat = (runText.match(ARABIC_DIACRITICS_RE) ?? []).length >= 2;
    if (runLen >= 2 || hasHarakaat) {
      for (let k = runStart; k < runEnd; k++) {
        promoteArabicWordIdx.add(wordIndices[k]);
      }
    }
    runStart = runEnd;
  }

  for (let i = 0; i < classified.length; i++) {
    const item = classified[i];
    if (item.type === 'ws' || item.type === 'punct') {
      currentBuf += item.tok;
      continue;
    }
    const targetLang: 'ur' | 'ar' = promoteArabicWordIdx.has(i) ? 'ar' : 'ur';
    if (currentLang === null) {
      currentLang = targetLang;
    } else if (currentLang !== targetLang) {
      flush();
      currentLang = targetLang;
    }
    currentBuf += item.tok;
  }
  flush();

  return rawSegments.length > 0
    ? rawSegments
    : [{ lang: 'ur', text: toUrduOrthography(normalized) }];
}

export function getGeminiTtsVoiceConfig(lang: SmartTtsLang): {
  bcp47: string;
  pronunciationStyle: string;
} {
  switch (lang) {
    case 'ur-ar':
      return {
        bcp47: 'ur-PK',
        pronunciationStyle:
          'Speak Urdu words with authentic, crisp Pakistani Urdu pronunciation. Whenever an Arabic phrase, dua, honorific, or verse appears, switch seamlessly to accurate classical Arabic pronunciation with clear harakaat and proper makharij.',
      };
    case 'ur':
      return {
        bcp47: 'ur-PK',
        pronunciationStyle:
          'Speak with authentic, crystal-clear native Pakistani Urdu diction, accurate vowelization of Persian and Arabic loanwords, and gentle natural pauses at punctuation.',
      };
    case 'ar':
      return {
        bcp47: 'ar-SA',
        pronunciationStyle:
          'Speak in eloquent, crystal-clear Modern Standard/Classical Arabic with accurate makharij, proper harakaat/tashkeel, and respectful measured pacing.',
      };
    case 'hi':
      return {
        bcp47: 'hi-IN',
        pronunciationStyle:
          'Speak in natural, clear native Hindi with crisp Devanagari pronunciation, accurate conjunct consonants, and smooth pacing.',
      };
    case 'hinglish':
      return {
        bcp47: 'hi-IN',
        pronunciationStyle:
          'This text is Hinglish (Hindi/Urdu written in Roman letters mixed with English). Pronounce every Hindi/Urdu word with natural native South Asian pronunciation (never English phonetics) and pronounce genuine English words accurately.',
      };
    case 'ur-latn':
      return {
        bcp47: 'ur-PK',
        pronunciationStyle:
          'This text is Roman Urdu (Urdu written in English letters, possibly with Islamic/Arabic phrases). Pronounce every Urdu word with authentic native Pakistani Urdu pronunciation (never American English phonetics) and Arabic phrases with clear classical Arabic diction.',
      };
    case 'bn':
      return {
        bcp47: 'bn-IN',
        pronunciationStyle: 'Speak in clear, natural native Bengali.',
      };
    case 'tr':
      return {
        bcp47: 'tr-TR',
        pronunciationStyle: 'Speak in clear, natural native Turkish.',
      };
    case 'es':
      return {
        bcp47: 'es-ES',
        pronunciationStyle: 'Speak in clear, natural native Spanish.',
      };
    case 'fr':
      return {
        bcp47: 'fr-FR',
        pronunciationStyle: 'Speak in clear, natural native French.',
      };
    default:
      return {
        bcp47: 'en-US',
        pronunciationStyle: 'Speak clearly and warmly in natural English.',
      };
  }
}
