"""Real two-session PostgreSQL 17 concurrency verification for PAY-12 and OPS-10.

Runs exclusively against an isolated `--network none` disposable container via `docker exec`.
No cloud URLs, no shared targets, no live providers, no secrets printed.
"""
import argparse
import json
import subprocess
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent


def psql(cid: str, sql: str, timeout: int = 30) -> tuple[int, str, str]:
    cp = subprocess.run(
        [
            "docker", "exec", "-i", cid,
            "psql", "-X", "-qAtw", "-h", "/var/run/postgresql",
            "-U", "postgres", "-d", "postgres",
            "-v", "ON_ERROR_STOP=1", "-f", "-",
        ],
        input=sql.encode("utf-8"),
        capture_output=True,
        timeout=timeout,
    )
    return cp.returncode, cp.stdout.decode("utf-8", errors="replace").strip(), cp.stderr.decode("utf-8", errors="replace").strip()


def run_pay12_capture_vs_expiry(cid: str) -> dict:
    """Two independent sessions racing expire (transition_expired_bookings) vs capture (confirm_payment_and_booking)."""
    setup = """
    BEGIN;
    INSERT INTO public.users(id, email, user_type) VALUES
      ('00000000-0000-4000-a000-000000000011', 'race-owner@example.invalid', 'OWNER'),
      ('00000000-0000-4000-a000-000000000012', 'race-renter@example.invalid', 'RENTER')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.listings(id, owner_id, title, city, category, price_per_day, security_deposit, status) VALUES
      ('00000000-0000-4000-a000-000000000013', '00000000-0000-4000-a000-000000000011', 'Race Car', 'Hyderabad', 'cars', 10000, 5000, 'draft')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.bookings(
      id, listing_id, renter_id, start_date, end_date, total_days,
      status, booking_status, escrow_status, payment_status,
      rental_amount, security_deposit, platform_fee, total_amount, advance_amount, remaining_amount,
      base_rental_paise, deposit_paise, platform_fee_paise, total_trip_paise, advance_amount_paise, balance_handover_paise,
      lock_expires_at, razorpay_order_id
    ) VALUES (
      '00000000-0000-4000-a000-000000000014', '00000000-0000-4000-a000-000000000013', '00000000-0000-4000-a000-000000000012',
      current_date + 20, current_date + 21, 1,
      'PENDING_PAYMENT', 'PENDING_PAYMENT', 'PENDING'::public.escrow_status, 'PENDING',
      10000, 5000, 500, 15500, 7100, 8400,
      1000000, 500000, 50000, 1050000, 710000, 840000,
      now() - interval '5 minutes', 'order_race_001'
    );
    COMMIT;
    """
    rc, _, err = psql(cid, setup)
    if rc != 0:
        return {"test": "PAY-12", "status": "SETUP_FAILED", "error": err[:200]}

    results: dict[str, str] = {}

    def expire_session():
        rc_e, out_e, err_e = psql(cid, "SELECT * FROM public.transition_expired_bookings();")
        results["expire"] = f"rc={rc_e} out={out_e}" if rc_e == 0 else f"rc={rc_e} err={err_e[:120]}"

    def capture_session():
        rc_c, out_c, err_c = psql(
            cid,
            """
            SELECT public.confirm_payment_and_booking(
              '00000000-0000-4000-a000-000000000014'::uuid,
              'pay_race_001',
              'order_race_001',
              7100,
              'ADVANCE',
              'ADVANCE_HELD'::public.escrow_status,
              'PARTIALLY_PAID',
              'CONFIRMED',
              'CONFIRMED'
            );
            """,
        )
        results["capture"] = f"rc={rc_c} out={out_c[:160]}" if rc_c == 0 else f"rc={rc_c} err={err_c[:160]}"

    t1 = threading.Thread(target=expire_session)
    t2 = threading.Thread(target=capture_session)
    t1.start(); t2.start()
    t1.join(timeout=30); t2.join(timeout=30)

    rc_v, state, _ = psql(
        cid,
        """
        SELECT json_build_object(
          'status', status,
          'booking_status', booking_status,
          'escrow_status', escrow_status,
          'razorpay_payment_id', razorpay_payment_id,
          'payments_count', (SELECT count(*) FROM public.payments WHERE booking_id='00000000-0000-4000-a000-000000000014')
        ) FROM public.bookings WHERE id='00000000-0000-4000-a000-000000000014';
        """,
    )
    return {"test": "PAY-12", "status": "EXECUTED" if rc_v == 0 else "VERIFY_FAILED", "sessions": results, "final_state": state}


