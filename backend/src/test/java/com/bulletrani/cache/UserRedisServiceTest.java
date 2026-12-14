package com.bulletrani.cache;

import com.bulletrani.config.AppProperties;
import com.bulletrani.store.Models.User;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class UserRedisServiceTest {

  private AppProperties props;
  private StringRedisTemplate template;
  private ValueOperations<String, String> valueOps;
  private Map<String, String> kv;
  private UserRedisService service;

  @BeforeEach
  @SuppressWarnings("unchecked")
  void setUp() {
    props = new AppProperties();
    props.getRedis().setEnabled(true);
    props.getRedis().setUserTtlSeconds(300);
    props.getRedis().setSessionTtlSeconds(86400);

    kv = new HashMap<>();
    template = mock(StringRedisTemplate.class);
    valueOps = mock(ValueOperations.class);
    when(template.opsForValue()).thenReturn(valueOps);

    doAnswer(inv -> {
      kv.put(inv.getArgument(0), inv.getArgument(1));
      return null;
    }).when(valueOps).set(anyString(), anyString(), any(Duration.class));

    when(valueOps.get(anyString())).thenAnswer(inv -> kv.get(inv.getArgument(0)));

    when(valueOps.increment(anyString())).thenAnswer(inv -> {
      String key = inv.getArgument(0);
      long next = Long.parseLong(kv.getOrDefault(key, "0")) + 1;
      kv.put(key, String.valueOf(next));
      return next;
    });

    when(template.delete(anyString())).thenAnswer(inv -> kv.remove(inv.getArgument(0)) != null);
    when(template.hasKey(anyString())).thenAnswer(inv -> kv.containsKey(inv.getArgument(0)));
    when(template.getExpire(anyString(), eq(TimeUnit.SECONDS))).thenReturn(120L);

    service = new UserRedisService(props, template);
  }

  @Test
  void cachesReadsUpdatesBalanceAndEvictsUser() {
    User u = new User();
    u.id = 42;
    u.username = "BulletPilot";
    u.email = "pilot@example.com";
    u.balance = 500.0;
    u.role = "player";
    u.isBanned = 0;

    service.cacheUser(u);

    User byId = service.getUserById(42);
    assertNotNull(byId);
    assertEquals("BulletPilot", byId.username);
    assertEquals(500.0, byId.balance, 0.001);

    User byLogin = service.getUserByLogin("  BULLETPILOT ");
    assertNotNull(byLogin);
    assertEquals(42, byLogin.id);

    User byEmail = service.getUserByLogin("PILOT@example.com");
    assertNotNull(byEmail);
    assertEquals(42, byEmail.id);

    service.updateCachedBalance(42, 745.5);
    assertEquals(745.5, service.getUserById(42).balance, 0.001);

    service.evictUser(42);
    assertNull(service.getUserById(42));
    assertNull(service.getUserByLogin("BulletPilot"));
  }

  @Test
  void storesAndDeletesOperationsUserSession() {
    Map<String, Object> session = new HashMap<>();
    session.put("localUserId", 55L);
    session.put("partnerCode", "ALPHA");
    session.put("username", "OpsPilot");
    session.put("balance", 1200.0);

    service.saveOpsSession("tok_abc", session);
    Map<String, Object> loaded = service.getOpsSession(" tok_abc ");
    assertNotNull(loaded);
    assertEquals("ALPHA", loaded.get("partnerCode"));
    assertEquals(55L, ((Number) loaded.get("localUserId")).longValue());

    service.deleteOpsSession("tok_abc");
    assertNull(service.getOpsSession("tok_abc"));
  }

  @Test
  void rateLimitsAndClearsAuthFailures() {
    assertNull(service.checkAuthLockout("1.2.3.4"));
    for (int i = 0; i < 8; i++) {
      assertTrue(service.recordAuthFailure("1.2.3.4", 8, 900_000L, 900_000L));
    }
    String msg = service.checkAuthLockout("1.2.3.4");
    assertNotNull(msg);
    assertTrue(msg.contains("120s"));

    service.clearAuthRateLimit("1.2.3.4");
    assertNull(service.checkAuthLockout("1.2.3.4"));
  }

  @Test
  void parsesRedisUrlAndHostConfigs() {
    AppProperties.Redis urlCfg = new AppProperties.Redis();
    urlCfg.setUrl("rediss://default:s3cr3t@cache.example.com:6380/3");
    RedisStandaloneConfiguration parsed = UserRedisService.buildStandaloneConfig(urlCfg);
    assertEquals("cache.example.com", parsed.getHostName());
    assertEquals(6380, parsed.getPort());
    assertEquals(3, parsed.getDatabase());
    assertEquals("default", parsed.getUsername());
    assertEquals("s3cr3t", new String(parsed.getPassword().get()));
    assertTrue(UserRedisService.isSslEnabled(urlCfg));

    AppProperties.Redis hostCfg = new AppProperties.Redis();
    hostCfg.setHost("redis");
    hostCfg.setPort(6379);
    RedisStandaloneConfiguration hostParsed = UserRedisService.buildStandaloneConfig(hostCfg);
    assertEquals("redis", hostParsed.getHostName());
    assertEquals(6379, hostParsed.getPort());
    assertFalse(UserRedisService.isSslEnabled(hostCfg));
  }

  @Test
  void disabledServiceIsSafeNoOp() {
    UserRedisService disabled = new UserRedisService(new AppProperties(), null);
    assertFalse(disabled.isEnabled());
    assertEquals("disabled", disabled.status());
    assertNull(disabled.getUserById(1));
    assertNull(disabled.getOpsSession("tok"));
    assertFalse(disabled.recordAuthFailure("1.2.3.4", 8, 1000, 1000));
  }
}
