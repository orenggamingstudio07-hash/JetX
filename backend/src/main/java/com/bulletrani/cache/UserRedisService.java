package com.bulletrani.cache;

import com.bulletrani.config.AppProperties;
import com.bulletrani.store.Models.User;
import com.google.gson.Gson;
import com.google.gson.reflect.TypeToken;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.connection.RedisPassword;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.lang.reflect.Type;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * Redis-backed user cache, Operations user session store, and auth rate-limiter store.
 * Gracefully degrades to no-op/fallback when Redis is disabled or temporarily unreachable.
 */
@Service
public class UserRedisService {
  private static final String USER_ID_PREFIX = "bulletrani:user:id:";
  private static final String USER_LOGIN_PREFIX = "bulletrani:user:login:";
  private static final String OPS_SESSION_PREFIX = "bulletrani:user:ops_session:";
  private static final String AUTH_RL_PREFIX = "bulletrani:user:auth_rl:";
  private static final String AUTH_LOCK_PREFIX = "bulletrani:user:auth_lock:";

  private static final Gson GSON = new Gson();
  private static final Type MAP_TYPE = new TypeToken<LinkedHashMap<String, Object>>() {}.getType();

  private final AppProperties props;
  private LettuceConnectionFactory connectionFactory;
  private volatile StringRedisTemplate template;
  private volatile boolean enabled;

  @Autowired
  public UserRedisService(AppProperties props) {
    this.props = props;
  }

  /** Package-private constructor for unit testing with a mocked/in-memory template. */
  UserRedisService(AppProperties props, StringRedisTemplate template) {
    this.props = props;
    this.template = template;
    this.enabled = template != null;
  }

  @PostConstruct
  public void init() {
    AppProperties.Redis cfg = props.getRedis();
    boolean hasUrl = hasText(cfg.getUrl());
    if (!cfg.isEnabled() && !hasUrl) {
      this.enabled = false;
      return;
    }

    try {
      RedisStandaloneConfiguration standalone = buildStandaloneConfig(cfg);
      LettuceClientConfiguration.LettuceClientConfigurationBuilder clientBuilder =
          LettuceClientConfiguration.builder()
              .commandTimeout(Duration.ofMillis(cfg.getTimeoutMs()));
      if (isSslEnabled(cfg)) {
        clientBuilder.useSsl();
      }
      LettuceConnectionFactory factory = new LettuceConnectionFactory(standalone, clientBuilder.build());
      factory.afterPropertiesSet();

      StringRedisTemplate tpl = new StringRedisTemplate(factory);
      tpl.afterPropertiesSet();

      this.connectionFactory = factory;
      this.template = tpl;
      this.enabled = true;

      String pong = ping();
      if ("PONG".equalsIgnoreCase(pong)) {
        System.out.println("⚡ Redis connected for user cache & sessions (" + standalone.getHostName() + ":" + standalone.getPort() + ")");
      } else {
        System.err.println("⚠️ Redis enabled but initial PING returned " + pong + " — falling back cleanly until available");
      }
    } catch (Exception e) {
      System.err.println("⚠️ Redis initialization failed (" + e.getMessage() + ") — falling back to MongoDB/in-memory");
      this.enabled = false;
      this.template = null;
      if (this.connectionFactory != null) {
        try { this.connectionFactory.destroy(); } catch (Exception ignored) {}
        this.connectionFactory = null;
      }
    }
  }

  @PreDestroy
  public void destroy() {
    if (connectionFactory != null) {
      try { connectionFactory.destroy(); } catch (Exception ignored) {}
    }
  }

  public boolean isEnabled() {
    return enabled && template != null;
  }

  public String status() {
    if (!isEnabled()) return "disabled";
    try {
      return "PONG".equalsIgnoreCase(ping()) ? "up" : "degraded";
    } catch (Exception e) {
      return "degraded";
    }
  }

