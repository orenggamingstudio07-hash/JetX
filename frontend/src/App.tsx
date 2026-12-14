import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { io, type Socket } from 'socket.io-client';
import { aviatorApi, mapRawHistoryEntry } from './api/aviatorApi';
import { AuthModal } from './components/AuthModal';
import { AviatorCanvas3D } from './components/AviatorCanvas3D';
import { BetControlPanel } from './components/BetControlPanel';
import { LiveBetsFeed } from './components/LiveBetsFeed';
import { MultiplierHistoryBar } from './components/MultiplierHistoryBar';
import { TopHeader } from './components/TopHeader';
import { formatMoney, SOCKET_SERVER } from './config';
import type {
  AuthUser,
  BetStatus,
  GamePhase,
  MyBetEntry,
  OperationsSession,
  PlayerBet,
  QueuedBet,
  RoundHistoryEntry,
  TopWinEntry,
} from './types/game';
import { soundEngine } from './utils/soundEngine';

interface WinToast {
  id: string;
  payout: number;
  multiplier: number;
  slot: number;
}

function mapPhase(state: unknown): GamePhase {
  if (state === 'FLYING') return 'FLYING';
  if (state === 'CRASHED') return 'CRASHED';
  return 'BETTING';
}

function mapBetStatus(status: unknown): BetStatus {
  switch (String(status || '').toLowerCase()) {
    case 'cashed_out':
      return 'CASHED_OUT';
    case 'lost':
      return 'LOST';
    case 'cancelled':
      return 'CANCELLED';
    default:
      return 'ACTIVE';
  }
}

function mapRawBet(raw: Record<string, unknown>, roundId: number): PlayerBet {
  const panelId = Number(raw.panelId ?? 1);
  return {
    betId: String(raw.id ?? ''),
    playerId: Number(raw.userId ?? 0),
    playerName: String(raw.username ?? 'Pilot'),
    avatar: raw.avatar ? String(raw.avatar) : undefined,
    slot: panelId === 2 ? 1 : 0,
    roundId,
    amount: Number(raw.betAmount ?? 0),
    autoCashoutMultiplier:
      raw.autoCashout != null ? Number(raw.autoCashout) : null,
    status: mapBetStatus(raw.status),
    cashoutMultiplier:
      raw.cashoutMultiplier != null ? Number(raw.cashoutMultiplier) : null,
    payout: raw.winAmount != null && Number(raw.winAmount) > 0 ? Number(raw.winAmount) : null,
    bot: Boolean(raw.isBot),
  };
}

function hasOperationsLaunchParams(): boolean {
  const params = new URLSearchParams(window.location.search);
  if (params.has('sessionToken')) return false;
  return (
    params.has('token') ||
    params.has('partner_code') ||
    params.has('gid') ||
    params.has('game_code')
  );
}

function isSafeCloseUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [operationsSession, setOperationsSession] =
    useState<OperationsSession | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [soundEnabled, setSoundEnabled] = useState(true);

  const [roundId, setRoundId] = useState<number>(1);
  const [phase, setPhase] = useState<GamePhase>('BETTING');
  const [multiplier, setMultiplier] = useState<number>(1.0);
  const [crashPoint, setCrashPoint] = useState<number | null>(null);
  const [countdownTotalMs, setCountdownTotalMs] = useState<number>(5000);
  const [countdownMs, setCountdownMs] = useState<number>(5000);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [paused, setPaused] = useState<boolean>(false);

  const [activeBets, setActiveBets] = useState<PlayerBet[]>([]);
  const [queuedBets, setQueuedBets] = useState<QueuedBet[]>([]);
  const [history, setHistory] = useState<RoundHistoryEntry[]>([]);
  const [myBets, setMyBets] = useState<MyBetEntry[]>([]);
  const [topWins, setTopWins] = useState<TopWinEntry[]>([]);

  // Dual Bet Slot States
  const [stakes, setStakes] = useState<[number, number]>([50, 100]);
  const [autoBets, setAutoBets] = useState<[boolean, boolean]>([false, false]);
  const [autoCashoutEnabled, setAutoCashoutEnabled] = useState<[boolean, boolean]>([
    false,
    true,
  ]);
  const [autoCashoutTargets, setAutoCashoutTargets] = useState<[number, number]>([
    2.0, 2.5,
  ]);
  const [busySlots, setBusySlots] = useState<[boolean, boolean]>([false, false]);

  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [winToasts, setWinToasts] = useState<WinToast[]>([]);

  const socketRef = useRef<Socket | null>(null);
  const roundIdRef = useRef<number>(roundId);
  const userRef = useRef<AuthUser | null>(user);
  const tokenRef = useRef<string | null>(token);
  const opsRef = useRef<OperationsSession | null>(operationsSession);
  const queuedBetsRef = useRef<QueuedBet[]>(queuedBets);
  const lastAutoBetRoundRef = useRef<[number, number]>([0, 0]);
  const shownWinBetIdsRef = useRef<Set<string>>(new Set());

  const latestControlsRef = useRef({
    stakes,
    autoBets,
    autoCashoutEnabled,
    autoCashoutTargets,
    phase,
  });

  useEffect(() => {
    roundIdRef.current = roundId;
  }, [roundId]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  useEffect(() => {
    opsRef.current = operationsSession;
  }, [operationsSession]);

  useEffect(() => {
    queuedBetsRef.current = queuedBets;
  }, [queuedBets]);

  useEffect(() => {
    latestControlsRef.current = {
      stakes,
      autoBets,
      autoCashoutEnabled,
      autoCashoutTargets,
      phase,
    };
  }, [stakes, autoBets, autoCashoutEnabled, autoCashoutTargets, phase]);

  const showError = useCallback((msg: string) => {
    setErrorBanner(msg);
    window.setTimeout(() => setErrorBanner(null), 4000);
  }, []);

  const notifyCashoutWin = useCallback(
    (betId: string, payout: number, cashoutMult: number, slot: number) => {
      if (shownWinBetIdsRef.current.has(betId)) return;
      shownWinBetIdsRef.current.add(betId);
      soundEngine.playCashout();
      const id = `${Date.now()}-${Math.random()}`;
      setWinToasts((prev) => [
        ...prev,
        { id, payout, multiplier: cashoutMult, slot },
      ]);
      window.setTimeout(() => {
        setWinToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3200);
    },
    []
  );

  const refreshPlayerData = useCallback(async () => {
    try {
      const winsPromise = aviatorApi.getTopWins().catch(() => null);
      const t = tokenRef.current;
      const myPromise = t ? aviatorApi.getMyBets(t).catch(() => null) : Promise.resolve(null);
      const [wins, my] = await Promise.all([winsPromise, myPromise]);
      if (wins) setTopWins(wins);
      if (my) setMyBets(my);
    } catch {
      // ignore transient errors
    }
  }, []);

  // Boot auth / operations session
  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      if (hasOperationsLaunchParams()) {
        const params = new URLSearchParams(window.location.search);
        try {
          const data = await aviatorApi.bootOperations({
            token: params.get('token'),
            partner_code: params.get('partner_code'),
            gid: params.get('gid'),
            game_code: params.get('game_code'),
            username: params.get('username'),
            user_id: params.get('user_id'),
            currency: params.get('currency'),
            lang: params.get('lang'),
            extsess: params.get('extsess'),
            close_url: params.get('close_url'),
          });
          if (!cancelled && data.success && data.session) {
            const s = data.session;
            const closeUrl = isSafeCloseUrl(s.closeUrl) ? s.closeUrl : null;
            setOperationsSession({
              token: params.get('token') || '',
              username: s.username ? String(s.username) : undefined,
              userId: (s.userId as string | number | undefined) ?? undefined,
              partnerCode: s.partnerCode ? String(s.partnerCode) : undefined,
              gid: s.gid ? String(s.gid) : undefined,
              gameCode: s.gameCode ? String(s.gameCode) : undefined,
              currency: s.currency ? String(s.currency) : 'INR',
              lang: s.lang ? String(s.lang) : 'en',
              closeUrl,
              showExitButton: data.ui?.showExitButton !== false,
            });
            setUser({
              id: Number(data.userId ?? s.userId ?? 0),
              username: String(s.username ?? 'Player'),
              balance: Number(data.balance ?? 0),
              currency: s.currency ? String(s.currency) : 'INR',
              lang: s.lang ? String(s.lang) : 'en',
              role: 'player',
            });
            setToken(data.jwt ?? null);
          }
        } catch (err) {
          if (!cancelled) {
            showError(
              err instanceof Error
                ? err.message
                : 'Operations launch session could not be validated'
            );
          }
        }
        return;
      }

      const savedToken = localStorage.getItem('aviator_token');
      const savedUser = localStorage.getItem('aviator_user');
      if (savedToken && savedUser) {
        try {
          const parsed = JSON.parse(savedUser) as AuthUser;
          setToken(savedToken);
          setUser(parsed);
          const balRes = await aviatorApi.getBalance(savedToken);
          if (!cancelled && balRes.balance != null) {
            const updated = { ...parsed, balance: balRes.balance };
            setUser(updated);
            localStorage.setItem('aviator_user', JSON.stringify(updated));
          }
        } catch {
          if (!cancelled) {
            localStorage.removeItem('aviator_token');
            localStorage.removeItem('aviator_user');
            setToken(null);
            setUser(null);
          }
        }
      }
    };

    void boot();
    void aviatorApi
      .getHistory(30)
      .then((list) => {
        if (!cancelled && list.length > 0) setHistory(list.slice().reverse());
      })
      .catch(() => {});
    void aviatorApi
      .getTopWins()
      .then((wins) => {
        if (!cancelled) setTopWins(wins);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [showError]);

  const applyOpsSessionExpired = useCallback(
    (data?: Record<string, unknown> | null) => {
      setActiveBets([]);
      setQueuedBets([]);
      const closeFromEvent = isSafeCloseUrl(data?.closeUrl)
        ? String(data!.closeUrl).trim()
        : null;
      setOperationsSession((prev) => {
        if (!prev) return prev;
        const closeUrl = closeFromEvent || prev.closeUrl || null;
        return {
          ...prev,
          token: '',
          expired: true,
          closeUrl,
          showExitButton: Boolean(closeUrl),
        };
      });
      showError(
        typeof data?.message === 'string'
          ? data.message
          : 'Session expired. Please return to the lobby.'
      );
    },
    [showError]
  );

  const emitPlaceBet = useCallback(
    (slot: 0 | 1, amount: number, autoCashout: number | null) => {
      const sock = socketRef.current;
      if (!sock || !userRef.current) {
        setAuthModalOpen(true);
        return;
      }
      if (opsRef.current?.expired) {
        showError('Session expired. Please return to the lobby.');
        return;
      }

      setBusySlots((prev) => {
        const next: [boolean, boolean] = [...prev] as [boolean, boolean];
        next[slot] = true;
        return next;
      });
      soundEngine.playClick();

      sock.emit(
        'bet:place',
        {
          panelId: slot + 1,
          amount,
          autoCashout,
          opsToken: opsRef.current?.token || null,
        },
        (res: Record<string, unknown> | undefined) => {
          setBusySlots((prev) => {
            const next: [boolean, boolean] = [...prev] as [boolean, boolean];
            next[slot] = false;
            return next;
          });

          if (res?.success) {
            if (res.newBalance != null) {
              const newBal = Number(res.newBalance);
              setUser((prev) => {
                if (!prev) return prev;
                const next = { ...prev, balance: newBal };
                if (!opsRef.current) {
                  localStorage.setItem('aviator_user', JSON.stringify(next));
                }
                return next;
              });
            }
          } else if (res?.sessionExpired) {
            applyOpsSessionExpired(res);
          } else {
            // Operator refusal (400 status:false) — show error, do not mutate round state.
            showError(
              typeof res?.message === 'string'
                ? res.message
                : 'Failed to place bet'
            );
          }
        }
      );
    },
    [applyOpsSessionExpired, showError]
  );

  const handlePlaceBet = useCallback(
    (slot: 0 | 1) => {
      if (!userRef.current) {
        setAuthModalOpen(true);
        return;
      }
      if (opsRef.current?.expired) {
        showError('Session expired. Please return to the lobby.');
        return;
      }
      const ctrl = latestControlsRef.current;
      const amount = ctrl.stakes[slot];
      const autoCashout = ctrl.autoCashoutEnabled[slot]
        ? ctrl.autoCashoutTargets[slot]
        : null;

      if (ctrl.phase !== 'BETTING') {
        soundEngine.playClick();
        setQueuedBets((prev) => [
          ...prev.filter((q) => q.slot !== slot),
          { slot, amount, autoCashoutMultiplier: autoCashout },
        ]);
        return;
      }

      emitPlaceBet(slot, amount, autoCashout);
    },
    [emitPlaceBet, showError]
  );

  const handleCancelBet = useCallback(
    (slot: 0 | 1) => {
      if (queuedBetsRef.current.some((q) => q.slot === slot)) {
        soundEngine.playClick();
        setQueuedBets((prev) => prev.filter((q) => q.slot !== slot));
        return;
      }
      const sock = socketRef.current;
      if (!sock || !userRef.current) return;

      setBusySlots((prev) => {
        const next: [boolean, boolean] = [...prev] as [boolean, boolean];
        next[slot] = true;
        return next;
      });
      soundEngine.playClick();

      sock.emit(
        'bet:cancel',
        {
          panelId: slot + 1,
          opsToken: opsRef.current?.token || null,
        },
        (res: Record<string, unknown> | undefined) => {
          setBusySlots((prev) => {
            const next: [boolean, boolean] = [...prev] as [boolean, boolean];
            next[slot] = false;
            return next;
          });
          if (res?.success) {
            if (res.newBalance != null) {
              const newBal = Number(res.newBalance);
              setUser((prev) => (prev ? { ...prev, balance: newBal } : prev));
            }
          } else if (res?.sessionExpired) {
            applyOpsSessionExpired(res);
          } else if (typeof res?.message === 'string') {
            showError(res.message);
          }
        }
      );
    },
    [applyOpsSessionExpired, showError]
  );

  const handleCashout = useCallback(
    (slot: 0 | 1) => {
      const sock = socketRef.current;
      if (!sock || !userRef.current) return;

      setBusySlots((prev) => {
        const next: [boolean, boolean] = [...prev] as [boolean, boolean];
        next[slot] = true;
        return next;
      });

      sock.emit(
        'bet:cashout',
        { panelId: slot + 1 },
        (res: Record<string, unknown> | undefined) => {
          setBusySlots((prev) => {
            const next: [boolean, boolean] = [...prev] as [boolean, boolean];
            next[slot] = false;
            return next;
          });
          if (res && res.success === false && typeof res.message === 'string') {
            showError(res.message);
          }
        }
      );
    },
    [showError]
  );

  // Socket.IO connection — deferred so React Strict Mode remount does not abort a half-open WS.
  useEffect(() => {
    let s: Socket | null = null;
    const connectTimer = window.setTimeout(() => {
      s = io(SOCKET_SERVER, {
        transports: ['websocket', 'polling'],
        auth: token ? { token } : undefined,
        query: token ? { token } : undefined,
      });
      socketRef.current = s;

      s.on('connect', () => {
        s?.emit('game:init', {});
      });

      s.on('disconnect', () => {
        soundEngine.stopEngineHum();
      });

      s.on('game:snapshot', (data: Record<string, unknown>) => {
        const rId = Number(data.roundNumber ?? 1);
        const nextPhase = mapPhase(data.state);
        const cdSec = Number(data.countdownSeconds ?? 5);
        setRoundId(rId);
        setPhase(nextPhase);
        setMultiplier(Number(data.currentMultiplier ?? 1));
        setCountdownTotalMs(cdSec * 1000);
        setCountdownMs(cdSec * 1000);
        setPaused(Boolean(data.paused));
        if (nextPhase === 'BETTING' && !data.paused) {
          soundEngine.playJetStart();
        } else {
          soundEngine.stopJetStart(0.08);
        }

        if (Array.isArray(data.recentHistory)) {
          setHistory(
            (data.recentHistory as Record<string, unknown>[]).map(mapRawHistoryEntry)
          );
        }
        if (Array.isArray(data.allBets)) {
          setActiveBets(
            (data.allBets as Record<string, unknown>[]).map((b) => mapRawBet(b, rId))
          );
        }
      });

      s.on('round:preparing', (data: Record<string, unknown>) => {
        const rId = Number(data.roundNumber ?? 1);
        const cdSec = Number(data.countdownSeconds ?? 5);
        setRoundId(rId);
        setPhase('BETTING');
        setMultiplier(1.0);
        setCrashPoint(null);
        setElapsedMs(0);
        setCountdownTotalMs(cdSec * 1000);
        setCountdownMs(cdSec * 1000);
        soundEngine.stopEngineHum();
        soundEngine.playJetStart();

        const rawBets = Array.isArray(data.activeBets)
          ? (data.activeBets as Record<string, unknown>[]).map((b) =>
              mapRawBet(b, rId)
            )
          : [];
        setActiveBets(rawBets);

        // Dispatch queued bets & auto-bets for the new round
        const pendingQueue = [...queuedBetsRef.current];
        if (pendingQueue.length > 0) {
          setQueuedBets([]);
          pendingQueue.forEach((q) => {
            lastAutoBetRoundRef.current[q.slot] = rId;
            emitPlaceBet(q.slot, q.amount, q.autoCashoutMultiplier);
          });
        }

        if (userRef.current) {
          ([0, 1] as const).forEach((slot) => {
            const wasQueued = pendingQueue.some((q) => q.slot === slot);
            if (
              !wasQueued &&
              latestControlsRef.current.autoBets[slot] &&
              lastAutoBetRoundRef.current[slot] !== rId
            ) {
              lastAutoBetRoundRef.current[slot] = rId;
              const amt = latestControlsRef.current.stakes[slot];
              const auto = latestControlsRef.current.autoCashoutEnabled[slot]
                ? latestControlsRef.current.autoCashoutTargets[slot]
                : null;
              emitPlaceBet(slot, amt, auto);
            }
          });
        }

        void refreshPlayerData();
      });

      s.on('round:countdown_tick', (data: Record<string, unknown>) => {
        if (data.remainingMs != null) {
          const rem = Number(data.remainingMs);
          setCountdownMs(rem);
          soundEngine.updateBettingSpool(rem);
        }
      });

      s.on('round:started', (data: Record<string, unknown>) => {
        const rId = Number(data.roundNumber ?? roundIdRef.current);
        setRoundId(rId);
        setPhase('FLYING');
        setMultiplier(1.0);
        setElapsedMs(0);
        soundEngine.playTakeoffIgnition();
        soundEngine.updateEngineHum(1.0, true);
        if (Array.isArray(data.activeBets)) {
          setActiveBets(
            (data.activeBets as Record<string, unknown>[]).map((b) => mapRawBet(b, rId))
          );
        }
      });

      s.on('round:tick', (data: Record<string, unknown>) => {
        const mult = Number(data.multiplier ?? 1);
        setMultiplier(mult);
        if (data.elapsedMs != null) setElapsedMs(Number(data.elapsedMs));
        soundEngine.updateEngineHum(mult, true);
      });

      s.on('round:new_bet', (data: Record<string, unknown>) => {
        const raw = data.bet as Record<string, unknown> | undefined;
        if (!raw) return;
        const mapped = mapRawBet(raw, roundIdRef.current);
        setActiveBets((prev) => [
          ...prev.filter((b) => b.betId !== mapped.betId),
          mapped,
        ]);
      });

      s.on('round:bet_cancelled', (data: Record<string, unknown>) => {
        const betId = String(data.betId ?? '');
        const uid = Number(data.userId ?? 0);
        const slot = Number(data.panelId ?? 1) === 2 ? 1 : 0;
        setActiveBets((prev) =>
          prev.filter(
            (b) => b.betId !== betId && !(b.playerId === uid && b.slot === slot)
          )
        );
      });

      s.on('round:cashout', (data: Record<string, unknown>) => {
        const betId = String(data.betId ?? '');
        const uid = Number(data.userId ?? 0);
        const mult = Number(data.multiplier ?? 1);
        const win = Number(data.winAmount ?? 0);

        let cashedSlot = 0;
        setActiveBets((prev) =>
          prev.map((b) => {
            if (b.betId === betId) {
              cashedSlot = b.slot;
              return {
                ...b,
                status: 'CASHED_OUT',
                cashoutMultiplier: mult,
                payout: win,
              };
            }
            return b;
          })
        );

        if (userRef.current && uid === userRef.current.id) {
          notifyCashoutWin(betId, win, mult, cashedSlot);
          void refreshPlayerData();
        }
      });

      s.on('round:crashed', (data: Record<string, unknown>) => {
        const finalMult = Number(data.finalMultiplier ?? 1);
        const rId = Number(data.roundNumber ?? roundIdRef.current);
        setPhase('CRASHED');
        setCrashPoint(finalMult);
        setMultiplier(finalMult);
        soundEngine.playCrash();

        if (Array.isArray(data.allBets)) {
          setActiveBets(
            (data.allBets as Record<string, unknown>[]).map((b) => mapRawBet(b, rId))
          );
        } else {
          setActiveBets((prev) =>
            prev.map((b) => (b.status === 'ACTIVE' ? { ...b, status: 'LOST' } : b))
          );
        }

        const entry = mapRawHistoryEntry({
          roundNumber: rId,
          crashMultiplier: finalMult,
          serverSeed: data.serverSeed,
          clientSeed: data.clientSeed,
          nonce: data.nonce,
          hash: data.hash,
          publicHash: data.publicHash,
          chainHash: data.chainHash,
          prevChainHash: data.prevChainHash,
        });
        setHistory((prev) => [...prev.slice(-34), entry]);
        void refreshPlayerData();
      });

      s.on('round:aborted', (data: Record<string, unknown>) => {
        setPhase('CRASHED');
        setActiveBets([]);
        soundEngine.stopEngineHum();
        const reason = data?.reason ? String(data.reason) : 'Round aborted';
        showError(`${reason} — bets refunded`);
      });

      s.on('round:paused', (data: Record<string, unknown>) => {
        const isPaused = Boolean(data.paused);
        setPaused(isPaused);
        if (isPaused) {
          soundEngine.stopEngineHum();
        }
      });

      s.on('wallet:updated', (data: Record<string, unknown>) => {
        if (data.balance == null) return;
        const newBal = Number(data.balance);
        setUser((prev) => {
          if (!prev) return null;
          const next = { ...prev, balance: newBal };
          if (!opsRef.current) {
            localStorage.setItem('aviator_user', JSON.stringify(next));
          }
          return next;
        });
      });

      s.on('operations:session_expired', (data: Record<string, unknown>) => {
        applyOpsSessionExpired(data);
      });
    }, 0);

    return () => {
      window.clearTimeout(connectTimer);
      soundEngine.stopEngineHum();
      if (s) {
        s.removeAllListeners();
        s.disconnect();
      }
      if (socketRef.current === s) socketRef.current = null;
    };
  }, [token, emitPlaceBet, applyOpsSessionExpired, notifyCashoutWin, refreshPlayerData, showError]);

  const handleLoginSuccess = (loggedUser: AuthUser, userToken: string) => {
    setUser(loggedUser);
    setToken(userToken);
    localStorage.setItem('aviator_token', userToken);
    localStorage.setItem('aviator_user', JSON.stringify(loggedUser));
    void aviatorApi
      .getMyBets(userToken)
      .then(setMyBets)
      .catch(() => {});
  };

  const handleLogout = () => {
    localStorage.removeItem('aviator_token');
    localStorage.removeItem('aviator_user');
    setUser(null);
    setToken(null);
    setMyBets([]);
    setQueuedBets([]);
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    soundEngine.setEnabled(next);
  };

  const handleExit = () => {
    // Ops close_url lobby exit — matches launch playbook exitGame(closeUrl).
    const url = operationsSession?.closeUrl;
    if (!url || !isSafeCloseUrl(url)) {
      window.close();
      return;
    }
    try {
      (window.top || window).location.href = url;
    } catch {
      window.location.href = url;
    }
  };

  const activeCurrency = operationsSession?.currency || user?.currency || 'INR';

  const myActiveSlot0 = user
    ? activeBets.find((b) => b.playerId === user.id && b.slot === 0)
    : undefined;
  const myActiveSlot1 = user
    ? activeBets.find((b) => b.playerId === user.id && b.slot === 1)
    : undefined;
  const myQueuedSlot0 = queuedBets.find((b) => b.slot === 0);
  const myQueuedSlot1 = queuedBets.find((b) => b.slot === 1);

  const multiplierTextColor =
    phase === 'CRASHED'
      ? 'text-rose-500 drop-shadow-[0_0_24px_rgba(244,63,94,0.65)]'
      : multiplier >= 10
      ? 'text-amber-400 drop-shadow-[0_0_24px_rgba(245,158,11,0.6)]'
      : multiplier >= 5
      ? 'text-pink-400 drop-shadow-[0_0_24px_rgba(236,72,153,0.55)]'
      : multiplier >= 2
      ? 'text-purple-400 drop-shadow-[0_0_24px_rgba(168,85,247,0.55)]'
      : 'text-white drop-shadow-[0_0_20px_rgba(56,189,248,0.45)]';

  const countdownProgress = Math.min(
    100,
    Math.max(0, (countdownMs / Math.max(1000, countdownTotalMs)) * 100)
  );

  // Display most recent rounds first in the top ribbon
  const displayHistory = [...history].reverse();

  return (
    <div className="flex min-h-screen flex-col bg-[#070B14] text-slate-100 lg:h-screen lg:overflow-hidden">
      <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-1.5 p-1.5 sm:gap-2 sm:p-2.5 lg:min-h-0">
        <TopHeader
          user={user}
          soundEnabled={soundEnabled}
          currency={activeCurrency}
          isOperationsMode={Boolean(operationsSession)}
          showExit={Boolean(operationsSession?.showExitButton)}
          onExit={handleExit}
          onToggleSound={handleToggleSound}
          onOpenAuth={() => setAuthModalOpen(true)}
          onLogout={handleLogout}
        />

        {errorBanner && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-center text-xs font-semibold text-rose-200">
            {errorBanner}
          </div>
        )}

        {/* Main Cockpit Stage: Fullscreen Floating HUD on Desktop; Vertical Stack on Mobile */}
        <div className="relative flex flex-1 flex-col gap-2 lg:min-h-0">
          {/* 3D Flight Stage (Full-bleed on desktop; top enlarged screen on mobile) */}
          <div className="relative h-[50vh] min-h-[340px] w-full overflow-hidden rounded-2xl border border-sky-400/25 shadow-2xl sm:h-[54vh] lg:h-full">
            <AviatorCanvas3D
              phase={phase}
              multiplier={multiplier}
              countdownMs={countdownMs}
              elapsedMs={elapsedMs}
              crashPoint={crashPoint}
            />

            {/* Top History Strip (top-left on mobile away from hamburger menu; top-right on desktop) */}
            <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-30 flex justify-start sm:inset-x-3 sm:top-3 lg:left-[372px] lg:right-3 lg:justify-end xl:left-[404px]">
              <MultiplierHistoryBar history={displayHistory} />
            </div>

            {/* Top-left Paused Indicator */}
            {paused && (
              <div className="pointer-events-none absolute left-2.5 top-12 z-20 rounded-xl border border-amber-500/40 bg-slate-950/75 px-2.5 py-1 text-[10px] font-bold text-amber-300 backdrop-blur-md sm:left-3 sm:top-14 lg:left-[372px] xl:left-[404px]">
                PAUSED
              </div>
            )}

            {/* Top-right Cashout Win Toasts */}
            <div className="pointer-events-none absolute right-2.5 top-12 z-20 flex flex-col items-end gap-2 sm:right-3 sm:top-14">
              {winToasts.map((toast) => (
                <div
                  key={toast.id}
                  className="hud-chamfer-sm border border-emerald-400/50 bg-emerald-950/85 px-3 py-1.5 text-right shadow-lg backdrop-blur-md sm:px-4 sm:py-2"
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    Bet {toast.slot + 1} Cashed Out @ {toast.multiplier.toFixed(2)}x
                  </div>
                  <div className="font-mono-num text-base font-black text-emerald-400 sm:text-lg">
                    +{formatMoney(toast.payout, activeCurrency)}
                  </div>
                </div>
              ))}
            </div>

            {/* Hexagonal Chamfered Preparing Takeoff Banner (Matches Reference Image) */}
            {phase === 'BETTING' && !paused && (
              <div className="pointer-events-none absolute left-1/2 top-13 z-10 w-[88%] max-w-[440px] -translate-x-1/2 drop-shadow-[0_6px_20px_rgba(2,6,23,0.85)] sm:top-14 lg:left-[calc(50%+175px)]">
                <div className="hud-chamfer-hex bg-gradient-to-r from-sky-400/80 via-slate-400/45 to-sky-400/80 p-[1.5px]">
                  <div className="hud-chamfer-hex hud-core-dark flex items-center gap-2.5 px-4 py-2 backdrop-blur-md sm:gap-3 sm:px-6 sm:py-2.5">
                    <svg
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      className="h-4 w-4 shrink-0 text-cyan-300 drop-shadow-[0_0_8px_rgba(34,211,238,0.8)] sm:h-5 sm:w-5"
                      aria-hidden="true"
                    >
                      <path d="M21.5 2.5L13.2 7.2L6.8 5.2L5 7L10.2 10.6L6.6 14.2L3.5 13.7L2 15.2L6.1 17.9L8.8 22L10.3 20.5L9.8 17.4L13.4 13.8L17 19L18.8 17.2L16.8 10.8L21.5 2.5Z" />
                    </svg>
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-slate-100 sm:text-xs">
                        Preparing Takeoff
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-sky-400 via-cyan-300 to-sky-500 shadow-[0_0_10px_rgba(34,211,238,0.75)] transition-all duration-75"
                          style={{ width: `${countdownProgress}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 text-slate-200">
                      <Clock className="h-3.5 w-3.5 text-cyan-300 sm:h-4 sm:w-4" />
                      <span className="font-mono-num text-xs font-black text-white sm:text-base">
                        {(countdownMs / 1000).toFixed(1)}s
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Center Flight Multiplier / Crash Alert */}
            <div className="pointer-events-none absolute inset-x-0 top-14 z-10 flex flex-col items-center px-4 text-center sm:top-16 lg:left-[340px]">
              {phase === 'FLYING' && (
                <div className="select-none">
                  <div
                    className={`font-mono-num text-4xl font-black tracking-tight sm:text-6xl ${multiplierTextColor}`}
                  >
                    {multiplier.toFixed(2)}x
                  </div>
                </div>
              )}

              {phase === 'CRASHED' && (
                <div className="hud-chamfer border border-rose-500/60 bg-rose-950/75 px-6 py-3 shadow-2xl backdrop-blur-md sm:px-7 sm:py-4">
                  <div className="text-xs font-extrabold uppercase tracking-[0.22em] text-rose-300 sm:text-sm">
                    Crashed!
                  </div>
                  <div
                    className={`font-mono-num mt-1 text-4xl font-black sm:text-6xl ${multiplierTextColor}`}
                  >
                    {(crashPoint ?? multiplier).toFixed(2)}x
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Left HUD Column: Mobile puts Bet 1+2 above Live Bets (flex-col-reverse); Desktop keeps Live Bets above Bet 1+2 (lg:flex-col) */}
          <div className="flex flex-col-reverse gap-2 lg:pointer-events-auto lg:absolute lg:inset-y-2.5 lg:left-3 lg:z-20 lg:w-[348px] lg:flex-col xl:inset-y-3 xl:left-4 xl:w-[376px]">
            <LiveBetsFeed
              activeBets={activeBets}
              myBets={myBets}
              topWins={topWins}
              currentPlayerId={user?.id ?? null}
              currency={activeCurrency}
            />

            <div className="grid shrink-0 grid-cols-2 items-start gap-1.5 sm:gap-2 lg:flex lg:flex-col lg:items-stretch lg:gap-2">
              <BetControlPanel
                slot={0}
                phase={phase}
                multiplier={multiplier}
                balance={user?.balance ?? 0}
                isLoggedIn={Boolean(user)}
                currency={activeCurrency}
                activeBet={myActiveSlot0}
                queuedBet={myQueuedSlot0}
                stake={stakes[0]}
                onStakeChange={(v) => setStakes([v, stakes[1]])}
                autoBet={autoBets[0]}
                onAutoBetChange={(v) => setAutoBets([v, autoBets[1]])}
                autoCashoutEnabled={autoCashoutEnabled[0]}
                onAutoCashoutEnabledChange={(v) =>
                  setAutoCashoutEnabled([v, autoCashoutEnabled[1]])
                }
                autoCashoutTarget={autoCashoutTargets[0]}
                onAutoCashoutTargetChange={(v) =>
                  setAutoCashoutTargets([v, autoCashoutTargets[1]])
                }
                onPlaceBet={() => handlePlaceBet(0)}
                onCancelBet={() => handleCancelBet(0)}
                onCashout={() => handleCashout(0)}
                busy={busySlots[0]}
              />

              <BetControlPanel
                slot={1}
                phase={phase}
                multiplier={multiplier}
                balance={user?.balance ?? 0}
                isLoggedIn={Boolean(user)}
                currency={activeCurrency}
                activeBet={myActiveSlot1}
                queuedBet={myQueuedSlot1}
                stake={stakes[1]}
                onStakeChange={(v) => setStakes([stakes[0], v])}
                autoBet={autoBets[1]}
                onAutoBetChange={(v) => setAutoBets([autoBets[0], v])}
                autoCashoutEnabled={autoCashoutEnabled[1]}
                onAutoCashoutEnabledChange={(v) =>
                  setAutoCashoutEnabled([autoCashoutEnabled[0], v])
                }
                autoCashoutTarget={autoCashoutTargets[1]}
                onAutoCashoutTargetChange={(v) =>
                  setAutoCashoutTargets([autoCashoutTargets[0], v])
                }
                onPlaceBet={() => handlePlaceBet(1)}
                onCancelBet={() => handleCancelBet(1)}
                onCashout={() => handleCashout(1)}
                busy={busySlots[1]}
              />
            </div>
          </div>
        </div>
      </div>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onLoginSuccess={handleLoginSuccess}
      />
    </div>
  );
}

export default App;
