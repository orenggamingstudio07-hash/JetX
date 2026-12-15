import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { currencySymbol } from '../config';
import type { MyBetEntry, PlayerBet, TopWinEntry } from '../types/game';

interface LiveBetsFeedProps {
  activeBets: PlayerBet[];
  myBets: MyBetEntry[];
  topWins: TopWinEntry[];
  currentPlayerId: number | null;
  currency?: string;
}

export const LiveBetsFeed: React.FC<LiveBetsFeedProps> = ({
  activeBets,
  myBets,
  topWins,
  currentPlayerId,
  currency,
}) => {
  const [tab, setTab] = useState<'ALL' | 'MY' | 'TOP'>('ALL');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const sym = currencySymbol(currency);

  const handleCopy = (key: string, value: string) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1500);
  };

  const sortedActive = [...activeBets].sort((a, b) => {
    const aMe = currentPlayerId != null && a.playerId === currentPlayerId;
    const bMe = currentPlayerId != null && b.playerId === currentPlayerId;
    if (aMe && !bMe) return -1;
    if (bMe && !aMe) return 1;
    if (a.status === 'CASHED_OUT' && b.status !== 'CASHED_OUT') return -1;
    if (b.status === 'CASHED_OUT' && a.status !== 'CASHED_OUT') return 1;
    return b.amount - a.amount;
  });

  const totalWagered = activeBets.reduce((sum, b) => sum + b.amount, 0);

  const fmtAmt = (val: number) =>
    val.toLocaleString(undefined, {
      minimumFractionDigits: val % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    });

  return (
    <div className="flex h-[230px] flex-col drop-shadow-[0_8px_22px_rgba(2,6,23,0.8)] lg:h-auto lg:min-h-0 lg:flex-1">
      <div className="hud-chamfer flex flex-1 flex-col bg-gradient-to-b from-sky-400/55 via-slate-500/35 to-sky-400/40 p-[1px] lg:min-h-0">
        <div className="hud-chamfer flex flex-1 flex-col bg-gradient-to-b from-[#060f20]/90 via-[#071226]/78 to-[#050b17]/68 px-2.5 pt-2 pb-1.5 backdrop-blur-md lg:min-h-0">
          {/* Unified Chamfered Tab Header */}
          <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2 border-b border-sky-400/20 pb-1.5">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'ALL', label: 'ALL BETS' },
                  { id: 'MY', label: 'MY BETS' },
                  { id: 'TOP', label: 'TOP' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`hud-chamfer-sm cursor-pointer px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider whitespace-nowrap transition ${
                    tab === item.id
                      ? 'bg-gradient-to-b from-sky-500 to-blue-700 text-white shadow-[inset_0_1px_0_rgba(186,230,253,0.4),0_0_10px_rgba(56,189,248,0.45)]'
                      : 'text-slate-300 hover:bg-sky-500/15 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {tab === 'ALL' && (
              <span className="font-mono-num shrink-0 rounded-full border border-sky-400/25 bg-slate-950/70 px-2 py-0.5 text-[10px] font-bold text-slate-200">
                {activeBets.length} &middot;{' '}
                <span className="text-emerald-300">
                  {sym}
                  {totalWagered.toFixed(0)}
                </span>
              </span>
            )}
            {tab === 'MY' && (
              <span className="font-mono-num shrink-0 rounded-full border border-sky-400/25 bg-slate-950/70 px-2 py-0.5 text-[10px] font-bold text-slate-200">
                {myBets.length} {myBets.length === 1 ? 'bet' : 'bets'}
              </span>
            )}
          </div>

          {/* Crisp High-Contrast Feed Rows */}
          <div className="no-scrollbar flex-1 overflow-y-auto pr-0.5 [mask-image:linear-gradient(to_bottom,black_82%,transparent_100%)]">
        {tab === 'ALL' && (
          <div className="space-y-1 pb-3">
            {sortedActive.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">Waiting for pilots...</div>
            ) : (
              sortedActive.map((bet) => {
                const isMe = currentPlayerId != null && bet.playerId === currentPlayerId;
                const cashed = bet.status === 'CASHED_OUT';
                const lost = bet.status === 'LOST';
                const displayAmt = cashed && bet.payout != null ? bet.payout : bet.amount;

                return (
                  <div
                    key={bet.betId}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-[12px] leading-tight transition ${
                      cashed
                        ? 'border-emerald-400/35 bg-emerald-950/45'
                        : isMe
                        ? 'border-sky-400/40 bg-sky-950/50'
                        : 'border-slate-700/35 bg-slate-900/45'
                    } ${lost ? 'opacity-50' : ''}`}
                  >
                    <div className="flex min-w-0 items-baseline gap-2">
                      <span
                        className={`font-mono-num shrink-0 font-extrabold ${
                          cashed
                            ? 'text-emerald-300'
                            : isMe
                            ? 'text-cyan-300'
                            : 'text-white'
                        }`}
                      >
                        {sym} {fmtAmt(displayAmt)}
                      </span>
                      <span
                        className={`truncate font-medium ${
                          isMe ? 'text-cyan-100' : 'text-slate-100'
                        }`}
                      >
                        {isMe ? `${bet.playerName} (You)` : bet.playerName}
                      </span>
                    </div>

                    {cashed && bet.cashoutMultiplier != null ? (
                      <span className="font-mono-num shrink-0 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-300">
                        {bet.cashoutMultiplier.toFixed(2)}x
                      </span>
                    ) : (
                      <span className="font-mono-num shrink-0 text-[10px] font-semibold text-slate-400">
                        {lost ? 'Busted' : 'In flight'}
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'MY' && (
          <div className="space-y-0.5 pb-4">
            {myBets.length === 0 ? (
              <div className="py-6 text-xs text-slate-400">
                {currentPlayerId == null
                  ? 'Launch from your operator lobby to see your flight history.'
                  : 'Place a bet to see your personal flight log here.'}
              </div>
            ) : (
              myBets.map((bet) => {
                const won = bet.status === 'cashed_out';
                return (
                  <div
                    key={bet.id}
                    className={`flex flex-col gap-0.5 rounded-lg border px-2 py-1 text-[12px] leading-tight ${
                      won
                        ? 'border-emerald-400/35 bg-emerald-950/45'
                        : 'border-slate-700/35 bg-slate-900/45'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-baseline gap-2">
                        <span
                          className={`font-mono-num shrink-0 font-extrabold ${
                            won ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {won ? '+' : '-'}
                          {sym} {fmtAmt(won ? bet.payout : bet.amount)}
                        </span>
                        <span className="truncate font-medium text-slate-100">
                          Round #{bet.roundNumber}
                        </span>
                      </div>

                      {won && bet.cashoutMultiplier != null ? (
                        <span className="font-mono-num shrink-0 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-300">
                          {bet.cashoutMultiplier.toFixed(2)}x
                        </span>
                      ) : (
                        <span className="font-mono-num shrink-0 text-[10px] font-semibold uppercase text-slate-400">
                          {bet.status || 'lost'}
                        </span>
                      )}
                    </div>

                    <div className="font-mono-num flex items-center justify-between gap-2 text-[10px] text-slate-400">
                      <span className="inline-flex shrink-0 items-center gap-1">
                        <span>Round ID: {bet.roundId}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(`round-${bet.id}`, String(bet.roundId))}
                          title="Copy Round ID"
                          aria-label="Copy Round ID"
                          className="cursor-pointer rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-sky-300"
                        >
                          {copiedKey === `round-${bet.id}` ? (
                            <Check className="h-2.5 w-2.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-2.5 w-2.5" />
                          )}
                        </button>
                      </span>
                      <span className="inline-flex min-w-0 items-center gap-1 text-sky-300/85">
                        <span
                          className="min-w-0 truncate text-right"
                          title={bet.sessionId ?? 'No session ID'}
                        >
                          Session: {bet.sessionId ?? '—'}
                        </span>
                        {bet.sessionId && (
                          <button
                            type="button"
                            onClick={() => handleCopy(`session-${bet.id}`, bet.sessionId!)}
                            title="Copy Session ID"
                            aria-label="Copy Session ID"
                            className="shrink-0 cursor-pointer rounded p-0.5 text-sky-300/75 transition hover:bg-slate-800 hover:text-sky-200"
                          >
                            {copiedKey === `session-${bet.id}` ? (
                              <Check className="h-2.5 w-2.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-2.5 w-2.5" />
                            )}
                          </button>
                        )}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'TOP' && (
          <div className="space-y-1 pb-3">
            {topWins.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">Big wins will appear here.</div>
            ) : (
              topWins.map((win, idx) => (
                <div
                  key={`${win.id ?? idx}-${win.playerName}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-amber-400/25 bg-slate-900/50 px-2 py-1 text-[12px] leading-tight"
                >
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span className="font-mono-num shrink-0 font-extrabold text-white">
                      {sym} {win.payout.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    <span className="truncate font-medium text-slate-100">
                      {win.playerName}
                    </span>
                  </div>

                  <span className="font-mono-num shrink-0 rounded-full border border-amber-300/45 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-200">
                    {win.multiplier.toFixed(2)}x
                  </span>
                </div>
              ))
            )}
          </div>
        )}
          </div>
        </div>
      </div>
    </div>
  );
};
