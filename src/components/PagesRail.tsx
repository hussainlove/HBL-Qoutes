import { ArrowDown, ArrowUp, Copy, Plus, Trash2, Volume2 } from 'lucide-react';
import { ILLUSTRATION_OPTIONS, resolvePageGender } from '../constants/assets';
import { QuotePage, VoiceGenderMode } from '../types/studio';
import { computeTimeline } from '../utils/canvasRenderer';

interface PagesRailProps {
  pages: QuotePage[];
  selectedId: string;
  projectVoiceGender?: VoiceGenderMode;
  videoDurationMode?: 'auto' | 'manual';
  targetVideoDuration?: number;
  showDisclaimer?: boolean;
  onSelect: (id: string) => void;
  onAddPage: () => void;
  onDuplicatePage: (id: string) => void;
  onDeletePage: (id: string) => void;
  onMovePage: (id: string, direction: 'up' | 'down') => void;
}

export function PagesRail({
  pages,
  selectedId,
  projectVoiceGender,
  videoDurationMode,
  targetVideoDuration,
  showDisclaimer = true,
  onSelect,
  onAddPage,
  onDuplicatePage,
  onDeletePage,
  onMovePage,
}: PagesRailProps) {
  const { timings } = computeTimeline(
    pages,
    videoDurationMode,
    targetVideoDuration,
    showDisclaimer !== false
  );

  return (
    <aside className="w-full lg:w-[276px] shrink-0 min-h-0 bg-[#13171F] border-b lg:border-b-0 lg:border-r border-[#232934] flex flex-col max-h-[320px] lg:max-h-none overflow-hidden">
      <div className="px-4 py-3 border-b border-[#232934] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-baseline gap-2">
          <h2 className="text-sm font-semibold text-slate-100">Book Pages</h2>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {pages.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onAddPage}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-100 bg-[#1E2430] hover:bg-[#2A3344] hover:border-[#475569] hover:-translate-y-[1px] border border-[#2F3747] rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Page
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1.5">
        {pages.map((page, idx) => {
          const isSelected = page.id === selectedId;
          const dur = timings[idx]?.duration ?? page.duration ?? 5;
          const genderLabel =
            resolvePageGender({ voiceGender: projectVoiceGender }, page, idx) ===
            'male'
              ? 'Male'
              : 'Female';
          const thumbUrl =
            page.illustration === 'custom'
              ? page.customImageUrl
              : ILLUSTRATION_OPTIONS.find((o) => o.id === page.illustration)?.imageUrl;

          return (
            <div
              key={page.id}
              onClick={() => onSelect(page.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(page.id);
                }
              }}
              className={`group rounded-lg p-2.5 border transition-all cursor-pointer ${
                isSelected
                  ? 'bg-[#1D232E] border-[#DC2626]/80 shadow-[0_0_12px_rgba(220,38,38,0.14)]'
                  : 'bg-[#161B24] border-[#232934] hover:bg-[#1B212D] hover:border-[#424E63] hover:-translate-y-[1px]'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <span className="text-xs font-mono tabular-nums text-slate-400 pt-0.5 shrink-0">
                  {String(idx + 1).padStart(2, '0')}
                </span>

                {thumbUrl ? (
                  <img
                    src={thumbUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-9 h-11 rounded object-cover bg-[#F3E8D2] shrink-0 border border-black/20"
                  />
                ) : (
                  <div className="w-9 h-11 rounded bg-[#212733] border border-[#2F3747] shrink-0 flex items-center justify-center text-[10px] text-slate-400">
                    Aa
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <p
                    dir="auto"
                    className="text-xs font-medium text-slate-100 truncate leading-relaxed"
                  >
                    {page.headline || page.body || 'Untitled page'}
                  </p>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
                    <span>{dur.toFixed(1)}s</span>
                    <span aria-hidden="true">·</span>
                    <span>{genderLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`inline-flex items-center gap-1 ${
                        page.audioBase64 ? 'text-emerald-400' : 'text-slate-500'
                      }`}
                    >
                      {page.audioBase64 && <Volume2 className="w-3 h-3" />}
                      {page.audioBase64 ? 'Voiced' : 'No voice'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-2 pt-2 border-t border-[#232934]/80 flex items-center justify-end gap-1 opacity-80 group-hover:opacity-100">
                <button
                  type="button"
                  title="Move up"
                  disabled={idx === 0}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMovePage(page.id, 'up');
                  }}
                  className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30 rounded hover:bg-[#262E3C] cursor-pointer disabled:cursor-not-allowed"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Move down"
                  disabled={idx === pages.length - 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMovePage(page.id, 'down');
                  }}
                  className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30 rounded hover:bg-[#262E3C] cursor-pointer disabled:cursor-not-allowed"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Duplicate page"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDuplicatePage(page.id);
                  }}
                  className="p-1 text-slate-400 hover:text-slate-100 rounded hover:bg-[#262E3C] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Delete page"
                  disabled={pages.length <= 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeletePage(page.id);
                  }}
                  className="p-1 text-slate-400 hover:text-red-400 disabled:opacity-30 rounded hover:bg-[#262E3C] cursor-pointer disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
