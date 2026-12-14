import React, { useEffect, useRef, useState } from 'react';
import { History, ChevronDown, ChevronUp } from 'lucide-react';
import type { RoundHistoryEntry } from '../types/game';

interface MultiplierHistoryBarProps {
  history: RoundHistoryEntry[];
}

export function getMultiplierBadgeClasses(mult: number): string {
  if (mult >= 10) {
    return 'bg-gradient-to-b from-amber-500/45 via-amber-900/80 to-slate-950/95 text-amber-100 border-amber-300/85 shadow-[inset_0_1px_0_rgba(253,230,138,0.5),0_0_12px_rgba(245,158,11,0.4)]';
  }
  if (mult >= 2) {
    return 'bg-gradient-to-b from-fuchsia-600/40 via-purple-950/85 to-slate-950/95 text-fuchsia-100 border-fuchsia-400/70 shadow-[inset_0_1px_0_rgba(240,171,252,0.35),0_0_10px_rgba(217,70,239,0.3)]';
  }
  return 'bg-gradient-to-b from-sky-700/45 via-sky-950/85 to-slate-950/95 text-cyan-100 border-cyan-400/55 shadow-[inset_0_1px_0_rgba(125,211,252,0.3),0_0_8px_rgba(14,165,233,0.22)]';
}

export const MultiplierHistoryBar: React.FC<MultiplierHistoryBarProps> = ({
  history,
}) => {
  const [expanded, setExpanded] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!expanded) return;
    const onOutside = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setExpanded(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [expanded]);

  const compactItems = history.slice(0, 5);

  return (
    <div
      ref={containerRef}
      className="pointer-events-auto relative inline-flex max-w-full flex-col items-start lg:items-end"
    >
      {/* Compact Collapsed HUD Pill (shows latest few rounds + Expand toggle) */}
      <div className="max-w-full drop-shadow-[0_6px_16px_rgba(2,6,23,0.82)]">
        <div className="hud-chamfer-sm bg-gradient-to-r from-sky-400/65 via-slate-400/40 to-sky-400/65 p-[1px]">
          <div className="hud-chamfer-sm hud-core-dark flex items-center gap-1.5 px-2.5 py-1 backdrop-blur-md sm:gap-2 sm:px-3 sm:py-1.5">
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="flex h-5 w-5 items-center justify-center rounded-full border border-cyan-400/45 bg-cyan-500/15 shadow-[0_0_10px_rgba(34,211,238,0.3)]">
                <History className="h-3 w-3 text-cyan-300" />
              </span>
              <span className="hidden text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-200 sm:inline">
                History
              </span>
            </div>

            <div className="no-scrollbar flex items-center gap-1 overflow-x-auto sm:gap-1.5">
              {compactItems.map((entry, idx) => (
                <span
                  key={entry.roundId}
                  className={`font-mono-num shrink-0 rounded-full border px-2 py-[2px] text-[10px] font-extrabold tracking-tight sm:px-2.5 sm:py-[3px] sm:text-[11px] ${
                    idx >= 3 ? 'hidden sm:inline-flex' : ''
                  } ${idx === 0 ? 'ring-1 ring-white/35' : ''} ${getMultiplierBadgeClasses(
                    entry.crashPoint
                  )}`}
                >
                  {entry.crashPoint.toFixed(2)}x
                </span>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              title={expanded ? 'Collapse history' : 'Expand full round history'}
              className={`hud-chamfer-sm flex shrink-0 cursor-pointer items-center gap-1 border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider transition ${
                expanded
                  ? 'border-sky-300/70 bg-gradient-to-b from-sky-500 to-blue-700 text-white shadow-[0_0_10px_rgba(56,189,248,0.5)]'
                  : 'border-sky-400/40 bg-slate-900/75 text-cyan-200 hover:border-sky-300/70 hover:text-white'
              }`}
            >
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Expanded Full Round History Dropdown */}
      {expanded && (
        <div className="mt-1.5 w-[min(92vw,440px)] drop-shadow-[0_14px_28px_rgba(2,6,23,0.92)]">
          <div className="hud-chamfer-sm bg-gradient-to-r from-sky-400/65 via-slate-400/40 to-sky-400/65 p-[1px]">
            <div className="hud-chamfer-sm hud-core-dark p-3 backdrop-blur-xl">
              <div className="mb-2 flex items-center justify-between border-b border-sky-400/20 pb-1.5">
                <div className="flex items-center gap-1.5">
                  <History className="h-3.5 w-3.5 text-sky-400" />
                  <span className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-100">
                    Round History ({history.length})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-300 transition hover:bg-sky-500/20 hover:text-white"
                >
                  Close
                </button>
              </div>

              <div className="no-scrollbar grid max-h-[210px] grid-cols-4 gap-1.5 overflow-y-auto sm:grid-cols-6">
                {history.map((entry, idx) => (
                  <span
                    key={entry.roundId}
                    className={`font-mono-num flex items-center justify-center rounded-full border px-2 py-1 text-[11px] font-extrabold ${
                      idx === 0 ? 'ring-1 ring-white/40' : ''
                    } ${getMultiplierBadgeClasses(entry.crashPoint)}`}
                  >
                    {entry.crashPoint.toFixed(2)}x
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
