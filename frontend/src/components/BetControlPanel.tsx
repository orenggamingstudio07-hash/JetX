import React, { useState } from 'react';
import { Minus, Plus, Settings, TrendingUp, RefreshCw } from 'lucide-react';
import { currencySymbol } from '../config';
import type { GamePhase, PlayerBet, QueuedBet } from '../types/game';

/** Solid supersonic tactical jet silhouette pointing up-right matching HUD badges */
const SolidJetIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M21.5 2.5L13.2 7.2L6.8 5.2L5 7L10.2 10.6L6.6 14.2L3.5 13.7L2 15.2L6.1 17.9L8.8 22L10.3 20.5L9.8 17.4L13.4 13.8L17 19L18.8 17.2L16.8 10.8L21.5 2.5Z" />
  </svg>
);

interface BetControlPanelProps {
  slot: 0 | 1;
  phase: GamePhase;
  multiplier: number;
  balance: number;
  isLoggedIn: boolean;
  currency?: string;
  activeBet: PlayerBet | undefined;
  queuedBet: QueuedBet | undefined;
  stake: number;
  onStakeChange: (val: number) => void;
  autoBet: boolean;
  onAutoBetChange: (val: boolean) => void;
  autoCashoutEnabled: boolean;
  onAutoCashoutEnabledChange: (val: boolean) => void;
  autoCashoutTarget: number;
  onAutoCashoutTargetChange: (val: number) => void;
  onPlaceBet: () => void;
  onCancelBet: () => void;
  onCashout: () => void;
  busy: boolean;
}

const PRESET_STAKES = [10, 50, 100, 500];

