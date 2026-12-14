import React, { useState } from 'react';
import { Plane, X, AlertTriangle } from 'lucide-react';
import { aviatorApi } from '../api/aviatorApi';
import type { AuthUser } from '../types/game';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onLoginSuccess: (user: AuthUser, token: string) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  onClose,
  onLoginSuccess,
}) => {
  const [isRegister, setIsRegister] = useState(false);
  const [login, setLogin] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = isRegister
        ? await aviatorApi.register(login.trim(), email.trim(), password)
        : await aviatorApi.login(login.trim(), password);

      if (res.success && res.token && res.user) {
        onLoginSuccess(res.user, res.token);
        onClose();
      } else {
        setError('Authentication failed');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection to backend failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-sm rounded-2xl border border-slate-700/80 bg-slate-900 p-6 text-slate-100 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-5 text-center">
          <div className="mx-auto mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 to-rose-700 shadow-lg shadow-rose-900/40">
            <Plane className="h-6 w-6 -rotate-12 text-white" />
          </div>
          <h3 className="text-lg font-black tracking-tight text-white">
            {isRegister ? 'Create Pilot Account' : 'Pilot Sign In'}
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Sign in to place bets and cash out live
          </p>
        </div>

        {error && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-slate-300">
              {isRegister ? 'Username' : 'Username or Email'}
            </label>
            <input
              type="text"
              required
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              placeholder={isRegister ? 'e.g. sky_pilot' : 'Username or email'}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-rose-500"
            />
          </div>

          {isRegister && (
            <div>
              <label className="mb-1 block font-semibold text-slate-300">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="pilot@example.com"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-rose-500"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block font-semibold text-slate-300">
              Password
            </label>
            <input
              type="password"
              required
              minLength={isRegister ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isRegister ? 'Minimum 8 characters' : '••••••••'}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-rose-500"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-2 w-full cursor-pointer rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 py-2.5 text-xs font-extrabold uppercase tracking-wider text-white shadow-lg shadow-rose-950/50 transition hover:brightness-110 disabled:opacity-50"
          >
            {loading
              ? 'Please wait...'
              : isRegister
              ? 'Register & Fly'
              : 'Sign In'}
          </button>
        </form>

        <div className="mt-4 text-center">
          <button
            type="button"
            onClick={() => {
              setIsRegister(!isRegister);
              setError(null);
            }}
            className="cursor-pointer text-xs font-semibold text-rose-400 hover:underline"
          >
            {isRegister
              ? 'Already have an account? Sign In'
              : "Don't have an account? Create one"}
          </button>
        </div>
      </div>
    </div>
  );
};
