package com.bulletrani.web;

import com.bulletrani.cache.UserRedisService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
public class HealthController {
  private final UserRedisService redis;

  @Autowired
  public HealthController(@Autowired(required = false) UserRedisService redis) {
    this.redis = redis;
  }

  @GetMapping("/api/health")
  public Map<String, Object> health() {
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("status", "ok");
    out.put("time", Instant.now().toString());
    out.put("engine", "spring-boot");
    out.put("redis", redis != null ? redis.status() : "disabled");
    return out;
  }
}
