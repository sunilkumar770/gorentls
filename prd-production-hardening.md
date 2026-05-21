# Production Certification PRD

## Overview
Implement 12 critical production-readiness fixes across the backend and frontend to ensure secure, resilient cloud deployment.

## User Stories

### US-01: Razorpay Credentials Rotation
- **Context**: `TestRazorpay.java` contains hardcoded keys.
- **Requirement**: Remove hardcoded `razorpayKeyId` and `razorpayKeySecret` and inject them via Spring `@Value`.

### US-02: JWT Fallback Removal
- **Context**: `application.yml` has a weak fallback JWT secret.
- **Requirement**: Remove fallback. Update `ConfigurationValidator.java` to fail fast on weak or missing JWT secrets and Razorpay keys.

### US-03: Webhook Verification
- **Context**: Razorpay webhooks are not verified.
- **Requirement**: Create `PaymentWebhookController.java` to verify Razorpay HMAC signatures. Create `V13__webhook_idempotency.sql` for `processed_webhooks` table.

### US-04: Production YAML Hardening
- **Context**: `application-prod.yml` needs tightening.
- **Requirement**: Update `application-prod.yml` to enforce `spring.jpa.hibernate.ddl-auto: validate` and secure configurations.

### US-05: Graceful Shutdown & Health Checks
- **Context**: Load balancers lack proper health checks.
- **Requirement**: Add `GracefulShutdownConfig.java` and `CustomHealthIndicator.java` for true database validation.

### US-06: Refund Retry Queue
- **Context**: Refunds might fail transiently.
- **Requirement**: Create `RefundRetryService.java` and `RefundRequest.java` entity.

### US-07: Docker Hardening
- **Context**: Dockerfiles run as root and lack constraints.
- **Requirement**: Update `GORENTALS/Dockerfile` and `gorentals-frontend/Dockerfile` to use non-root users, HEALTHCHECKs, and limits.

### US-08: Frontend Security Headers
- **Context**: Missing CSP and HSTS.
- **Requirement**: Update `middleware.ts` and `next.config.ts` in frontend to enforce CSP and HSTS.

### US-09: WebSocket Redis Scaling
- **Context**: STOMP uses simple memory broker.
- **Requirement**: Update `WebSocketConfig.java` to use Redis STOMP Relay. Add `WebSocketAuthInterceptor.java`.

### US-10: Database Indexes
- **Context**: Missing performance indexes.
- **Requirement**: Create `V14__performance_indexes.sql` for critical performance indexes.

### US-11: Pipeline Hardening
- **Context**: CI/CD needs integration testing constraints.
- **Requirement**: Update `.github/workflows/deploy.yml` with testcontainers and strict checks.

### US-12: Semantic UI Tokens
- **Context**: Hardcoded slate colors in frontend.
- **Requirement**: Update `book/page.tsx` and `ChatPanel.tsx` to use semantic CSS tokens.
