-- ==============================================================================
-- GoRentals Consolidated Supabase Schema
-- Includes all baseline, messaging, escrow, payouts, and financial stability models
-- ==============================================================================

-- Enable UUID generation
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── Enums & Custom Types ──────────────────────────────────────────────────────

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'dispute_status') THEN
        CREATE TYPE dispute_status AS ENUM (
            'OPEN', 'UNDER_REVIEW', 'RESOLVED_REFUND',
            'RESOLVED_PAYOUT', 'RESOLVED_SPLIT', 'REJECTED'
        );
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payout_status') THEN
        CREATE TYPE payout_status AS ENUM (
            'PENDING', 'INITIATED', 'SUCCESS', 'FAILED', 'ON_HOLD'
        );
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payout_onboarding_status') THEN
        CREATE TYPE payout_onboarding_status AS ENUM (
            'PENDING', 'VERIFIED', 'BLOCKED', 'SUSPENDED'
        );
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'escrow_status') THEN
        CREATE TYPE escrow_status AS ENUM (
            'PENDING',
            'ADVANCE_HELD',
            'FULL_HELD',
            'ON_HOLD',
            'READY_FOR_PAYOUT',
            'PAID_OUT',
            'REFUNDED',
            'PARTIALLY_REFUNDED',
            'CANCELLED'
        );
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ledger_account') THEN
        CREATE TYPE ledger_account AS ENUM (
            'RENTER_ESCROW', 'OWNER_ESCROW', 'PLATFORM_FEE',
            'GST', 'TDS', 'SECURITY_DEPOSIT'
        );
    END IF;
END $$;

