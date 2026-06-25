# ── Build stage ─────────────────────────────────────────────────────────────
FROM eclipse-temurin:21-jdk-alpine AS builder
WORKDIR /app

# Copy Maven wrapper configuration and dependencies from the GORENTALS subdirectory
COPY GORENTALS/.mvn/ .mvn/
COPY GORENTALS/mvnw GORENTALS/pom.xml ./

# Normalize line endings for the Maven wrapper wrapper scripts (for Linux builds)
RUN tr -d '\r' < mvnw > mvnw_lf && mv mvnw_lf mvnw && chmod +x mvnw

# Fetch dependencies offline
RUN ./mvnw dependency:go-offline -B

# Copy Spring Boot application sources
COPY GORENTALS/src ./src

# Build the executable JAR
RUN ./mvnw clean package -DskipTests -Dflyway.enabled=false -B

# ── Runtime stage ────────────────────────────────────────────────────────────
FROM eclipse-temurin:21-jre-alpine
WORKDIR /app

# Create a non-root user for execution security
RUN addgroup -S spring && adduser -S spring -G spring
USER spring:spring

# Copy built JAR from the builder stage
COPY --from=builder --chown=spring:spring /app/target/*.jar app.jar

# Actuator Health Check
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD wget -q --spider http://localhost:8080/actuator/health || exit 1

EXPOSE 8080

ENTRYPOINT ["java", \
  "-XX:+UseContainerSupport", \
  "-XX:MaxRAMPercentage=75.0", \
  "-Djava.security.egd=file:/dev/./urandom", \
  "-jar", "app.jar"]