export const BetControlPanel: React.FC<BetControlPanelProps> = ({
  slot,
  phase,
  multiplier,
  balance,
  isLoggedIn,
  currency,
  activeBet,
  queuedBet,
  stake,
  onStakeChange,
  autoBet,
  onAutoBetChange,
  autoCashoutEnabled,
  onAutoCashoutEnabledChange,
  autoCashoutTarget,
  onAutoCashoutTargetChange,
  onPlaceBet,
  onCancelBet,
  onCashout,
  busy,
}) => {
  const [tab, setTab] = useState<'MANUAL' | 'AUTO'>('MANUAL');
  const sym = currencySymbol(currency);

  const isActiveInFlight = activeBet?.status === 'ACTIVE' && phase === 'FLYING';
  const isActiveInBetting = activeBet?.status === 'ACTIVE' && phase === 'BETTING';
  const isQueued = Boolean(queuedBet);
  const locked = isActiveInFlight || isActiveInBetting || isQueued;
  const isPrimaryCyan = slot === 0;

  const adjustStake = (next: number) => {
    const clamped = Math.max(1, Math.min(10000, Math.round(next * 100) / 100));
    onStakeChange(clamped);
  };

  const livePayout = isActiveInFlight
    ? (activeBet.amount * multiplier).toFixed(2)
    : stake.toFixed(2);

  // Outer chamfered glow & border gradients matching Cyan (Bet 1) / Amber (Bet 2)
  const outerDropShadow = isPrimaryCyan
    ? 'drop-shadow-[0_0_18px_rgba(56,189,248,0.32)]'
    : 'drop-shadow-[0_0_18px_rgba(245,158,11,0.34)]';

  const frameGradient = isPrimaryCyan
    ? 'from-cyan-300/90 via-slate-400/50 to-sky-400/85'
    : 'from-amber-300/95 via-slate-400/50 to-orange-500/85';

  const activeTabClass = isPrimaryCyan
    ? 'bg-gradient-to-b from-sky-400/60 to-blue-600/55 text-white border-cyan-300/80 shadow-[0_0_12px_rgba(56,189,248,0.5)]'
    : 'bg-gradient-to-b from-amber-400/60 to-orange-600/55 text-white border-amber-300/80 shadow-[0_0_12px_rgba(245,158,11,0.5)]';

  const selectedChipClass =
    'border-cyan-300 bg-sky-500/35 text-white shadow-[0_0_12px_rgba(56,189,248,0.65)]';

  const readyTriggerClass = isPrimaryCyan
    ? 'from-sky-400 via-blue-500 to-blue-700 border-cyan-200/85 ring-1 ring-inset ring-white/45 shadow-[0_0_24px_rgba(56,189,248,0.55)]'
    : 'from-amber-300 via-orange-500 to-amber-700 border-amber-200/85 ring-1 ring-inset ring-white/45 shadow-[0_0_24px_rgba(245,158,11,0.55)]';

  return (
    <div className={`relative lg:h-full ${outerDropShadow}`}>
      {/* Desktop Top-Right Stepped Notch Telemetry Pill (2.50x / Auto Status) */}
      {(autoCashoutEnabled || autoBet) && (
        <div className="pointer-events-none absolute right-2 top-0 z-20 hidden items-center gap-1 lg:flex">
          {autoBet && (
            <span className="inline-flex items-center gap-0.5 rounded-full border border-sky-400/45 bg-[#081326]/95 px-2 py-0.5 text-[10px] font-bold text-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.3)]">
              <RefreshCw className="h-2.5 w-2.5" />
            </span>
          )}
          {autoCashoutEnabled && (
            <span className="font-mono-num inline-flex items-center gap-0.5 rounded-full border border-emerald-400/55 bg-[#071422]/95 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-300 shadow-[0_0_10px_rgba(16,185,129,0.35)]">
              <TrendingUp className="h-3 w-3 text-emerald-400" />
              {autoCashoutTarget.toFixed(2)}x
            </span>
          )}
        </div>
      )}

      {/* Chamfered & Stepped Glowing Bezel */}
      <div className={`hud-chamfer lg-hud-notch bg-gradient-to-br ${frameGradient} p-[1.5px] lg:h-full`}>
        <div className="hud-chamfer lg-hud-notch hud-core-dark relative flex flex-col justify-start p-1.5 backdrop-blur-md sm:p-2 lg:h-full lg:p-2.5">
          {/* Single-Line Equal-Height Header Tabs */}
          <div className="mb-1.5 flex min-h-[24px] items-center justify-between gap-1">
            <div className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setTab('MANUAL')}
                className={`hud-chamfer-sm flex shrink-0 cursor-pointer items-center gap-1 border px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide whitespace-nowrap transition sm:px-2 sm:text-[10px] lg:px-2.5 lg:text-[11px] ${
                  tab === 'MANUAL'
                    ? activeTabClass
                    : 'border-slate-600/60 bg-slate-900/60 text-slate-300 hover:text-white'
                }`}
              >
                {!isPrimaryCyan && (
                  <span className="hidden h-1.5 w-1.5 rounded-full bg-amber-300 shadow-[0_0_6px_#fcd34d] sm:inline-block" />
                )}
                <SolidJetIcon className="h-2.5 w-2.5 shrink-0 text-white sm:h-3 sm:w-3" />
                <span>Bet {slot + 1}</span>
              </button>

              <button
                type="button"
                onClick={() => setTab('AUTO')}
                className={`hud-chamfer-sm flex shrink-0 cursor-pointer items-center gap-0.5 border px-1.5 py-0.5 text-[9px] font-semibold whitespace-nowrap transition sm:gap-1 sm:px-2 sm:text-[10px] lg:px-2.5 lg:text-[11px] ${
                  tab === 'AUTO'
                    ? activeTabClass
                    : 'border-slate-600/60 bg-slate-900/60 text-slate-300 hover:text-white'
                }`}
              >
                <Settings className="h-2.5 w-2.5 shrink-0 text-slate-300 lg:h-3 lg:w-3" />
                <span>Auto</span>
              </button>
            </div>

            {/* Mobile-only compact auto-cashout pill (stays clear of chamfer border) */}
            <div className="flex shrink-0 items-center gap-0.5 pr-0.5 text-[9px] sm:text-[10px] lg:hidden">
              {autoBet && (
                <span className="inline-flex items-center rounded-full border border-sky-400/40 bg-sky-500/15 px-1 py-0.5 font-semibold text-sky-300">
                  <RefreshCw className="h-2.5 w-2.5" />
                </span>
              )}
              {autoCashoutEnabled && (
                <span className="font-mono-num inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border border-emerald-400/45 bg-slate-950/90 px-1.5 py-0.5 font-bold text-emerald-300">
                  <TrendingUp className="hidden h-2.5 w-2.5 text-emerald-400 sm:inline-block" />
                  {autoCashoutTarget.toFixed(2)}x
                </span>
              )}
            </div>
          </div>

          {/* Control Body: Stake Controls (left) + Illuminated Trigger Button (right, padded neatly under notch) */}
          <div className="grid grid-cols-1 gap-1.5 lg:grid-cols-12 lg:gap-2">
            <div className="flex flex-col gap-1 lg:col-span-6">
              {/* Digital Stepper Display */}
              <div className="hud-chamfer-sm flex items-center justify-between border border-slate-500/45 bg-[#060e1d]/80 px-1.5 py-0.5 shadow-[inset_0_2px_6px_rgba(0,0,0,0.75)] lg:py-1">
                <button
                  type="button"
                  onClick={() => adjustStake(stake - 10)}
                  disabled={locked}
                  aria-label="Decrease stake"
                  className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-slate-200 transition hover:bg-slate-800/80 hover:text-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>

                <input
                  type="number"
                  min={1}
                  max={10000}
                  step={1}
                  value={stake}
                  disabled={locked}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (!Number.isNaN(val)) adjustStake(val);
                  }}
                  className="font-mono-num w-14 min-w-0 bg-transparent text-center text-sm font-extrabold text-white outline-none disabled:opacity-60 lg:w-16"
                />

                <button
                  type="button"
                  onClick={() => adjustStake(stake + 10)}
                  disabled={locked}
                  aria-label="Increase stake"
                  className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-slate-200 transition hover:bg-slate-800/80 hover:text-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Quick Stake Preset Chips */}
              <div className="grid grid-cols-4 gap-1">
                {PRESET_STAKES.map((amt) => {
                  const isSelected = stake === amt;
                  return (
                    <button
                      key={amt}
                      type="button"
                      disabled={locked}
                      onClick={() => adjustStake(amt)}
                      className={`font-mono-num cursor-pointer rounded-md border py-0.5 text-[8.5px] font-bold tracking-tighter transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 sm:text-[9.5px] lg:text-[10px] ${
                        isSelected
                          ? selectedChipClass
                          : 'border-slate-600/55 bg-slate-900/65 text-slate-200 hover:border-slate-400 hover:text-white'
                      }`}
                    >
                      {sym}
                      {amt}
                    </button>
                  );
                })}
              </div>

              {/* 1/2 | 2X Modifiers (Desktop) */}
              <div className="hidden grid-cols-2 gap-1 lg:grid">
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => adjustStake(stake / 2)}
                  className="cursor-pointer rounded-md border border-slate-600/55 bg-slate-900/65 py-0.5 text-[10px] font-bold text-slate-200 transition hover:border-slate-400 hover:text-white active:scale-95 disabled:opacity-40"
                >
                  1/2
                </button>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => adjustStake(Math.min(balance || 10000, stake * 2))}
                  className="cursor-pointer rounded-md border border-slate-600/55 bg-slate-900/65 py-0.5 text-[10px] font-bold text-slate-200 transition hover:border-slate-400 hover:text-white active:scale-95 disabled:opacity-40"
                >
                  2X
                </button>
              </div>
            </div>

            {/* Chamfered Glowing Jet Action Trigger */}
            <div className="flex flex-col justify-stretch lg:col-span-6 lg:pt-1">
              {isActiveInFlight ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onCashout}
                  className="hud-chamfer-sm animate-cashout-glow flex h-full min-h-[54px] cursor-pointer flex-col items-center justify-center border border-emerald-200/85 bg-gradient-to-b from-emerald-300 via-emerald-500 to-emerald-700 px-2 py-1.5 text-slate-950 ring-1 ring-inset ring-white/45 transition hover:brightness-110 active:scale-[0.98] disabled:opacity-70 lg:min-h-[78px] lg:px-3"
                >
                  <SolidJetIcon className="mb-0.5 h-4 w-4 text-slate-950 lg:h-5 lg:w-5" />
                  <span className="text-[10px] font-black uppercase leading-none tracking-wider lg:text-[11px]">
                    Cash Out
                  </span>
                  <span className="font-mono-num mt-0.5 text-sm font-black leading-none lg:text-lg">
                    {sym}
                    {livePayout}
                  </span>
                </button>
              ) : isActiveInBetting || isQueued ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onCancelBet}
                  className="hud-chamfer-sm flex h-full min-h-[54px] cursor-pointer flex-col items-center justify-center border border-rose-300/70 bg-gradient-to-b from-rose-500 via-rose-600 to-rose-800 px-2 py-1.5 text-white ring-1 ring-inset ring-white/30 shadow-[0_0_18px_rgba(244,63,94,0.45)] transition hover:brightness-110 active:scale-[0.98] disabled:opacity-70 lg:min-h-[78px] lg:px-3"
                >
                  <span className="text-xs font-black uppercase leading-none tracking-widest lg:text-sm">
                    Cancel
                  </span>
                  <span className="font-mono-num mt-1 text-[10px] font-semibold leading-none text-rose-100 lg:text-[11px]">
                    {isQueued
                      ? `Queued ${sym}${queuedBet?.amount.toFixed(0)}`
                      : `${sym}${activeBet?.amount.toFixed(2)}`}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy || stake < 1 || (isLoggedIn && stake > balance)}
                  onClick={onPlaceBet}
                  className={`hud-chamfer-sm flex h-full min-h-[54px] cursor-pointer flex-col items-center justify-center border bg-gradient-to-b px-2 py-1.5 text-white transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 lg:min-h-[78px] lg:px-3 ${readyTriggerClass}`}
                >
                  <SolidJetIcon className="mb-1 h-4 w-4 text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)] lg:h-5 lg:w-5" />
                  <span className="text-xs font-black uppercase leading-none tracking-widest drop-shadow-sm lg:text-sm">
                    Bet
                  </span>
                  <span className="font-mono-num mt-1 text-sm font-black leading-none drop-shadow-sm lg:text-base">
                    {sym}
                    {stake.toFixed(2)}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Auto Settings Drawer */}
          {tab === 'AUTO' && (
            <div className="mt-1.5 flex flex-col gap-1.5 rounded-lg border border-sky-400/25 bg-[#060f1e]/90 px-2 py-1.5 text-[10px] lg:mt-2 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-2 lg:px-2.5 lg:text-xs">
              <button
                type="button"
                role="switch"
                aria-checked={autoBet}
                onClick={() => onAutoBetChange(!autoBet)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 lg:w-auto"
              >
                <span className="font-semibold text-slate-200">Auto Bet</span>
                <span
                  className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition ${
                    autoBet
                      ? 'border-sky-300/70 bg-sky-500/80 shadow-[0_0_8px_rgba(56,189,248,0.5)]'
                      : 'border-slate-600/80 bg-slate-900'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                      autoBet ? 'translate-x-3.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>

              <div className="flex items-center justify-between gap-1.5 lg:gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoCashoutEnabled}
                  onClick={() => onAutoCashoutEnabledChange(!autoCashoutEnabled)}
                  className="flex cursor-pointer items-center gap-1.5 lg:gap-2"
                >
                  <span
                    className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition ${
                      autoCashoutEnabled
                        ? 'border-emerald-300/70 bg-emerald-500/80 shadow-[0_0_8px_rgba(16,185,129,0.5)]'
                        : 'border-slate-600/80 bg-slate-900'
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                        autoCashoutEnabled ? 'translate-x-3.5' : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                  <span className="font-semibold text-slate-200 whitespace-nowrap">Auto Out</span>
                </button>
                <div className="flex items-center rounded-md border border-slate-600/60 bg-slate-900/90 px-1.5 py-0.5 lg:px-2 lg:py-1">
                  <input
                    type="number"
                    min={1.01}
                    max={1000}
                    step={0.1}
                    value={autoCashoutTarget}
                    disabled={!autoCashoutEnabled}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (!Number.isNaN(v)) {
                        onAutoCashoutTargetChange(Math.max(1.01, Math.min(1000, v)));
                      }
                    }}
                    className="font-mono-num w-10 bg-transparent text-right font-bold text-emerald-300 outline-none disabled:opacity-40 lg:w-14"
                  />
                  <span className="ml-0.5 text-slate-400">x</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