-- ── Public Users (synced with Supabase auth.users) ────────────────────────────
CREATE TABLE IF NOT EXISTS public.users (
    id            UUID PRIMARY KEY, -- References auth.users(id)
    email         VARCHAR(255) NOT NULL UNIQUE,
    user_type     VARCHAR(20)  NOT NULL DEFAULT 'RENTER',
    full_name     VARCHAR(255),
    phone         VARCHAR(20),
    is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ── User Profiles ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_profiles (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    profile_picture    TEXT,
    date_of_birth      DATE,
    address            TEXT,
    city               VARCHAR(100),
    state              VARCHAR(100),
    pincode            VARCHAR(20),
    kyc_status         VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    kyc_document_type  VARCHAR(100),
    kyc_document_id    VARCHAR(255),
    kyc_document_url   TEXT,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_profiles_user UNIQUE (user_id)
);

-- ── User Settings ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_settings (
    user_id             UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    email_notifications BOOLEAN DEFAULT TRUE,
    sms_notifications   BOOLEAN DEFAULT FALSE,
    marketing_emails    BOOLEAN DEFAULT FALSE,
    dark_mode           BOOLEAN DEFAULT FALSE,
    currency            VARCHAR(10) DEFAULT 'INR',
    auto_approve_bookings BOOLEAN DEFAULT FALSE
);

-- ── Admin Users ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.admin_users (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    role        VARCHAR(100) NOT NULL DEFAULT 'ADMIN',
    permissions JSONB,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_admin_users_user UNIQUE (user_id)
);

-- ── Business Owners ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.business_owners (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    business_name       VARCHAR(255) NOT NULL,
    business_type       VARCHAR(100),
    business_address    TEXT,
    business_city       VARCHAR(100),
    business_state      VARCHAR(100),
    business_pincode    VARCHAR(20),
    business_phone      VARCHAR(20),
    business_email      VARCHAR(255),
    gst_number          VARCHAR(50),
    pan_number          VARCHAR(20),
    registration_number VARCHAR(100),
    is_verified         BOOLEAN   NOT NULL DEFAULT FALSE,
    commission_rate     NUMERIC(5,2) NOT NULL DEFAULT 10.00,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_business_owners_user UNIQUE (user_id)
);

-- ── Listings ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.listings (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id         UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    title            VARCHAR(255) NOT NULL,
    description      TEXT,
    category         VARCHAR(100),
    type             VARCHAR(100),
    price_per_day    NUMERIC(12,2) NOT NULL,
    security_deposit NUMERIC(12,2),
    location         VARCHAR(255),
    city             VARCHAR(100),
    state            VARCHAR(100),
    latitude         NUMERIC(10,7),
    longitude        NUMERIC(10,7),
    specifications   JSONB,
    images           JSONB,
    is_available     BOOLEAN   NOT NULL DEFAULT TRUE,
    is_published     BOOLEAN   NOT NULL DEFAULT FALSE,
    total_ratings    NUMERIC(5,2) NOT NULL DEFAULT 0,
    rating_count     INTEGER   NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_listings_owner    ON public.listings(owner_id);
CREATE INDEX IF NOT EXISTS idx_listings_city     ON public.listings(city);
CREATE INDEX IF NOT EXISTS idx_listings_category ON public.listings(category);
CREATE INDEX IF NOT EXISTS idx_listings_published ON public.listings(is_published, is_available);

-- ── Bookings ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.bookings (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id          UUID NOT NULL REFERENCES public.listings(id) ON DELETE RESTRICT,
    renter_id           UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    start_date          DATE NOT NULL,
    end_date            DATE NOT NULL,
    total_days          INTEGER NOT NULL,
    rental_amount       NUMERIC(12,2) NOT NULL,
    security_deposit    NUMERIC(12,2) NOT NULL,
    total_amount        NUMERIC(12,2) NOT NULL,
    status              VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    payment_status      VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    razorpay_order_id   VARCHAR(100),
    razorpay_payment_id VARCHAR(100),
    booking_status      VARCHAR(32) NOT NULL DEFAULT 'PENDING_PAYMENT',
    escrow_status       escrow_status NOT NULL DEFAULT 'PENDING',
    advance_amount      NUMERIC(12,2) NOT NULL DEFAULT 0,
    remaining_amount    NUMERIC(12,2) NOT NULL DEFAULT 0,
    platform_fee        NUMERIC(12,2) NOT NULL DEFAULT 0,
    gst_amount          NUMERIC(12,2) NOT NULL DEFAULT 0,
    tds_amount          NUMERIC(12,2) NOT NULL DEFAULT 0,
    tcs_amount          NUMERIC(12,2) NOT NULL DEFAULT 0,
    dispute_window_ends_at TIMESTAMPTZ,
    handover_at         TIMESTAMPTZ,
    returned_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bookings_listing ON public.bookings(listing_id);
CREATE INDEX IF NOT EXISTS idx_bookings_renter  ON public.bookings(renter_id);
CREATE INDEX IF NOT EXISTS idx_bookings_status  ON public.bookings(status);

-- ── Blocked Dates ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.blocked_dates (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id  UUID NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
    booking_id  UUID REFERENCES public.bookings(id) ON DELETE CASCADE,
    start_date  DATE NOT NULL,
    end_date    DATE NOT NULL,
    reason      VARCHAR(50) NOT NULL DEFAULT 'MANUAL',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_blocked_date_booking UNIQUE (listing_id, booking_id)
);

CREATE INDEX IF NOT EXISTS idx_blocked_dates_listing ON public.blocked_dates(listing_id);
CREATE INDEX IF NOT EXISTS idx_blocked_dates_range   ON public.blocked_dates(start_date, end_date);

-- ── Payments ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.payments (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id          UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
    amount              NUMERIC(12,2) NOT NULL,
    payment_type        VARCHAR(50),
    razorpay_order_id   VARCHAR(100),
    razorpay_payment_id VARCHAR(100),
    status              VARCHAR(20),
    payment_method      VARCHAR(50),
    kind                VARCHAR(24) NOT NULL DEFAULT 'ADVANCE',
    escrow_reference    VARCHAR(128),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_booking ON public.payments(booking_id);
CREATE INDEX IF NOT EXISTS idx_payments_status  ON public.payments(status);

-- ── Conversations ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.conversations (
    id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id        UUID        NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
    booking_id        UUID                 REFERENCES public.bookings(id) ON DELETE SET NULL,
    renter_id         UUID        NOT NULL REFERENCES public.users(id),
    owner_id          UUID        NOT NULL REFERENCES public.users(id),
    last_message      TEXT,
    last_message_at   TIMESTAMPTZ,
    renter_unread     INTEGER     NOT NULL DEFAULT 0,
    owner_unread      INTEGER     NOT NULL DEFAULT 0,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_conversation_listing_renter UNIQUE (listing_id, renter_id),
    CONSTRAINT chk_participants_differ CHECK (renter_id <> owner_id)
);

CREATE INDEX IF NOT EXISTS idx_conversations_renter  ON public.conversations(renter_id);
CREATE INDEX IF NOT EXISTS idx_conversations_owner   ON public.conversations(owner_id);
CREATE INDEX IF NOT EXISTS idx_conversations_listing ON public.conversations(listing_id);

-- ── Messages ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.messages (
    id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id  UUID        NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
    sender_id        UUID        NOT NULL REFERENCES public.users(id),
    message_text     TEXT,
    message_type     VARCHAR(20) NOT NULL DEFAULT 'TEXT' CHECK (message_type IN ('TEXT', 'IMAGE', 'SYSTEM')),
    status           VARCHAR(20) NOT NULL DEFAULT 'SENT' CHECK (status IN ('SENT', 'DELIVERED', 'READ')),
    temp_id          UUID,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_message_temp_id UNIQUE (conversation_id, temp_id)
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON public.messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_messages_created      ON public.messages(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_sender       ON public.messages(sender_id);

-- ── Favorites ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.favorites (
    id          BIGSERIAL PRIMARY KEY,
    user_id     UUID        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    listing_id  UUID        NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_favorites_renter_listing UNIQUE (user_id, listing_id)
);

CREATE INDEX IF NOT EXISTS idx_favorites_user_id ON public.favorites(user_id);

-- ── Notifications ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.notifications (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    title      VARCHAR(255),
    message    TEXT,
    type       VARCHAR(50),
    is_read    BOOLEAN   NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, is_read);

-- ── Ledger Transactions ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ledger_transactions (
    id              UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id      UUID            NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
    account         ledger_account  NOT NULL,
    amount          NUMERIC(14,2)   NOT NULL CHECK (amount > 0),
    description     VARCHAR(500)    NOT NULL,
    reference_id    VARCHAR(255),
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_booking ON public.ledger_transactions(booking_id);
CREATE INDEX IF NOT EXISTS idx_ledger_booking_acct ON public.ledger_transactions(booking_id, account);

-- ── Payouts ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.payouts (
    id              UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id      UUID            NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
    owner_id        UUID            NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    status          payout_status   NOT NULL DEFAULT 'PENDING',
    gross_amount    NUMERIC(14,2)   NOT NULL,
    tds_amount      NUMERIC(14,2)   NOT NULL DEFAULT 0,
    net_amount      NUMERIC(14,2)   NOT NULL,
    fund_account_id VARCHAR(100)    NOT NULL,
    rp_payout_id    VARCHAR(100),
    scheduled_at    TIMESTAMPTZ     NOT NULL,
    executed_at     TIMESTAMPTZ,
    failure_reason  VARCHAR(255),
    retry_count     INTEGER         NOT NULL DEFAULT 0,
    next_retry_at   TIMESTAMPTZ,
    last_retry_at   TIMESTAMPTZ,
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_payouts_booking ON public.payouts(booking_id);
CREATE INDEX IF NOT EXISTS idx_payouts_status_scheduled ON public.payouts(status, scheduled_at ASC) WHERE status IN ('PENDING', 'FAILED');

-- ── Owner Payout Accounts ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.owner_payout_accounts (
    id                  UUID                    PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id            UUID                    NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE RESTRICT,
    status              payout_onboarding_status NOT NULL DEFAULT 'PENDING',
    account_type        VARCHAR(10)             NOT NULL CHECK (account_type IN ('BANK', 'UPI')),
    account_number      VARCHAR(20),
    ifsc                VARCHAR(11),
    upi_id              VARCHAR(256),
    fund_account_id     VARCHAR(100),
    verification_ref    VARCHAR(255),
    verified_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ             NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ             NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payout_accounts_owner_status ON public.owner_payout_accounts(owner_id, status);

-- ── Disputes ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.disputes (
    id                UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id        UUID            NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
    opened_by         UUID            NOT NULL,
    opened_by_role    VARCHAR(10)     NOT NULL CHECK (opened_by_role IN ('RENTER', 'OWNER')),
    status            dispute_status  NOT NULL DEFAULT 'OPEN',
    reason_code       VARCHAR(50)     NOT NULL,
    description       TEXT            NOT NULL,
    evidence_urls     TEXT[],
    resolved_by       UUID,
    resolved_at       TIMESTAMPTZ,
    owner_amount      NUMERIC(14, 2),
    renter_amount     NUMERIC(14, 2),
    resolution_notes  TEXT,
    created_at        TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_disputes_booking_active ON public.disputes(booking_id) WHERE status IN ('OPEN', 'UNDER_REVIEW');
CREATE INDEX IF NOT EXISTS idx_disputes_status_created ON public.disputes(status, created_at ASC);

-- ── Refund Outbox ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.refund_outbox (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id    UUID NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
    payment_id    VARCHAR(100) NOT NULL,
    amount        DECIMAL(19,2) NOT NULL,
    reason        VARCHAR(255),
    status        VARCHAR(20) DEFAULT 'PENDING',
    retry_count   INTEGER DEFAULT 0,
    next_retry_at TIMESTAMPTZ,
    last_error    TEXT,
    created_at    TIMESTAMPTZ DEFAULT NOW(),
    updated_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refund_outbox_status_retry ON public.refund_outbox(status, next_retry_at);

-- ── Webhook Events (Idempotency Tracking) ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.webhook_events (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id     VARCHAR(64) NOT NULL UNIQUE,
    event_type   VARCHAR(64) NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    payload      TEXT
);

CREATE INDEX IF NOT EXISTS idx_webhook_event_id ON public.webhook_events(event_id);

-- ── Admin Audit Logs ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_user_id UUID,
    admin_email   VARCHAR(255),
    action        VARCHAR(100) NOT NULL,
    entity_type   VARCHAR(100),
    entity_id     UUID,
    description   TEXT,
    ip_address    VARCHAR(45),
    before_state  TEXT,
    after_state   TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_admin_user  ON public.admin_audit_logs(admin_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_created_at  ON public.admin_audit_logs(created_at DESC);

-- ── Automations: Updated At Triggers ──────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_user_profiles_updated_at BEFORE UPDATE ON public.user_profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_admin_users_updated_at BEFORE UPDATE ON public.admin_users FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_business_owners_updated_at BEFORE UPDATE ON public.business_owners FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_listings_updated_at BEFORE UPDATE ON public.listings FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bookings_updated_at BEFORE UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_conversations_updated_at BEFORE UPDATE ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_payouts_updated_at BEFORE UPDATE ON public.payouts FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_payout_accounts_updated_at BEFORE UPDATE ON public.owner_payout_accounts FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_disputes_updated_at BEFORE UPDATE ON public.disputes FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_refund_outbox_updated_at BEFORE UPDATE ON public.refund_outbox FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ── Sync public.users, user_profiles, user_settings with auth.users ───────────

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.users (id, email, full_name, phone, user_type)
    VALUES (
        new.id,
        new.email,
        COALESCE(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'fullName', ''),
        COALESCE(new.raw_user_meta_data->>'phone', ''),
        COALESCE(new.raw_user_meta_data->>'user_type', 'RENTER')
    );

    INSERT INTO public.user_profiles (user_id, kyc_status)
    VALUES (new.id, 'PENDING');

    INSERT INTO public.user_settings (user_id)
    VALUES (new.id);

    RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
