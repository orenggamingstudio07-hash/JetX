package com.bulletrani.engine;

import com.bulletrani.fair.ProvablyFair;
import com.bulletrani.operations.OperationsLaunchService;
import com.bulletrani.provider.ProviderWalletService;
import com.bulletrani.store.DataStore;
import com.bulletrani.store.Models.Bet;
import com.bulletrani.store.Models.GameRound;
import com.bulletrani.store.Models.User;
import jakarta.annotation.PreDestroy;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import java.util.*;
import java.util.concurrent.*;

@Component
public class CrashEngine {
  private final DataStore db;
  private final GameBroadcaster bus;
  private final ProviderWalletService provider;
  private final OperationsLaunchService operations;

  private volatile String state = "WAITING";
  private volatile double currentMultiplier = 1.00;
  private volatile boolean paused = false;
  private Long pauseStartedAt;
  private boolean awaitingResume = false;
  private Double nextCrashOverride;
  private Double currentCrashOverride;
  /** Provably-fair crash for the round (used whenever real players bet). */
  private double fairCrashMultiplier = 1.00;
  /** True when admin set next-crash for this round. */
  private boolean adminForcedCrash = false;
  /** Tracks consecutive bots-only rounds crashing below 2.00x so demo rounds avoid long cold streaks. */
  private int botsSub2Streak = 0;
  private volatile String activeCrashAlgorithm = "risk_capped";
  private volatile double roundPayoutBudget = Double.MAX_VALUE;
  private double historicalReserveSeed = 0.0;
  private double sessionRealVolume = 0.0;
  private double sessionRealPayout = 0.0;
  private double roundSettledRealWin = 0.0;
  private double countdownSeconds = 10;
  private long roundStartTime;
  private String chainTip = "GENESIS";

  private CurrentRound currentRound;
  private final Map<String, ActiveBet> activeBets = new ConcurrentHashMap<>();
  private final List<Map<String, Object>> recentHistory = new CopyOnWriteArrayList<>();