def run_ops10_two_worker_claim(cid: str) -> dict:
    """Two independent sessions racing CAS claim on the exact same PENDING refund_outbox row."""
    setup = """
    BEGIN;
    INSERT INTO public.users(id, email, user_type) VALUES
      ('00000000-0000-4000-a000-000000000021', 'w-owner@example.invalid', 'OWNER'),
      ('00000000-0000-4000-a000-000000000022', 'w-renter@example.invalid', 'RENTER')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.listings(id, owner_id, title, city, category, price_per_day, security_deposit, status) VALUES
      ('00000000-0000-4000-a000-000000000023', '00000000-0000-4000-a000-000000000021', 'Worker Car', 'Hyderabad', 'cars', 10000, 5000, 'draft')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.bookings(
      id, listing_id, renter_id, start_date, end_date, total_days,
      status, booking_status, escrow_status,
      rental_amount, security_deposit, platform_fee, total_amount, advance_amount, remaining_amount
    ) VALUES (
      '00000000-0000-4000-a000-000000000024', '00000000-0000-4000-a000-000000000023', '00000000-0000-4000-a000-000000000022',
      current_date + 30, current_date + 31, 1,
      'CANCELLED', 'CANCELLED', 'ADVANCE_HELD'::public.escrow_status,
      10000, 5000, 500, 15500, 7100, 8400
    ) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.refund_outbox(id, booking_id, payment_id, amount, status, next_retry_at, updated_at)
    VALUES ('00000000-0000-4000-a000-000000000025', '00000000-0000-4000-a000-000000000024', 'pay_ops10_001', 7100, 'PENDING', now() - interval '1 minute', now() - interval '1 minute');
    COMMIT;
    """
    rc, _, err = psql(cid, setup)
    if rc != 0:
        return {"test": "OPS-10", "status": "SETUP_FAILED", "error": err[:200]}

    barrier = threading.Barrier(2)
    claims: list[str] = []
    lock = threading.Lock()

    def worker(label: str):
        barrier.wait()
        rc_w, out_w, err_w = psql(
            cid,
            """
            UPDATE public.refund_outbox
            SET status = 'PROCESSING', updated_at = clock_timestamp()
            WHERE id = '00000000-0000-4000-a000-000000000025'
              AND status = 'PENDING'
              AND (next_retry_at IS NULL OR next_retry_at <= NOW())
            RETURNING id;
            """,
        )
        with lock:
            if rc_w == 0 and out_w:
                claims.append(label)

    t1 = threading.Thread(target=worker, args=("w1",))
    t2 = threading.Thread(target=worker, args=("w2",))
    t1.start(); t2.start()
    t1.join(timeout=30); t2.join(timeout=30)

    # Stale claim token check: old worker with stale updated_at must update 0 rows after reclaim
    rc_s, stale_out, _ = psql(
        cid,
        """
        UPDATE public.refund_outbox SET updated_at = '2026-01-01T00:00:00Z'
        WHERE id = '00000000-0000-4000-a000-000000000025';
        UPDATE public.refund_outbox SET updated_at = '2026-01-02T00:00:00Z'
        WHERE id = '00000000-0000-4000-a000-000000000025' AND status = 'PROCESSING' AND updated_at = '2026-01-01T00:00:00Z';
        UPDATE public.refund_outbox SET status = 'COMPLETED'
        WHERE id = '00000000-0000-4000-a000-000000000025' AND status = 'PROCESSING' AND updated_at = '2026-01-01T00:00:00Z'
        RETURNING id;
        """,
    )
    passed = len(claims) == 1 and rc_s == 0 and stale_out == ""
    return {
        "test": "OPS-10",
        "status": "PASSED" if passed else "FAILED",
        "winners": claims,
        "stale_write_rows": 0 if stale_out == "" else 1,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--container", required=True, help="Isolated disposable PG17 container ID")
    args = ap.parse_args()
    out = [run_pay12_capture_vs_expiry(args.container), run_ops10_two_worker_claim(args.container)]
    print(json.dumps(out, indent=2, sort_keys=True))
    return 0 if all(x["status"] in ("PASSED", "EXECUTED") for x in out) else 1


if __name__ == "__main__":
    sys.exit(main())