  private String ping() {
    StringRedisTemplate tpl = this.template;
    if (tpl == null) return null;
    return tpl.execute((RedisCallback<String>) connection -> connection.ping());
  }

  // ── User profile cache ─────────────────────────────────────────────────────────

  public User getUserById(long userId) {
    if (!isEnabled() || userId <= 0) return null;
    try {
      String json = template.opsForValue().get(USER_ID_PREFIX + userId);
      if (!hasText(json)) return null;
      return GSON.fromJson(json, User.class);
    } catch (Exception e) {
      return null;
    }
  }

  public User getUserByLogin(String login) {
    if (!isEnabled() || !hasText(login)) return null;
    try {
      String idStr = template.opsForValue().get(USER_LOGIN_PREFIX + normalizeLogin(login));
      if (!hasText(idStr)) return null;
      return getUserById(Long.parseLong(idStr.trim()));
    } catch (Exception e) {
      return null;
    }
  }

  public void cacheUser(User user) {
    if (!isEnabled() || user == null || user.id <= 0) return;
    try {
      Duration ttl = Duration.ofSeconds(props.getRedis().getUserTtlSeconds());
      String json = GSON.toJson(user);
      template.opsForValue().set(USER_ID_PREFIX + user.id, json, ttl);
      String idStr = String.valueOf(user.id);
      if (hasText(user.username)) {
        template.opsForValue().set(USER_LOGIN_PREFIX + normalizeLogin(user.username), idStr, ttl);
      }
      if (hasText(user.email)) {
        template.opsForValue().set(USER_LOGIN_PREFIX + normalizeLogin(user.email), idStr, ttl);
      }
    } catch (Exception ignored) {}
  }

  public void updateCachedBalance(long userId, double balance) {
    if (!isEnabled() || userId <= 0) return;
    try {
      User cached = getUserById(userId);
      if (cached != null) {
        cached.balance = balance;
        cacheUser(cached);
      }
    } catch (Exception ignored) {}
  }

  public void evictUser(long userId) {
    if (!isEnabled() || userId <= 0) return;
    try {
      User cached = getUserById(userId);
      template.delete(USER_ID_PREFIX + userId);
      if (cached != null) {
        if (hasText(cached.username)) template.delete(USER_LOGIN_PREFIX + normalizeLogin(cached.username));
        if (hasText(cached.email)) template.delete(USER_LOGIN_PREFIX + normalizeLogin(cached.email));
      }
    } catch (Exception ignored) {}
  }

  // ── Operations user sessions ───────────────────────────────────────────────────

  public void saveOpsSession(String token, Map<String, Object> session) {
    if (!isEnabled() || !hasText(token) || session == null) return;
    try {
      Duration ttl = Duration.ofSeconds(props.getRedis().getSessionTtlSeconds());
      template.opsForValue().set(OPS_SESSION_PREFIX + token.trim(), GSON.toJson(session), ttl);
    } catch (Exception ignored) {}
  }

  public Map<String, Object> getOpsSession(String token) {
    if (!isEnabled() || !hasText(token)) return null;
    try {
      String json = template.opsForValue().get(OPS_SESSION_PREFIX + token.trim());
      if (!hasText(json)) return null;
      Map<String, Object> parsed = GSON.fromJson(json, MAP_TYPE);
      return parsed != null ? new LinkedHashMap<>(parsed) : null;
    } catch (Exception e) {
      return null;
    }
  }

  public void deleteOpsSession(String token) {
    if (!isEnabled() || !hasText(token)) return;
    try {
      template.delete(OPS_SESSION_PREFIX + token.trim());
    } catch (Exception ignored) {}
  }

  // ── Auth rate limiter ──────────────────────────────────────────────────────────

