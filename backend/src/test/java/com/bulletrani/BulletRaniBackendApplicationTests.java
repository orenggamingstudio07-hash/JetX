package com.bulletrani;

import com.bulletrani.engine.CrashEngine;
import com.bulletrani.socket.SocketIOConfig;
import com.bulletrani.store.DataStore;
import com.corundumstudio.socketio.SocketIOServer;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

@SpringBootTest(properties = {
	"JWT_SECRET=test_only_jwt_secret_key_with_at_least_32_bytes",
	"MONGODB_URI=mongodb://localhost:27017/bullet_rani_test",
	"ADMIN_PASSWORD=test_only_admin_password",
	"spring.autoconfigure.exclude="
		+ "org.springframework.boot.mongodb.autoconfigure.MongoAutoConfiguration,"
		+ "org.springframework.boot.data.mongodb.autoconfigure.MongoDataAutoConfiguration,"
		+ "org.springframework.boot.data.mongodb.autoconfigure.MongoRepositoriesAutoConfiguration"
})
class BulletRaniBackendApplicationTests {

	@MockitoBean
	DataStore dataStore;

	@MockitoBean
	SocketIOConfig socketIOConfig;

	@MockitoBean
	SocketIOServer socketIOServer;

	@MockitoBean
	CrashEngine crashEngine;

	@Test
	void contextLoads() {
	}

}