  private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
    Thread t = new Thread(r, "crash-engine");
    t.setDaemon(true);
    return t;
  });
  private ScheduledFuture<?> countdownFuture;
  private ScheduledFuture<?> tickFuture;

  private record Bot(long id, String username, String avatar) {}
  private final List<Bot> bots = List.of(
      new Bot(-1, "AeroKing", "✈️"), new Bot(-2, "RedRocket", "🚀"),
      new Bot(-3, "SkyHigh_99", "🦅"), new Bot(-4, "ViperPilot", "⚡"),
      new Bot(-5, "LuckyStrike", "🎯"), new Bot(-6, "CloudSurfer", "☁️"),
      new Bot(-7, "AltitudeAce", "🛩️"), new Bot(-8, "JetStreamer", "💨")
  );

  public static class CurrentRound {
    public long id;
    public long roundNumber;
    public String serverSeed;
    public String clientSeed;
    public long nonce;
    public String hash;
    public String publicHash;
    public String prevChainHash;
    public String chainHash;
    public double crashMultiplier;
    public double houseEdge;
  }

  private volatile boolean shuttingDown = false;

  public CrashEngine(DataStore db, GameBroadcaster bus, ProviderWalletService provider,
                     OperationsLaunchService operations) {
    this.db = db;
    this.bus = bus;
    this.provider = provider;
    this.operations = operations;
  }

  @EventListener(ApplicationReadyEvent.class)
  public void start() {
    chainTip = db.lastChainHash();
    double hEdge = Math.max(0.0, Math.min(db.getSettingDouble("house_edge", 3.0), 50.0)) / 100.0;
    historicalReserveSeed = Math.max(0.0, db.sumVolumeReal() * (1.0 - hEdge) - db.sumPayoutsReal());
    for (GameRound r : db.recentCompleted(35)) {
      recentHistory.add(0, roundHistoryMap(r));
    }
    prepareNewRound();
  }

  @PreDestroy
  public void shutdown() {
    shuttingDown = true;
    if (("WAITING".equals(state) || "FLYING".equals(state)) && hasRealPlayerBets()) {
      abortCurrentRound("Server shutdown");
    }
    cancelTimers();
    scheduler.shutdownNow();
  }

  private Map<String, Object> roundHistoryMap(GameRound r) {
    Map<String, Object> m = new LinkedHashMap<>();
    m.put("roundNumber", r.roundNumber);
    m.put("crashMultiplier", r.crashMultiplier);
    m.put("serverSeed", r.serverSeed);
    m.put("clientSeed", r.clientSeed);
    m.put("nonce", r.nonce);
    m.put("hash", r.hash);
    m.put("publicHash", r.seedHash);
    m.put("seed_hash", r.seedHash);
    m.put("chain_hash", r.chainHash);
    return m;
  }

  public synchronized void prepareNewRound() {
    if (paused) {
      state = "WAITING";
      awaitingResume = true;
      bus.emitToAdmins("admin:engine", getAdminEngineState());
      return;
    }
    awaitingResume = false;
    state = "WAITING";
    activeBets.clear();
    currentMultiplier = 1.00;
    currentCrashOverride = null;
    adminForcedCrash = false;
    roundSettledRealWin = 0.0;
    roundPayoutBudget = Double.MAX_VALUE;

    long roundNumber = db.maxRoundNumber() + 1;
    String serverSeed = ProvablyFair.generateServerSeed();
    String clientSeed = "0000000000000000000" + ThreadLocalRandom.current().nextLong(9999999999L);
    long nonce = roundNumber;
    double houseEdge = db.getSettingDouble("house_edge", 3.0);
    Map<String, Object> calc = ProvablyFair.calculateMultiplier(serverSeed, clientSeed, houseEdge, nonce);
    double crashMultiplier = ((Number) calc.get("multiplier")).doubleValue();
    String hash = (String) calc.get("hash");
    fairCrashMultiplier = crashMultiplier;

    if (nextCrashOverride != null) {
      crashMultiplier = nextCrashOverride;
      currentCrashOverride = crashMultiplier;
      adminForcedCrash = true;
      nextCrashOverride = null;
    }

    String publicHash = ProvablyFair.hashSeed(serverSeed);
    String prevChainHash = chainTip == null ? "GENESIS" : chainTip;
    String chainHash = ProvablyFair.chainHash(prevChainHash, publicHash, nonce);

    GameRound saved = db.insertRound(roundNumber, serverSeed, clientSeed, hash, publicHash, nonce, chainHash, crashMultiplier);
    CurrentRound cr = new CurrentRound();
    cr.id = saved.id;
    cr.roundNumber = roundNumber;
    cr.serverSeed = serverSeed;
    cr.clientSeed = clientSeed;
    cr.nonce = nonce;
    cr.hash = hash;
    cr.publicHash = publicHash;
    cr.prevChainHash = prevChainHash;
    cr.chainHash = chainHash;
    cr.crashMultiplier = crashMultiplier;
    cr.houseEdge = houseEdge;
    currentRound = cr;

    countdownSeconds = db.getSettingDouble("countdown_seconds", 10.0);
    seedBotBets();

    Map<String, Object> prep = new LinkedHashMap<>();
    prep.put("roundNumber", cr.roundNumber);
    prep.put("countdownSeconds", countdownSeconds);
    prep.put("publicHash", cr.publicHash);
    prep.put("nonce", cr.nonce);
    prep.put("chainHash", cr.chainHash);
    prep.put("activeBets", getAllBetsArray());
    bus.emit("round:preparing", prep);
    bus.emitToAdmins("admin:engine", getAdminEngineState());
    startCountdown((long) (countdownSeconds * 1000));
  }

  private void startCountdown(long remainingMs) {
    cancelCountdown();
    final long totalMs = Math.max(remainingMs, (long) (countdownSeconds * 1000));
    final long[] left = { remainingMs };
    countdownFuture = scheduler.scheduleAtFixedRate(() -> {
      if (paused) return;
      left[0] -= 100;
      Map<String, Object> tick = new LinkedHashMap<>();
      tick.put("remainingMs", Math.max(0, left[0]));
      tick.put("progress", String.format(Locale.US, "%.3f", Math.max(0, left[0] / (double) totalMs)));
      bus.emit("round:countdown_tick", tick);
      if (left[0] <= 0) {
        cancelCountdown();
        launchFlight();
      }
    }, 0, 100, TimeUnit.MILLISECONDS);
  }

  private void seedBotBets() {
    int n = 3 + ThreadLocalRandom.current().nextInt(4);
    List<Bot> shuffled = new ArrayList<>(bots);
    Collections.shuffle(shuffled);
    double[] amounts = {50, 100, 200, 500, 1000, 2500};
    for (int i = 0; i < n; i++) {
      Bot bot = shuffled.get(i);
      ActiveBet b = new ActiveBet();
      b.id = "bot_" + bot.id + "_" + System.currentTimeMillis();
      b.userId = bot.id;
      b.username = bot.username;
      b.avatar = bot.avatar;
      b.panelId = 1;
      b.betAmount = amounts[ThreadLocalRandom.current().nextInt(amounts.length)];
      b.status = "active";
      b.autoCashout = DataStore.round2(1.2 + ThreadLocalRandom.current().nextDouble() * 4.5);
      b.isBot = true;
      b.winAmount = 0;
      activeBets.put(String.valueOf(b.id), b);
    }
  }

  public synchronized void launchFlight() {
    if (paused || currentRound == null) return;
    state = "FLYING";
    roundStartTime = System.currentTimeMillis();
    currentMultiplier = 1.00;
    // Real bets → provably-fair calc; bots-only → entertainment crash
    resolveCrashTargetAtLaunch();
    db.setRoundInProgress(currentRound.id);

    Map<String, Object> started = new LinkedHashMap<>();
    started.put("roundNumber", currentRound.roundNumber);
    started.put("activeBets", getAllBetsArray());
    bus.emit("round:started", started);
    bus.emitToAdmins("admin:engine", getAdminEngineState());

    cancelTick();
    tickFuture = scheduler.scheduleAtFixedRate(() -> {
      try {
        if (paused) return;
        long elapsed = System.currentTimeMillis() - roundStartTime;
        double elapsedSec = elapsed / 1000.0;
        double calculated = 1.00 + (Math.exp(0.065 * elapsedSec) - 1) + (0.015 * elapsedSec * elapsedSec);
        currentMultiplier = DataStore.round2(calculated);
        Double target = getCrashTarget();
        if (target != null && currentMultiplier >= target) {
          cancelTick();
          crashFlight(target);
          return;
        }
        // Live pool exposure risk cap (when risk_capped is active & no admin override):
        if (!adminForcedCrash && "risk_capped".equalsIgnoreCase(activeCrashAlgorithm)
            && roundPayoutBudget < Double.MAX_VALUE && currentMultiplier >= 1.01) {
          double activeReal = activeRealStakeInRound();
          if (activeReal > 0 && roundSettledRealWin + activeReal * currentMultiplier >= roundPayoutBudget) {
            double riskCrashAt = DataStore.round2(Math.max(1.00, currentMultiplier));
            cancelTick();
            crashFlight(riskCrashAt);
            return;
          }
        }
        processAutoCashouts(currentMultiplier);
        Map<String, Object> tick = new LinkedHashMap<>();
        tick.put("multiplier", currentMultiplier);
        tick.put("elapsedMs", elapsed);
        bus.emit("round:tick", tick);
      } catch (Throwable t) {
        abortCurrentRound("Engine error");
      }
    }, 0, 35, TimeUnit.MILLISECONDS);
  }

  private boolean hasRealPlayerBets() {
    for (ActiveBet b : activeBets.values()) {
      if (!b.isBot && "active".equals(b.status)) return true;
    }
    return false;
  }

  /**
   * Resolves the round crash target at takeoff.
   * - Admin overrides always win.
   * - "risk_capped" (default): balances player psychology/takeoff pacing with dynamic
   *   pool-exposure risk budgeting tied to house_edge, accumulated reserve & active stakes.
   * - "provably_fair": uses strict HMAC-SHA256 ProvablyFair curve on real-bet rounds.
   */
  private void resolveCrashTargetAtLaunch() {
    if (currentRound == null) return;
    if (adminForcedCrash) return;

    double houseEdgePct = db.getSettingDouble("house_edge", 3.0);
    double houseEdge = Math.max(0.0, Math.min(houseEdgePct, 50.0)) / 100.0;
    currentRound.houseEdge = houseEdgePct;
    Map<String, Object> calc = ProvablyFair.calculateMultiplier(
        currentRound.serverSeed, currentRound.clientSeed, houseEdgePct, currentRound.nonce);
    fairCrashMultiplier = ((Number) calc.get("multiplier")).doubleValue();

    double maxCrash = db.getSettingDouble("max_crash_multiplier", 20.0);
    if (maxCrash < 1.0) maxCrash = 1.0;
    double cappedFair = DataStore.round2(Math.min(fairCrashMultiplier, maxCrash));

    String cfgAlg = db.getSetting("crash_algorithm", "risk_capped");
    activeCrashAlgorithm = (cfgAlg == null || cfgAlg.isBlank()) ? "risk_capped" : cfgAlg.trim();

    boolean realPlayers = hasRealPlayerBets();
    if (realPlayers && "provably_fair".equalsIgnoreCase(activeCrashAlgorithm)) {
      botsSub2Streak = 0;
      roundPayoutBudget = Double.MAX_VALUE;
      currentCrashOverride = null;
      currentRound.crashMultiplier = cappedFair;
      db.updateRoundCrashMultiplier(currentRound.id, cappedFair);
      return;
    }

    // Balanced JetX flight curve (~64% >= 2.00x, <= 2 consecutive sub-2x rounds, rare 1.00x instant buzzkills)
    double target = sampleBalancedTarget(maxCrash);
    if (realPlayers) {
      double maxPayout = db.getSettingDouble("max_payout", 1000000.0);
      if (maxPayout <= 0) maxPayout = 1000000.0;
      double baseReserve = Math.max(0.0, db.getSettingDouble("risk_pool_reserve", 1500.0));
      double exposureShare = Math.max(0.05, Math.min(1.0, db.getSettingDouble("risk_exposure_share", 0.5)));
      double accumulatedReserve = Math.max(
          0.0,
          historicalReserveSeed + sessionRealVolume * (1.0 - houseEdge) - sessionRealPayout
      );
      double totalReserve = baseReserve + accumulatedReserve;
      double activePool = activeRealStakeInRound();
      roundPayoutBudget = Math.min(maxPayout, activePool * (1.0 - houseEdge) + totalReserve * exposureShare);
      // Immediate safeguard only if the active pool already leaves zero headroom above 1.01x
      if (activePool > 0 && activePool * 1.01 >= roundPayoutBudget) {
        target = 1.00;
      }
      botsSub2Streak = 0;
    } else {
      roundPayoutBudget = Double.MAX_VALUE;
      botsSub2Streak = target < 2.00 ? botsSub2Streak + 1 : 0;
    }

    target = DataStore.round2(Math.max(1.00, Math.min(target, maxCrash)));
    currentRound.crashMultiplier = target;
    currentCrashOverride = target;
    db.updateRoundCrashMultiplier(currentRound.id, target);
  }

  private double sampleBalancedTarget(double maxCrash) {
    ThreadLocalRandom rng = ThreadLocalRandom.current();
    double roll = rng.nextDouble();
    boolean forceAboveTwo = botsSub2Streak >= 2;
    double target;
    if (!forceAboveTwo && roll < 0.015) {
      target = 1.00;
    } else if (!forceAboveTwo && roll < 0.36) {
      double t = rng.nextDouble();
      target = 1.12 + Math.pow(t, 0.72) * 0.86; // 1.12x .. 1.98x
    } else {
      double highRoll = forceAboveTwo ? rng.nextDouble() : (roll - 0.36) / 0.64;
      if (highRoll < 0.65) {
        target = 2.00 + Math.pow(rng.nextDouble(), 1.15) * 2.80; // 2.00x .. 4.80x
      } else if (highRoll < 0.89) {
        target = 4.80 + Math.pow(rng.nextDouble(), 1.2) * Math.max(0.5, Math.min(maxCrash, 11.0) - 4.80);
      } else {
        double topFloor = Math.min(maxCrash, 11.0);
        target = topFloor + Math.pow(rng.nextDouble(), 1.35) * Math.max(0.0, maxCrash - topFloor);
      }
    }
    return target;
  }

  private double activeRealStakeInRound() {
    double sum = 0;
    for (ActiveBet b : activeBets.values()) {
      if (!b.isBot && "active".equals(b.status)) sum += b.betAmount;
    }
    return sum;
  }

  private double realStakeInRound() {
    double sum = 0;
    for (ActiveBet b : activeBets.values()) {
      if (!b.isBot && !"cancelled".equals(b.status)) sum += b.betAmount;
    }
    return sum;
  }

  private void processAutoCashouts(double mult) {
    Double crashTarget = getCrashTarget();
    for (Map.Entry<String, ActiveBet> e : activeBets.entrySet()) {
      ActiveBet bet = e.getValue();
      if (!"active".equals(bet.status) || bet.autoCashout == null || crashTarget == null) continue;
      if (bet.autoCashout >= crashTarget) continue;
      if (mult >= bet.autoCashout) cashoutBet(e.getKey(), bet.autoCashout, true);
    }
  }

  public synchronized Map<String, Object> cashoutBet(String betKey, Double forcedMultiplier, boolean isAuto) {
    ActiveBet bet = activeBets.get(betKey);
    Map<String, Object> fail = new LinkedHashMap<>();
    if (bet == null || !"active".equals(bet.status)) {
      fail.put("success", false); fail.put("message", "Bet is not active or already cashed out");
      return fail;
    }
    if (!"FLYING".equals(state)) {
      fail.put("success", false); fail.put("message", "Cannot cashout outside flying phase");
      return fail;
    }
    Double crashTarget = getCrashTarget();
    if (crashTarget == null) {
      fail.put("success", false); fail.put("message", "No active crash target");
      return fail;
    }
    double cashoutMultiplier = forcedMultiplier != null ? forcedMultiplier : currentMultiplier;
    cashoutMultiplier = Math.min(cashoutMultiplier, currentMultiplier);
    cashoutMultiplier = DataStore.round2(cashoutMultiplier);
    if (cashoutMultiplier >= crashTarget) {
      fail.put("success", false); fail.put("message", "Cashout rejected — at or past crash point");
      return fail;
    }
    double maxAllowed = DataStore.round2(crashTarget - 0.01);
    if (cashoutMultiplier > maxAllowed) cashoutMultiplier = maxAllowed;
    if (cashoutMultiplier >= crashTarget || cashoutMultiplier > currentMultiplier) {
      fail.put("success", false); fail.put("message", "Cashout rejected by server validation");
      return fail;
    }

    double maxPayout = db.getSettingDouble("max_payout", 1000000);
    double winAmount = DataStore.round2(bet.betAmount * cashoutMultiplier);
    if (winAmount > maxPayout) winAmount = maxPayout;

    // Never reveal cashout outcome until Operations credit-transfer (2052) returns status: true.
    Double authoritativeBalance = null;
    if (bet.opsToken != null && !bet.opsToken.isBlank()) {
      if (isAuto && bet.lastCashoutErrorAt > 0 && System.currentTimeMillis() - bet.lastCashoutErrorAt < 1500) {
        fail.put("success", false); fail.put("message", "Operations cashout retry pending");
        return fail;
      }
      String roundId = "rnd" + currentRound.roundNumber;
      if (bet.pendingWinTranId == null || bet.pendingWinTranId.isBlank()) {
        bet.pendingWinTranId = OperationsLaunchService.newTranId(bet.opsGid, roundId, bet.panelId, "win");
      }
      Map<String, Object> credit = operations.creditTransfer2052(
          bet.opsToken, bet.opsPartnerCode, bet.opsUserId, bet.opsGid,
          0.0, winAmount, "spin", 1, roundId, bet.pendingWinTranId);
      if (!Boolean.TRUE.equals(credit.get("success"))) {
        bet.lastCashoutErrorAt = System.currentTimeMillis();
        fail.put("success", false);
        fail.put("message", String.valueOf(credit.getOrDefault("message", "Operations credit-transfer failed")));
        emitSessionExpiredIfNeeded(bet.userId, bet.opsToken, credit, fail);
        return fail;
      }
      Object bal = credit.get("balance");
      if (bal instanceof Number n) authoritativeBalance = n.doubleValue();
    }

    bet.status = "cashed_out";
    bet.cashoutMultiplier = cashoutMultiplier;
    bet.winAmount = winAmount;
    if (!bet.isBot) {
      roundSettledRealWin += winAmount;
      sessionRealPayout += winAmount;
    }

    if (authoritativeBalance != null) {
      if (bet.id instanceof Number) {
        db.cashoutBetDb(((Number) bet.id).longValue(), cashoutMultiplier, winAmount);
      }
      bus.emitToUser(bet.userId, "wallet:updated", Map.of("balance", authoritativeBalance));
    } else if (!bet.isBot && bet.id instanceof Number) {
      db.cashoutBetDb(((Number) bet.id).longValue(), cashoutMultiplier, winAmount);
      settleWin(bet, winAmount, cashoutMultiplier);
    }

    Map<String, Object> evt = new LinkedHashMap<>();
    evt.put("betId", bet.id);
    evt.put("userId", bet.userId);
    evt.put("username", bet.username);
    evt.put("betAmount", bet.betAmount);
    evt.put("multiplier", cashoutMultiplier);
    evt.put("winAmount", winAmount);
    evt.put("isAuto", isAuto);
    bus.emit("round:cashout", evt);

    Map<String, Object> ok = new LinkedHashMap<>();
    ok.put("success", true);
    ok.put("multiplier", cashoutMultiplier);
    ok.put("winAmount", winAmount);
    if (authoritativeBalance != null) ok.put("newBalance", authoritativeBalance);
    return ok;
  }

  public synchronized Map<String, Object> cashoutBet(String betKey) {
    return cashoutBet(betKey, null, false);
  }

  public synchronized void crashFlight(double finalMultiplier) {
    state = "CRASHED";
    currentMultiplier = finalMultiplier;
    for (ActiveBet bet : activeBets.values()) {
      if ("active".equals(bet.status)) {
        bet.status = "lost";
        if (!bet.isBot && bet.id instanceof Number) {
          db.markBet(((Number) bet.id).longValue(), "lost");
        }
      }
    }
    if (currentRound != null) {
      db.completeRound(currentRound.id, finalMultiplier);
      chainTip = currentRound.chainHash;

      Map<String, Object> roundResult = new LinkedHashMap<>();
      roundResult.put("roundNumber", currentRound.roundNumber);
      roundResult.put("crashMultiplier", finalMultiplier);
      roundResult.put("serverSeed", currentRound.serverSeed);
      roundResult.put("clientSeed", currentRound.clientSeed);
      roundResult.put("nonce", currentRound.nonce);
      roundResult.put("hash", currentRound.hash);
      roundResult.put("publicHash", currentRound.publicHash);
      roundResult.put("seed_hash", currentRound.publicHash);
      roundResult.put("chain_hash", currentRound.chainHash);
      roundResult.put("prev_chain_hash", currentRound.prevChainHash);
      recentHistory.add(roundResult);
      while (recentHistory.size() > 50) recentHistory.remove(0);

      Map<String, Object> crashed = new LinkedHashMap<>();
      crashed.put("roundNumber", currentRound.roundNumber);
      crashed.put("finalMultiplier", finalMultiplier);
      crashed.put("serverSeed", currentRound.serverSeed);
      crashed.put("clientSeed", currentRound.clientSeed);
      crashed.put("nonce", currentRound.nonce);
      crashed.put("hash", currentRound.hash);
      crashed.put("publicHash", currentRound.publicHash);
      crashed.put("chainHash", currentRound.chainHash);
      crashed.put("prevChainHash", currentRound.prevChainHash);
      crashed.put("allBets", getAllBetsArray());
      bus.emit("round:crashed", crashed);
    }
    scheduler.schedule(this::prepareNewRound, 3500, TimeUnit.MILLISECONDS);
  }

  public synchronized Map<String, Object> placeBet(long userId, int panelId, double amount, Double autoCashout) {
    return placeBet(userId, panelId, amount, autoCashout, null, null);
  }

  public synchronized Map<String, Object> placeBet(long userId, int panelId, double amount, Double autoCashout, String sessionToken) {
    return placeBet(userId, panelId, amount, autoCashout, sessionToken, null);
  }

  public synchronized Map<String, Object> placeBet(long userId, int panelId, double amount, Double autoCashout,
                                                   String sessionToken, String opsToken) {
    Map<String, Object> fail = new LinkedHashMap<>();
    if (paused) { fail.put("success", false); fail.put("message", "Game is paused by admin"); return fail; }
    if (!"WAITING".equals(state)) { fail.put("success", false); fail.put("message", "Bets are only accepted during countdown"); return fail; }
    double minBet = db.getSettingDouble("min_bet", 10);
    double maxBet = db.getSettingDouble("max_bet", 10000);
    if (Double.isNaN(amount) || amount < minBet || amount > maxBet) {
      fail.put("success", false); fail.put("message", "Bet must be between ₹" + minBet + " and ₹" + maxBet); return fail;
    }
    double maxRoundStake = db.getSettingDouble("max_round_stake", 0);
    if (maxRoundStake > 0 && realStakeInRound() + amount > maxRoundStake) {
      fail.put("success", false);
      fail.put("message", "Round stake limit reached — try the next round");
      return fail;
    }
    String key = userId + "_" + panelId;
    if (activeBets.containsKey(key)) {
      fail.put("success", false); fail.put("message", "You already have an active bet on this panel"); return fail;
    }
    User user = db.findById(userId);
    if (user == null) { fail.put("success", false); fail.put("message", "User not found"); return fail; }
    if (user.isBanned != 0) { fail.put("success", false); fail.put("message", "Account suspended"); return fail; }

    boolean hasOpsToken = opsToken != null && !opsToken.isBlank();
    Map<String, Object> opsSession = hasOpsToken ? operations.getSessionByToken(opsToken) : null;
    if (hasOpsToken) {
      if (!operations.isWalletReady() || opsSession == null) {
        fail.put("success", false); fail.put("message", "Operations session invalid or expired"); return fail;
      }
      Object boundUserId = opsSession.get("localUserId");
      if (!(boundUserId instanceof Number n) || n.longValue() != userId) {
        fail.put("success", false); fail.put("message", "Operations session user mismatch"); return fail;
      }
    }

    boolean useOperations = opsSession != null;
    boolean useProvider = !useOperations && provider.isEnabled() && sessionToken != null && !sessionToken.isBlank();
    String debitTxId = null;
    Double authoritativeBalance = null;
    String opsPartnerCode = null;
    String opsUserId = null;
    String opsGid = null;
    String opsGameCode = null;
    String displayUsername = user.username;

    if (useOperations) {
      opsPartnerCode = String.valueOf(opsSession.getOrDefault("partnerCode", ""));
      opsUserId = opsSession.get("userId") == null ? null : String.valueOf(opsSession.get("userId"));
      opsGid = opsSession.get("gid") == null ? "" : String.valueOf(opsSession.get("gid"));
      opsGameCode = opsSession.get("gameCode") == null ? null : String.valueOf(opsSession.get("gameCode"));
      if (opsSession.get("username") != null) {
        displayUsername = String.valueOf(opsSession.get("username"));
      }
      String roundId = "rnd" + currentRound.roundNumber;
      debitTxId = OperationsLaunchService.newTranId(opsGid, roundId, panelId, "bet");
      Map<String, Object> debit = operations.creditTransfer2052(
          opsToken, opsPartnerCode, opsUserId, opsGid,
          amount, 0.0, "spin", 1, roundId, debitTxId);
      if (!Boolean.TRUE.equals(debit.get("success"))) {
        fail.put("success", false);
        fail.put("message", String.valueOf(debit.getOrDefault("message", "Operations debit failed")));
        emitSessionExpiredIfNeeded(userId, opsToken, debit, fail);
        return fail;
      }
      Object bal = debit.get("balance");
      if (bal instanceof Number n) authoritativeBalance = n.doubleValue();
    } else if (useProvider) {
      debitTxId = ProviderWalletService.newTxId("bet");
      Map<String, Object> debit = provider.debit(
          sessionToken, amount, debitTxId,
          String.valueOf(currentRound.roundNumber), provider.tableId());
      if (!Boolean.TRUE.equals(debit.get("success"))) {
        fail.put("success", false);
        fail.put("message", String.valueOf(debit.getOrDefault("message", "Provider debit failed")));
        return fail;
      }
      Object bal = debit.get("balance");
      if (bal instanceof Number) authoritativeBalance = ((Number) bal).doubleValue();
    } else {
      if (user.balance < amount) { fail.put("success", false); fail.put("message", "Insufficient balance"); return fail; }
      double newBalance = DataStore.round2(user.balance - amount);
      db.updateBalance(userId, newBalance);
      db.insertTx(userId, "bet", -amount, newBalance,
          "Aviator Bet on Panel " + panelId + " (Round #" + currentRound.roundNumber + ")");
      authoritativeBalance = newBalance;
    }

    Double parsedAuto = (autoCashout != null && autoCashout >= 1.01) ? DataStore.round2(autoCashout) : null;
    String walletSource = useOperations ? ("ops:" + opsPartnerCode) : (useProvider ? provider.providerId() : "local");
    String providerCode = useOperations ? opsGameCode : (useProvider ? provider.gameCode() : null);
    String resolvedSessionId = null;
    if (useOperations) {
      Object extsess = opsSession.get("extsess");
      resolvedSessionId = (extsess != null && !String.valueOf(extsess).isBlank())
          ? String.valueOf(extsess).trim()
          : opsToken;
    } else if (useProvider) {
      resolvedSessionId = sessionToken;
    }
    Bet saved = db.insertBet(currentRound.id, userId, panelId, amount, parsedAuto, walletSource, providerCode, resolvedSessionId);

    ActiveBet bet = new ActiveBet();
    bet.id = saved.id;
    bet.userId = userId;
    bet.username = displayUsername;
    bet.avatar = "🧑‍✈️";
    bet.panelId = panelId;
    bet.betAmount = amount;
    bet.autoCashout = parsedAuto;
    bet.status = "active";
    bet.isBot = false;
    bet.winAmount = 0;
    bet.sessionToken = useProvider ? sessionToken : null;
    bet.opsToken = useOperations ? opsToken : null;
    bet.opsPartnerCode = opsPartnerCode;
    bet.opsUserId = opsUserId;
    bet.opsGid = opsGid;
    bet.debitTxId = debitTxId;
    activeBets.put(key, bet);
    sessionRealVolume += amount;

    if (authoritativeBalance != null) {
      bus.emitToUser(userId, "wallet:updated", Map.of("balance", authoritativeBalance));
    }
    Map<String, Object> betDto = new LinkedHashMap<>();
    betDto.put("id", bet.id); betDto.put("userId", bet.userId); betDto.put("username", bet.username);
    betDto.put("panelId", bet.panelId); betDto.put("betAmount", bet.betAmount); betDto.put("status", bet.status);
    bus.emit("round:new_bet", Map.of("bet", betDto));

    Map<String, Object> ok = new LinkedHashMap<>();
    ok.put("success", true); ok.put("betId", bet.id); ok.put("newBalance", authoritativeBalance);
    ok.put("provider", useProvider);
    ok.put("operations", useOperations);
    return ok;
  }

  public synchronized Map<String, Object> cancelBet(long userId, int panelId) {
    return cancelBet(userId, panelId, null, null);
  }

  public synchronized Map<String, Object> cancelBet(long userId, int panelId, String sessionToken) {
    return cancelBet(userId, panelId, sessionToken, null);
  }

  public synchronized Map<String, Object> cancelBet(long userId, int panelId, String sessionToken, String opsToken) {
    Map<String, Object> fail = new LinkedHashMap<>();
    if (!"WAITING".equals(state)) { fail.put("success", false); fail.put("message", "Can only cancel during countdown"); return fail; }
    String key = userId + "_" + panelId;
    ActiveBet bet = activeBets.get(key);
    if (bet == null || !"active".equals(bet.status)) {
      fail.put("success", false); fail.put("message", "No active bet to cancel"); return fail;
    }

    String resolvedOpsToken = bet.opsToken != null ? bet.opsToken : opsToken;
    String token = bet.sessionToken != null ? bet.sessionToken : sessionToken;
    Double newBalance = null;
    if ((resolvedOpsToken != null && !resolvedOpsToken.isBlank() || (bet.opsPartnerCode != null && bet.opsUserId != null))
        && operations.isWalletReady()) {
      String roundId = "rnd" + currentRound.roundNumber;
      String tranId = OperationsLaunchService.newTranId(bet.opsGid, roundId, panelId, "refund");
      Map<String, Object> refund = operations.creditTransfer2052(
          resolvedOpsToken, bet.opsPartnerCode, bet.opsUserId, bet.opsGid,
          bet.betAmount, 0.0, "refund", 2, roundId, tranId);
      if (!Boolean.TRUE.equals(refund.get("success"))) {
        fail.put("success", false);
        fail.put("message", String.valueOf(refund.getOrDefault("message", "Operations refund failed")));
        emitSessionExpiredIfNeeded(userId, resolvedOpsToken, refund, fail);
        return fail;
      }
      Object bal = refund.get("balance");
      if (bal instanceof Number n) newBalance = n.doubleValue();
    } else if (provider.isEnabled() && token != null && !token.isBlank()) {
      Map<String, Object> credit = provider.credit(
          token, bet.betAmount, ProviderWalletService.newTxId("refund"),
          String.valueOf(currentRound.roundNumber), provider.tableId());
      if (!Boolean.TRUE.equals(credit.get("success"))) {
        fail.put("success", false);
        fail.put("message", String.valueOf(credit.getOrDefault("message", "Provider refund failed")));
        return fail;
      }
      Object bal = credit.get("balance");
      if (bal instanceof Number) newBalance = ((Number) bal).doubleValue();
    } else {
      User user = db.findById(userId);
      newBalance = DataStore.round2(user.balance + bet.betAmount);
      db.updateBalance(userId, newBalance);
      db.insertTx(userId, "deposit", bet.betAmount, newBalance,
          "Refund cancelled Aviator Bet (Round #" + currentRound.roundNumber + ")");
    }

    if (bet.id instanceof Number) db.markBet(((Number) bet.id).longValue(), "cancelled");
    activeBets.remove(key);
    sessionRealVolume = Math.max(0.0, sessionRealVolume - bet.betAmount);
    if (newBalance != null) bus.emitToUser(userId, "wallet:updated", Map.of("balance", newBalance));
    bus.emit("round:bet_cancelled", Map.of("betId", bet.id, "userId", userId, "panelId", panelId));
    Map<String, Object> ok = new LinkedHashMap<>();
    ok.put("success", true); ok.put("newBalance", newBalance);
    return ok;
  }

  /**
   * Aborts an active round (engine error, admin abort, or shutdown) and issues refunds
   * (2052 game_type="refund", ttype=2, unique refund tranid) for all active unsettled real bets.
   */
  public synchronized Map<String, Object> abortCurrentRound(String reason) {
    cancelTimers();
    if (currentRound == null || "CRASHED".equals(state)) {
      return Map.of("success", false, "message", "No active round to abort");
    }

    String roundId = "rnd" + currentRound.roundNumber;
    int refundedCount = 0;
    int failedRefunds = 0;

    for (ActiveBet bet : activeBets.values()) {
      if (bet.isBot || !"active".equals(bet.status)) continue;

      if ((bet.opsToken != null && !bet.opsToken.isBlank() || (bet.opsPartnerCode != null && bet.opsUserId != null))
          && operations.isWalletReady()) {
        String refundTranId = OperationsLaunchService.newTranId(bet.opsGid, roundId, bet.panelId, "refund");
        Map<String, Object> refund = operations.creditTransfer2052(
            bet.opsToken, bet.opsPartnerCode, bet.opsUserId, bet.opsGid,
            bet.betAmount, 0.0, "refund", 2, roundId, refundTranId);
        if (Boolean.TRUE.equals(refund.get("success"))) {
          bet.status = "refunded";
          sessionRealVolume = Math.max(0.0, sessionRealVolume - bet.betAmount);
          if (bet.id instanceof Number n) db.markBet(n.longValue(), "cancelled");
          Object bal = refund.get("balance");
          if (bal instanceof Number num) {
            bus.emitToUser(bet.userId, "wallet:updated", Map.of("balance", num.doubleValue()));
          }
          refundedCount++;
        } else {
          failedRefunds++;
        }
      } else if (provider.isEnabled() && bet.sessionToken != null && !bet.sessionToken.isBlank()) {
        Map<String, Object> credit = provider.credit(
            bet.sessionToken, bet.betAmount, ProviderWalletService.newTxId("refund"),
            String.valueOf(currentRound.roundNumber), provider.tableId());
        if (Boolean.TRUE.equals(credit.get("success"))) {
          bet.status = "refunded";
          sessionRealVolume = Math.max(0.0, sessionRealVolume - bet.betAmount);
          if (bet.id instanceof Number n) db.markBet(n.longValue(), "cancelled");
          Object bal = credit.get("balance");
          if (bal instanceof Number num) {
            bus.emitToUser(bet.userId, "wallet:updated", Map.of("balance", num.doubleValue()));
          }
          refundedCount++;
        } else {
          failedRefunds++;
        }
      } else {
        User user = db.findById(bet.userId);
        if (user != null) {
          double newBalance = DataStore.round2(user.balance + bet.betAmount);
          db.updateBalance(bet.userId, newBalance);
          db.insertTx(bet.userId, "deposit", bet.betAmount, newBalance,
              "Aborted round refund (Round #" + currentRound.roundNumber + ")");
          bus.emitToUser(bet.userId, "wallet:updated", Map.of("balance", newBalance));
        }
        bet.status = "refunded";
        sessionRealVolume = Math.max(0.0, sessionRealVolume - bet.betAmount);
        if (bet.id instanceof Number n) db.markBet(n.longValue(), "cancelled");
        refundedCount++;
      }
    }

    state = "CRASHED";
    db.completeRound(currentRound.id, 1.00);

    Map<String, Object> aborted = new LinkedHashMap<>();
    aborted.put("roundNumber", currentRound.roundNumber);
    aborted.put("reason", reason != null ? reason : "Round aborted");
    aborted.put("refundedCount", refundedCount);
    aborted.put("failedRefunds", failedRefunds);
    bus.emit("round:aborted", aborted);
    bus.emitToAdmins("admin:engine", getAdminEngineState());

    if (!shuttingDown) {
      scheduler.schedule(this::prepareNewRound, 2500, TimeUnit.MILLISECONDS);
    }

    Map<String, Object> ok = new LinkedHashMap<>();
    ok.put("success", true);
    ok.put("roundNumber", currentRound.roundNumber);
    ok.put("refundedCount", refundedCount);
    ok.put("failedRefunds", failedRefunds);
    return ok;
  }

  private void emitSessionExpiredIfNeeded(long userId, String opsToken, Map<String, Object> opsRes, Map<String, Object> failTarget) {
    if (!Boolean.TRUE.equals(opsRes.get("sessionExpired"))) return;
    failTarget.put("sessionExpired", true);
    if (opsRes.get("errorCode") != null) {
      failTarget.put("errorCode", opsRes.get("errorCode"));
    }
    String closeUrl = null;
    Map<String, Object> session = operations.getSessionByToken(opsToken);
    if (session != null && session.get("closeUrl") != null) {
      closeUrl = String.valueOf(session.get("closeUrl"));
    } else {
      Object defClose = operations.getAdminConfig().get("defaultCloseUrl");
      if (defClose != null && !String.valueOf(defClose).isBlank()) {
        closeUrl = String.valueOf(defClose);
      }
    }
    if (closeUrl != null) {
      failTarget.put("closeUrl", closeUrl);
    }
    Map<String, Object> evt = new LinkedHashMap<>();
    evt.put("message", opsRes.getOrDefault("message", "Session expired or invalid"));
    evt.put("errorCode", opsRes.get("errorCode"));
    evt.put("closeUrl", closeUrl);
    bus.emitToUser(userId, "operations:session_expired", evt);
  }

  private void settleWin(ActiveBet bet, double winAmount, double cashoutMultiplier) {
    String token = bet.sessionToken;
    if (provider.isEnabled() && token != null && !token.isBlank()) {
      Map<String, Object> credit = provider.credit(
          token, winAmount, ProviderWalletService.newTxId("win"),
          String.valueOf(currentRound.roundNumber), provider.tableId());
      Object bal = credit.get("balance");
      if (bal instanceof Number) {
        bus.emitToUser(bet.userId, "wallet:updated", Map.of("balance", ((Number) bal).doubleValue()));
      }
      return;
    }
    User user = db.findById(bet.userId);
    if (user == null) return;
    double newBalance = DataStore.round2(user.balance + winAmount);
    db.updateBalance(bet.userId, newBalance);
    db.insertTx(bet.userId, "win", winAmount, newBalance,
        "Aviator Win @ " + cashoutMultiplier + "x (Round #" + currentRound.roundNumber + ")");
    bus.emitToUser(bet.userId, "wallet:updated", Map.of("balance", newBalance));
  }

  public Double getCrashTarget() {
    if (currentCrashOverride != null) return currentCrashOverride;
    return currentRound != null ? currentRound.crashMultiplier : null;
  }

  public List<Map<String, Object>> getAllBetsArray() {
    List<Map<String, Object>> list = new ArrayList<>();
    for (ActiveBet b : activeBets.values()) {
      Map<String, Object> m = new LinkedHashMap<>();
      m.put("id", b.id); m.put("userId", b.userId); m.put("username", b.username);
      m.put("avatar", b.avatar != null ? b.avatar : "🧑‍✈️");
      m.put("panelId", b.panelId); m.put("betAmount", b.betAmount);
      m.put("cashoutMultiplier", b.cashoutMultiplier); m.put("winAmount", b.winAmount);
      m.put("status", b.status); m.put("isBot", b.isBot); m.put("autoCashout", b.autoCashout);
      list.add(m);
    }
    return list;
  }

  public Map<String, Object> getSnapshot(Long userId) {
    Map<String, Object> m = new LinkedHashMap<>();
    m.put("state", state);
    m.put("currentMultiplier", currentMultiplier);
    m.put("roundNumber", currentRound != null ? currentRound.roundNumber : null);
    m.put("publicHash", currentRound != null ? currentRound.publicHash : null);
    m.put("nonce", currentRound != null ? currentRound.nonce : null);
    m.put("chainHash", currentRound != null ? currentRound.chainHash : null);
    m.put("countdownSeconds", countdownSeconds);
    m.put("paused", paused);
    m.put("recentHistory", recentHistory.size() > 25 ? recentHistory.subList(recentHistory.size() - 25, recentHistory.size()) : recentHistory);
    m.put("allBets", getAllBetsArray());
    if (userId != null) {
      List<Map<String, Object>> mine = new ArrayList<>();
      for (ActiveBet b : activeBets.values()) {
        if (b.userId != userId) continue;
        mine.add(publicBetDto(b));
      }
      m.put("myActiveBets", mine);
    } else m.put("myActiveBets", List.of());
    return m;
  }

  /** Public bet shape — never includes sessionToken / debitTxId. */
  private static Map<String, Object> publicBetDto(ActiveBet b) {
    Map<String, Object> m = new LinkedHashMap<>();
    m.put("id", b.id);
    m.put("userId", b.userId);
    m.put("username", b.username);
    m.put("avatar", b.avatar != null ? b.avatar : "🧑‍✈️");
    m.put("panelId", b.panelId);
    m.put("betAmount", b.betAmount);
    m.put("cashoutMultiplier", b.cashoutMultiplier);
    m.put("winAmount", b.winAmount);
    m.put("status", b.status);
    m.put("isBot", b.isBot);
    m.put("autoCashout", b.autoCashout);
    return m;
  }

  public Map<String, Object> getAdminEngineState() {
    Map<String, Object> m = new LinkedHashMap<>();
    m.put("state", state); m.put("paused", paused);
    m.put("currentMultiplier", currentMultiplier);
    m.put("roundNumber", currentRound != null ? currentRound.roundNumber : null);
    m.put("crashTarget", getCrashTarget());
    m.put("crashAlgorithm", activeCrashAlgorithm);
    m.put("roundPayoutBudget", roundPayoutBudget < Double.MAX_VALUE ? DataStore.round2(roundPayoutBudget) : null);
    m.put("nextCrashOverride", nextCrashOverride);
    m.put("publicHash", currentRound != null ? currentRound.publicHash : null);
    m.put("nonce", currentRound != null ? currentRound.nonce : null);
    m.put("chainHash", currentRound != null ? currentRound.chainHash : null);
    m.put("serverSeed", currentRound != null ? currentRound.serverSeed : null);
    m.put("clientSeed", currentRound != null ? currentRound.clientSeed : null);
    m.put("activeBets", getAllBetsArray());
    return m;
  }

  public synchronized Map<String, Object> forceCrash(Double at) {
    if (!"FLYING".equals(state)) return Map.of("success", false, "message", "No active flight to crash");
    cancelTick();
    double crashAt = at != null ? Math.max(currentMultiplier, at) : currentMultiplier;
    crashAt = DataStore.round2(crashAt);
    crashFlight(crashAt);
    return Map.of("success", true, "crashedAt", crashAt);
  }

  public synchronized Map<String, Object> setNextCrashOverride(double mult) {
    if (mult < 1.0) return Map.of("success", false, "message", "Multiplier must be >= 1.00");
    nextCrashOverride = DataStore.round2(mult);
    bus.emitToAdmins("admin:engine", getAdminEngineState());
    return Map.of("success", true, "nextCrashOverride", nextCrashOverride);
  }

  public synchronized Map<String, Object> setCurrentCrashTarget(double mult) {
    if (mult < 1.0) return Map.of("success", false, "message", "Multiplier must be >= 1.00");
    currentCrashOverride = DataStore.round2(mult);
    adminForcedCrash = true;
    if (currentRound != null) currentRound.crashMultiplier = currentCrashOverride;
    if ("FLYING".equals(state) && currentMultiplier >= currentCrashOverride) {
      return forceCrash(currentCrashOverride);
    }
    bus.emitToAdmins("admin:engine", getAdminEngineState());
    return Map.of("success", true, "crashTarget", currentCrashOverride);
  }

  public synchronized Map<String, Object> clearCrashOverrides() {
    nextCrashOverride = null;
    currentCrashOverride = null;
    adminForcedCrash = false;
    if (currentRound != null) currentRound.crashMultiplier = fairCrashMultiplier;
    bus.emitToAdmins("admin:engine", getAdminEngineState());
    return Map.of("success", true);
  }

  public synchronized Map<String, Object> pauseGame() {
    paused = true; pauseStartedAt = System.currentTimeMillis();
    cancelCountdown();
    bus.emitToAdmins("admin:engine", getAdminEngineState());
    bus.emit("round:paused", Map.of("paused", true));
    return Map.of("success", true, "paused", true);
  }

  public synchronized Map<String, Object> resumeGame() {
    if (pauseStartedAt != null && "FLYING".equals(state)) {
      roundStartTime += System.currentTimeMillis() - pauseStartedAt;
    }
    paused = false; pauseStartedAt = null;
    bus.emitToAdmins("admin:engine", getAdminEngineState());
    bus.emit("round:paused", Map.of("paused", false));
    if (awaitingResume) prepareNewRound();
    else if ("WAITING".equals(state) && currentRound != null && countdownFuture == null) {
      startCountdown(Math.max(2000, (long) (countdownSeconds * 1000)));
    }
    return Map.of("success", true, "paused", false);
  }

  public synchronized Map<String, Object> forceStart() {
    if (paused) return Map.of("success", false, "message", "Game is paused — resume first");
    if (!"WAITING".equals(state)) return Map.of("success", false, "message", "Can only force-start during waiting/countdown");
    if (currentRound == null) return Map.of("success", false, "message", "No round prepared");
    cancelCountdown();
    launchFlight();
    return Map.of("success", true);
  }

  private void cancelCountdown() {
    if (countdownFuture != null) { countdownFuture.cancel(false); countdownFuture = null; }
  }
  private void cancelTick() {
    if (tickFuture != null) { tickFuture.cancel(false); tickFuture = null; }
  }
  private void cancelTimers() { cancelCountdown(); cancelTick(); }
}
