export type GamePhase = 'BETTING' | 'FLYING' | 'CRASHED';

export type BetStatus =
  | 'PENDING_NEXT_ROUND'
  | 'ACTIVE'
  | 'CASHED_OUT'
  | 'LOST'
  | 'CANCELLED';

export interface AuthUser {
  id: number;
  username: string;
  email?: string;
  balance: number;
  role: string;
  currency?: string;
  lang?: string;
}

export interface PlayerBet {
  betId: string;
  playerId: number;
  playerName: string;
  avatar?: string;
  slot: 0 | 1;
  roundId: number;
  amount: number;
  autoCashoutMultiplier: number | null;
  status: BetStatus;
  cashoutMultiplier: number | null;
  payout: number | null;
  bot: boolean;
}

export interface QueuedBet {
  slot: 0 | 1;
  amount: number;
  autoCashoutMultiplier: number | null;
}

export interface RoundHistoryEntry {
  roundId: number;
  crashPoint: number;
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  hash?: string;
  chainHash?: string;
  prevChainHash?: string;
}

export interface MyBetEntry {
  id: number;
  roundId: number;
  roundNumber: number;
  sessionId?: string | null;
  amount: number;
  cashoutMultiplier: number | null;
  payout: number;
  status: string;
  crashMultiplier: number;
  createdAt?: string;
}

export interface TopWinEntry {
  id?: number;
  playerName: string;
  amount: number;
  multiplier: number;
  payout: number;
  createdAt?: string;
}

export interface FairnessVerifyResponse {
  serverSeed: string;
  clientSeed: string;
  nonce: number;
  message: string;
  publicHash: string;
  calculatedHash: string;
  multiplier: number;
  seedHashMatches: boolean;
  valid: boolean;
  chain?: {
    calculated: string;
    expected: string;
    valid: boolean;
  } | null;
}

export interface OperationsSession {
  token: string;
  username?: string;
  userId?: string | number;
  partnerCode?: string;
  gid?: string;
  gameCode?: string;
  currency?: string;
  lang?: string;
  closeUrl?: string | null;
  showExitButton?: boolean;
  /** Set when ops returns ERR-0011/0012/0013 — halt wagering and prompt lobby exit. */
  expired?: boolean;
}