  public String checkAuthLockout(String ipKey) {
    if (!isEnabled() || !hasText(ipKey)) return null;
    try {
      String lockKey = AUTH_LOCK_PREFIX + ipKey;
      Boolean locked = template.hasKey(lockKey);
      if (Boolean.TRUE.equals(locked)) {
        Long ttlSec = template.getExpire(lockKey, TimeUnit.SECONDS);
        long secs = ttlSec != null && ttlSec > 0 ? ttlSec : 1;
        return "Too many attempts. Try again in " + secs + "s";
      }
      return null;
    } catch (Exception e) {
      return null;
    }
  }

  /**
   * Records a failed auth attempt in Redis. Returns true if Redis handled it, false to fall back to memory.
   */
  public boolean recordAuthFailure(String ipKey, int maxAttempts, long windowMs, long lockoutMs) {
    if (!isEnabled() || !hasText(ipKey)) return false;
    try {
      String rlKey = AUTH_RL_PREFIX + ipKey;
      Long count = template.opsForValue().increment(rlKey);
      if (count == null) return false;
      if (count == 1L) {
        template.expire(rlKey, Duration.ofMillis(windowMs));
      }
      if (count >= maxAttempts) {
        template.opsForValue().set(AUTH_LOCK_PREFIX + ipKey, "1", Duration.ofMillis(lockoutMs));
        template.delete(rlKey);
      }
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  public void clearAuthRateLimit(String ipKey) {
    if (!isEnabled() || !hasText(ipKey)) return;
    try {
      template.delete(AUTH_RL_PREFIX + ipKey);
      template.delete(AUTH_LOCK_PREFIX + ipKey);
    } catch (Exception ignored) {}
  }

  // ── Helpers ────────────────────────────────────────────────────────────────────

  static RedisStandaloneConfiguration buildStandaloneConfig(AppProperties.Redis cfg) {
    RedisStandaloneConfiguration standalone = new RedisStandaloneConfiguration();
    if (hasText(cfg.getUrl())) {
      URI uri = URI.create(cfg.getUrl().trim());
      if (hasText(uri.getHost())) {
        standalone.setHostName(uri.getHost());
      }
      if (uri.getPort() > 0) {
        standalone.setPort(uri.getPort());
      }
      String userInfo = uri.getRawUserInfo();
      if (hasText(userInfo)) {
        int colon = userInfo.indexOf(':');
        if (colon >= 0) {
          String u = urlDecode(userInfo.substring(0, colon));
          String p = urlDecode(userInfo.substring(colon + 1));
          if (hasText(u)) standalone.setUsername(u);
          if (hasText(p)) standalone.setPassword(RedisPassword.of(p));
        } else {
          standalone.setPassword(RedisPassword.of(urlDecode(userInfo)));
        }
      }
      String path = uri.getPath();
      if (hasText(path) && path.length() > 1) {
        try {
          standalone.setDatabase(Integer.parseInt(path.substring(1).split("/")[0]));
        } catch (NumberFormatException ignored) {}
      }
      return standalone;
    }

    standalone.setHostName(hasText(cfg.getHost()) ? cfg.getHost().trim() : "localhost");
    standalone.setPort(cfg.getPort() > 0 ? cfg.getPort() : 6379);
    standalone.setDatabase(Math.max(0, cfg.getDatabase()));
    if (hasText(cfg.getUsername())) {
      standalone.setUsername(cfg.getUsername().trim());
    }
    if (hasText(cfg.getPassword())) {
      standalone.setPassword(RedisPassword.of(cfg.getPassword()));
    }
    return standalone;
  }

  static boolean isSslEnabled(AppProperties.Redis cfg) {
    if (cfg.isSsl()) return true;
    if (hasText(cfg.getUrl())) {
      return cfg.getUrl().trim().toLowerCase(Locale.ROOT).startsWith("rediss://");
    }
    return false;
  }

  private static String normalizeLogin(String login) {
    return login.trim().toLowerCase(Locale.ROOT);
  }

  private static String urlDecode(String s) {
    return URLDecoder.decode(s, StandardCharsets.UTF_8);
  }

  private static boolean hasText(String s) {
    return s != null && !s.isBlank();
  }
}
