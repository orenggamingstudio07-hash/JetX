import React, { useEffect, useState } from 'react';
import { ShieldCheck, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { aviatorApi } from '../api/aviatorApi';
import type { FairnessVerifyResponse, RoundHistoryEntry } from '../types/game';

interface ProvablyFairModalProps {
  open: boolean;
  onClose: () => void;
  currentRoundId: number;
  currentServerSeedHash: string;
  currentNonce: number;
  currentChainHash: string;
  selectedRound: RoundHistoryEntry | null;
}

export const ProvablyFairModal: React.FC<ProvablyFairModalProps> = ({
  open,
  onClose,
  currentRoundId,
  currentServerSeedHash,
  currentNonce,
  currentChainHash,
  selectedRound,
}) => {
  const [verifyNonce, setVerifyNonce] = useState<string>('');
  const [verifyServerSeed, setVerifyServerSeed] = useState<string>('');
  const [verifyClientSeed, setVerifyClientSeed] = useState<string>('');
  const [verifyExpectedHash, setVerifyExpectedHash] = useState<string>('');
  const [verifyHouseEdge, setVerifyHouseEdge] = useState<string>('3.0');
  const [verifyResult, setVerifyResult] = useState<FairnessVerifyResponse | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedRound) {
      setVerifyNonce(String(selectedRound.nonce || selectedRound.roundId));
      setVerifyServerSeed(selectedRound.serverSeed);
      setVerifyClientSeed(selectedRound.clientSeed);
      setVerifyExpectedHash(selectedRound.serverSeedHash);
      setVerifyResult(null);
      setVerifyError(null);
    }
  }, [selectedRound]);

  if (!open) return null;

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError(null);
    setVerifyResult(null);
    try {
      const res = await aviatorApi.verifyFairness({
        serverSeed: verifyServerSeed.trim(),
        clientSeed: verifyClientSeed.trim(),
        nonce: Number(verifyNonce) || 0,
        houseEdge: Number(verifyHouseEdge) || 3.0,
        seedHash: verifyExpectedHash.trim() || undefined,
        prevChainHash: selectedRound?.prevChainHash,
        chainHash: selectedRound?.chainHash,
      });
      setVerifyResult(res);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Verification failed');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700/80 bg-slate-900 p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">Provably Fair Verification</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Active Round Commitment */}
        <div className="mb-5 space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs">
          <div className="flex items-center justify-between font-semibold text-slate-200">
            <span>Current Round #{currentRoundId} Commitment</span>
            <span className="font-mono-num text-[11px] text-slate-400">
              Nonce: {currentNonce}
            </span>
          </div>
          <div>
            <div className="mb-1 text-slate-400">Public Server Seed SHA-256</div>
            <div className="font-mono-num break-all rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-[11px] text-sky-300">
              {currentServerSeedHash || '—'}
            </div>
          </div>
          {currentChainHash && (
            <div>
              <div className="mb-1 text-slate-400">Round Chain Hash</div>
              <div className="font-mono-num break-all rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-[11px] text-emerald-300">
                {currentChainHash}
              </div>
            </div>
          )}
        </div>

        {/* Verify Past Round */}
        <form onSubmit={handleVerify} className="space-y-3 text-xs">
          <div className="font-semibold text-slate-200">
            Verify Completed Round (HMAC-SHA256)
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-slate-400">Nonce / Round #</label>
              <input
                type="number"
                required
                value={verifyNonce}
                onChange={(e) => setVerifyNonce(e.target.value)}
                placeholder="e.g. 1005"
                className="font-mono-num w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">Client Seed</label>
              <input
                type="text"
                required
                value={verifyClientSeed}
                onChange={(e) => setVerifyClientSeed(e.target.value)}
                placeholder="Round client seed"
                className="font-mono-num w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">House Edge (%)</label>
              <input
                type="number"
                step="0.1"
                value={verifyHouseEdge}
                onChange={(e) => setVerifyHouseEdge(e.target.value)}
                className="font-mono-num w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-slate-400">Revealed Server Seed</label>
            <input
              type="text"
              required
              value={verifyServerSeed}
              onChange={(e) => setVerifyServerSeed(e.target.value)}
              placeholder="64-char hex server seed"
              className="font-mono-num w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-slate-400">
              Expected Public Hash (optional)
            </label>
            <input
              type="text"
              value={verifyExpectedHash}
              onChange={(e) => setVerifyExpectedHash(e.target.value)}
              placeholder="SHA-256 hash shown before takeoff"
              className="font-mono-num w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white outline-none focus:border-emerald-500"
            />
          </div>

          <button
            type="submit"
            className="w-full cursor-pointer rounded-xl bg-emerald-600 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-emerald-500"
          >
            Verify Crash Multiplier
          </button>
        </form>

        {verifyError && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{verifyError}</span>
          </div>
        )}

        {verifyResult && (
          <div className="mt-4 space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-bold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                {verifyResult.seedHashMatches
                  ? 'Cryptographic Hash Verified'
                  : 'Seed Hash Mismatch!'}
              </span>
              <span className="font-mono-num rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-sm font-black text-emerald-300">
                {verifyResult.multiplier.toFixed(2)}x
              </span>
            </div>
            <div className="font-mono-num break-all text-[11px] text-slate-300">
              <span className="text-slate-400">Public SHA-256:</span> {verifyResult.publicHash}
            </div>
            <div className="font-mono-num break-all text-[11px] text-slate-300">
              <span className="text-slate-400">HMAC-SHA256:</span> {verifyResult.calculatedHash}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
