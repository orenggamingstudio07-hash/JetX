import React, { useEffect, useRef, useState } from 'react';
import {
  Plane,
  Volume2,
  VolumeX,
  Wallet,
  LogIn,
  LogOut,
  User,
  ArrowLeft,
  Menu,
  X,
} from 'lucide-react';
import { formatMoney } from '../config';
import type { AuthUser } from '../types/game';

interface TopHeaderProps {
  user: AuthUser | null;
  soundEnabled: boolean;
  currency?: string;
  isOperationsMode?: boolean;
  showExit?: boolean;
  onExit?: () => void;
  onToggleSound: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  user,
  soundEnabled,
  currency,
  isOperationsMode,
  showExit,
  onExit,
  onToggleSound,
  onOpenAuth,
  onLogout,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [menuOpen]);

  return (
    <header
      ref={headerRef}
      className="hud-core-dark relative z-50 shrink-0 rounded-xl border border-sky-400/25 px-3 py-1.5 shadow-[0_6px_24px_rgba(2,6,23,0.75)] backdrop-blur-md sm:px-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        {/* Brand */}
        <div className="flex items-center gap-2">
          {showExit && onExit && (
            <button
              type="button"
              onClick={onExit}
              title="Return to Lobby"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-700/80 bg-slate-950/70 text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-300/40 bg-gradient-to-br from-sky-400 via-blue-600 to-indigo-700 shadow-[0_0_12px_rgba(56,189,248,0.45)]">
            <Plane className="h-4 w-4 -rotate-12 text-white" />
          </div>
          <h1 className="text-base font-black tracking-tight text-white sm:text-lg">
            Jet<span className="text-cyan-400">X</span>
          </h1>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          {/* Desktop Sound Toggle */}
          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Mute sound' : 'Enable sound'}
            className="hidden h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-700/80 bg-slate-950/70 text-slate-300 transition hover:bg-slate-800 hover:text-white md:flex"
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>

          {user ? (
            <>
              <div className="hidden items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/80 px-2.5 py-1.5 text-xs md:flex">
                <User className="h-3.5 w-3.5 text-sky-400" />
                <span className="font-semibold text-slate-200">{user.username}</span>
              </div>

              <div className="flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-950/90 px-2.5 py-1 sm:px-3 sm:py-1.5">
                <Wallet className="h-3.5 w-3.5 text-emerald-400 sm:h-4 sm:w-4" />
                <span className="font-mono-num text-xs font-extrabold text-emerald-400 sm:text-sm">
                  {formatMoney(user.balance ?? 0, currency)}
                </span>
              </div>

              {!isOperationsMode && (
                <button
                  type="button"
                  onClick={onLogout}
                  title="Sign out"
                  className="hidden h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-700/80 bg-slate-950/70 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-300 md:flex"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="hidden cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 px-3 py-1.5 text-xs font-bold text-white shadow-md shadow-rose-950/40 transition hover:brightness-110 md:flex"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Sign In</span>
            </button>
          )}

          {/* Mobile Hamburger Button */}
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="Open menu"
            aria-expanded={menuOpen}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-700/80 bg-slate-950/80 text-slate-200 transition hover:bg-slate-800 md:hidden"
          >
            {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Dropdown Menu */}
      {menuOpen && (
        <div className="absolute right-2 top-[calc(100%+6px)] z-50 w-56 rounded-2xl border border-slate-700/80 bg-slate-950/95 p-2 shadow-2xl backdrop-blur-xl md:hidden">
          {user && (
            <div className="mb-1.5 flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs">
              <User className="h-3.5 w-3.5 text-sky-400" />
              <span className="truncate font-semibold text-slate-100">{user.username}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              onToggleSound();
            }}
            className="flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-800/80"
          >
            <span className="flex items-center gap-2">
              {soundEnabled ? (
                <Volume2 className="h-4 w-4 text-sky-400" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-400" />
              )}
              Sound
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                soundEnabled
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {soundEnabled ? 'On' : 'Muted'}
            </span>
          </button>

          {user && !isOperationsMode ? (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onLogout();
              }}
              className="mt-1 flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/15"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign Out</span>
            </button>
          ) : !user ? (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenAuth();
              }}
              className="mt-1 flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/15"
            >
              <LogIn className="h-4 w-4" />
              <span>Sign In</span>
            </button>
          ) : null}
        </div>
      )}
    </header>
  );
};
