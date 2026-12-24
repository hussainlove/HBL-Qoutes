import { QuotePage, StudioProject, UsedContentEntry } from '../types/studio';

const HISTORY_STORAGE_KEY = 'kitab_reel_used_history_v1';

export function loadUsedHistory(): UsedContentEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveUsedHistory(entries: UsedContentEntry[]): void {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, 200)));
  } catch {
    // Ignore quota errors
  }
}

function signatureForPages(pages: QuotePage[]): string {
  return pages
    .map((p) => `${p.headline.trim()}::${p.body.trim()}`)
    .filter((s) => s !== '::')
    .join('|');
}

export function recordProjectInHistory(project: StudioProject): UsedContentEntry[] {
  const items = project.pages
    .map((p) => ({
      headline: p.headline.trim(),
      body: p.body.trim(),
    }))
    .filter((item) => item.headline || item.body);

  if (items.length === 0) return loadUsedHistory();

  const existing = loadUsedHistory();
  const sig = signatureForPages(project.pages);
  const alreadyExists = existing.some(
    (entry) =>
      entry.items.map((i) => `${i.headline}::${i.body}`).join('|') === sig
  );

  if (alreadyExists) return existing;

  const newEntry: UsedContentEntry = {
    id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: project.title || items[0].headline || 'Untitled Video',
    createdAt: new Date().toISOString(),
    items,
  };

  const updated = [newEntry, ...existing].slice(0, 200);
  saveUsedHistory(updated);
  return updated;
}

export function removeHistoryEntry(id: string): UsedContentEntry[] {
  const updated = loadUsedHistory().filter((e) => e.id !== id);
  saveUsedHistory(updated);
  return updated;
}

export function clearUsedHistory(): UsedContentEntry[] {
  saveUsedHistory([]);
  return [];
}

export function flattenExcludedContent(
  history: UsedContentEntry[],
  currentPages: QuotePage[] = []
): Array<{ headline: string; body: string }> {
  const seen = new Set<string>();
  const out: Array<{ headline: string; body: string }> = [];

  const pushUnique = (headline: string, body: string) => {
    const h = headline.trim();
    const b = body.trim();
    if (!h && !b) return;
    const key = `${h}::${b}`.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ headline: h, body: b });
  };

  for (const page of currentPages) {
    pushUnique(page.headline, page.body);
  }
  for (const entry of history) {
    for (const item of entry.items) {
      pushUnique(item.headline, item.body);
    }
  }

  return out.slice(0, 250);
}
