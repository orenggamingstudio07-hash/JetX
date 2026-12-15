import { API_BASE } from '../config';
import type {
  AuthUser,
  FairnessVerifyResponse,
  MyBetEntry,
  RoundHistoryEntry,
  TopWinEntry,
} from '../types/game';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg =
      (typeof data.error === 'string' && data.error) ||
      (typeof data.message === 'string' && data.message) ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export function mapRawHistoryEntry(r: Record<string, unknown>): RoundHistoryEntry {
  return {
    roundId: Number(r.roundNumber ?? r.round_number ?? r.id ?? 0),
    crashPoint: Number(r.crashMultiplier ?? r.crash_multiplier ?? 1),
    serverSeed: String(r.serverSeed ?? r.server_seed ?? ''),
    serverSeedHash: String(r.publicHash ?? r.seedHash ?? r.seed_hash ?? ''),
    clientSeed: String(r.clientSeed ?? r.client_seed ?? ''),
    nonce: Number(r.nonce ?? r.roundNumber ?? r.round_number ?? 0),
    hash: r.hash ? String(r.hash) : undefined,
    chainHash: r.chainHash
      ? String(r.chainHash)
      : r.chain_hash
      ? String(r.chain_hash)
      : undefined,
    prevChainHash: r.prevChainHash
      ? String(r.prevChainHash)
      : r.prev_chain_hash
      ? String(r.prev_chain_hash)
      : undefined,
  };
}

export const aviatorApi = {
  login: (login: string, password: string) =>
    request<{ success: boolean; token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ login, password }),
    }),

  register: (username: string, email: string, password: string) =>
    request<{ success: boolean; token: string; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, email, password }),
    }),

  me: (token: string) =>
    request<{ user: AuthUser }>('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    }),

  getBalance: (token: string) =>
    request<{ balance: number }>('/api/wallet/balance', {
      headers: { Authorization: `Bearer ${token}` },
    }),

  getHistory: async (limit = 30): Promise<RoundHistoryEntry[]> => {
    const res = await request<{ history: Record<string, unknown>[] }>(
      `/api/game/history?limit=${limit}`
    );
    return (res.history ?? []).map(mapRawHistoryEntry);
  },

  getTopWins: async (): Promise<TopWinEntry[]> => {
    const res = await request<{ topWins: Record<string, unknown>[] }>(
      '/api/game/leaderboard'
    );
    return (res.topWins ?? []).map((w) => ({
      id: w.id != null ? Number(w.id) : undefined,
      playerName: String(w.username ?? 'Unknown'),
      amount: Number(w.bet_amount ?? w.betAmount ?? 0),
      multiplier: Number(w.cashout_multiplier ?? w.cashoutMultiplier ?? 1),
      payout: Number(w.win_amount ?? w.winAmount ?? 0),
      createdAt: w.created_at ? String(w.created_at) : undefined,
    }));
  },

  getMyBets: async (token: string): Promise<MyBetEntry[]> => {
    const res = await request<{ bets: Record<string, unknown>[] }>('/api/game/my-bets', {
      headers: { Authorization: `Bearer ${token}` },
    });
    return (res.bets ?? []).map((b) => ({
      id: Number(b.id ?? 0),
      roundId: Number(b.round_id ?? 0),
      roundNumber: Number(b.round_number ?? b.round_id ?? 0),
      sessionId:
        b.session_id != null && String(b.session_id).trim() !== ''
          ? String(b.session_id)
          : null,
      amount: Number(b.bet_amount ?? 0),
      cashoutMultiplier:
        b.cashout_multiplier != null ? Number(b.cashout_multiplier) : null,
      payout: Number(b.win_amount ?? 0),
      status: String(b.status ?? ''),
      crashMultiplier: Number(b.round_crash_multiplier ?? 1),
      createdAt: b.created_at ? String(b.created_at) : undefined,
    }));
  },

  verifyFairness: async (params: {
    serverSeed: string;
    clientSeed: string;
    nonce: number;
    houseEdge?: number;
    seedHash?: string;
    prevChainHash?: string;
    chainHash?: string;
  }): Promise<FairnessVerifyResponse> => {
    const res = await request<{
      success: boolean;
      verification: FairnessVerifyResponse;
    }>('/api/game/verify', {
      method: 'POST',
      body: JSON.stringify({
        serverSeed: params.serverSeed,
        clientSeed: params.clientSeed,
        nonce: params.nonce,
        houseEdge: params.houseEdge ?? 3.0,
        seedHash: params.seedHash || null,
        prevChainHash: params.prevChainHash || null,
        chainHash: params.chainHash || null,
      }),
    });
    return res.verification;
  },

  bootOperations: (payload: Record<string, string | null>) =>
    request<{
      success: boolean;
      jwt?: string;
      userId?: number;
      balance?: number;
      session?: Record<string, unknown>;
      ui?: Record<string, unknown>;
      error?: string;
    }>('/api/operations/boot', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
