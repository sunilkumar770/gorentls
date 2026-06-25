package com.rentit;
 
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.cache.annotation.EnableCaching;
 
@SpringBootApplication
@EnableScheduling
@EnableCaching
public class GoRentals {
 
	public static void main(String[] args) {
		String dbUrlStr = System.getenv("DATABASE_URL");
		if (dbUrlStr == null || dbUrlStr.trim().isEmpty()) {
			dbUrlStr = System.getenv("DB_URL");
		}
		if (dbUrlStr == null || dbUrlStr.trim().isEmpty()) {
			dbUrlStr = System.getenv("SPRING_DATASOURCE_URL");
		}
		
		if (dbUrlStr != null && !dbUrlStr.trim().isEmpty() && (dbUrlStr.startsWith("postgres://") || dbUrlStr.startsWith("postgresql://"))) {
			try {
				// Parse postgres://username:password@host:port/database
				String cleanUrl = dbUrlStr.replace("postgres://", "").replace("postgresql://", "");
				
				int atSign = cleanUrl.lastIndexOf("@");
				if (atSign != -1) {
					String credentials = cleanUrl.substring(0, atSign);
					String hostDb = cleanUrl.substring(atSign + 1);
					
					String username = credentials;
					String password = "";
					int colon = credentials.indexOf(":");
					if (colon != -1) {
						username = credentials.substring(0, colon);
						password = credentials.substring(colon + 1);
					}
					
					try {
						username = java.net.URLDecoder.decode(username, java.nio.charset.StandardCharsets.UTF_8);
						password = java.net.URLDecoder.decode(password, java.nio.charset.StandardCharsets.UTF_8);
					} catch (Exception e) {
						// fallback if decoding fails
					}

					
					int slash = hostDb.indexOf("/");
					String hostPort = hostDb;
					String database = "postgres";
					if (slash != -1) {
						hostPort = hostDb.substring(0, slash);
						database = hostDb.substring(slash + 1);
						// Strip query parameters if any
						int question = database.indexOf("?");
						if (question != -1) {
							database = database.substring(0, question);
						}
					}
					
					String host = hostPort;
					String port = "5432";
					int portColon = hostPort.indexOf(":");
					if (portColon != -1) {
						host = hostPort.substring(0, portColon);
						port = hostPort.substring(portColon + 1);
					}
					
					String jdbcUrl = "jdbc:postgresql://" + host + ":" + port + "/" + database + "?sslmode=require";
					
					// Set system properties for Spring Boot to pick up
					System.setProperty("DB_URL", jdbcUrl);
					System.setProperty("DB_USERNAME", username);
					System.setProperty("DB_PASSWORD", password);
					
					System.setProperty("spring.datasource.url", jdbcUrl);
					System.setProperty("spring.datasource.username", username);
					System.setProperty("spring.datasource.password", password);
					
					System.out.println("🚀 [GoRentals] Consolidated database layer: successfully converted DATABASE_URL/DB_URL/SPRING_DATASOURCE_URL to JDBC system properties");
				}
			} catch (Exception e) {
				System.err.println("❌ [GoRentals] Failed to parse database connection URL: " + e.getMessage());
			}
		}
		SpringApplication.run(GoRentals.class, args);
	}
 
}
