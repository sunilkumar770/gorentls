"""Local-only synthetic booking flow smoke script.

Requires explicit synthetic test environment variables, restricts requests
to an approved local loopback fixture (http://<loopback>[:port]/api),
disables proxy/netrc lookup and HTTP redirects, and performs zero network
activity or side effects on import.
"""

from __future__ import annotations

from datetime import date
import hashlib
import hmac
import os
import time
from typing import TYPE_CHECKING, Any, Mapping
from urllib.parse import urlparse

if TYPE_CHECKING:
    import requests

ALLOWED_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
APPROVED_API_PREFIX = "/api"
REQUIRED_ENV_VARS = (
    "TEST_BASE_URL",
    "TEST_RAZORPAY_SECRET",
    "TEST_OWNER_EMAIL",
    "TEST_OWNER_PASSWORD",
    "TEST_RENTER_EMAIL",
    "TEST_RENTER_PASSWORD",
    "TEST_START_DATE",
    "TEST_END_DATE",
)
REQUEST_TIMEOUT_SECONDS = 15


def validate_base_url(base_url: str) -> str:
    """Allow only explicit local loopback http URLs targeting /api with no userinfo/query/fragment."""
    raw = (base_url or "").strip()
    if not raw:
        raise ValueError("TEST_BASE_URL must be explicitly set to a local loopback fixture URL.")
    parsed = urlparse(raw)
    if parsed.scheme != "http":
        raise ValueError("TEST_BASE_URL must use http:// against a local loopback host.")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("TEST_BASE_URL must not contain embedded credentials.")
    if parsed.query or parsed.fragment:
        raise ValueError("TEST_BASE_URL must not contain query parameters or fragments.")
    hostname = (parsed.hostname or "").lower()
    if hostname not in ALLOWED_LOOPBACK_HOSTS:
        raise ValueError(
            f"Refusing non-loopback target host {hostname!r}; allowed: {sorted(ALLOWED_LOOPBACK_HOSTS)}."
        )
    normalized_path = parsed.path.rstrip("/")
    if normalized_path != APPROVED_API_PREFIX:
        raise ValueError(f"TEST_BASE_URL path must be {APPROVED_API_PREFIX!r}.")
    return raw.rstrip("/")


def validate_date_range(start_date: str, end_date: str) -> tuple[str, str]:
    """Validate explicit ISO YYYY-MM-DD start/end dates with start < end."""
    start = date.fromisoformat(start_date.strip())
    end = date.fromisoformat(end_date.strip())
    if end <= start:
        raise ValueError("TEST_END_DATE must be strictly after TEST_START_DATE.")
    return start.isoformat(), end.isoformat()


def load_test_config(env: Mapping[str, str] | None = None) -> dict[str, str]:
    """Load explicit synthetic test configuration and fail closed on missing/invalid settings."""
    source = os.environ if env is None else env
    missing = [name for name in REQUIRED_ENV_VARS if not (source.get(name) or "").strip()]
    if missing:
        raise RuntimeError(
            f"Missing required isolated test environment variable(s): {', '.join(missing)}"
        )

    base_url = validate_base_url(source["TEST_BASE_URL"])
    start_date, end_date = validate_date_range(source["TEST_START_DATE"], source["TEST_END_DATE"])
    return {
        "base_url": base_url,
        "razorpay_secret": source["TEST_RAZORPAY_SECRET"].strip(),
        "owner_email": source["TEST_OWNER_EMAIL"].strip(),
        "owner_password": source["TEST_OWNER_PASSWORD"],
        "renter_email": source["TEST_RENTER_EMAIL"].strip(),
        "renter_password": source["TEST_RENTER_PASSWORD"],
        "start_date": start_date,
        "end_date": end_date,
    }


def create_local_session() -> requests.Session:
    """Create a requests Session that ignores proxy/netrc environment settings."""
    import requests

    session = requests.Session()
    session.trust_env = False
    return session


def local_request(
    session: requests.Session,
    method: str,
    base_url: str,
    path: str,
    **kwargs: Any,
) -> requests.Response:
    """Perform a single local loopback HTTP request with redirects unconditionally disabled."""
    safe_base = validate_base_url(base_url)
    if not path.startswith("/") or path.startswith("//"):
        raise ValueError("Request path must start with a single '/'.")
    target_url = f"{safe_base}{path}"
    kwargs.pop("allow_redirects", None)
    kwargs.setdefault("timeout", REQUEST_TIMEOUT_SECONDS)

    resp = session.request(method, target_url, allow_redirects=False, **kwargs)
    if resp.is_redirect or resp.is_permanent_redirect or 300 <= resp.status_code < 400:
        raise RuntimeError(
            f"Refusing HTTP redirect ({resp.status_code}) on {method} {path}."
        )
    return resp


def login(session: requests.Session, base_url: str, email: str, password: str) -> str:
    resp = local_request(
        session,
        "POST",
        base_url,
        "/auth/login",
        json={"email": email, "password": password},
    )
    if resp.status_code != 200:
        raise RuntimeError(f"Login failed with status {resp.status_code}")
    return resp.json()["accessToken"]


def main() -> None:
    cfg = load_test_config()
    base_url = cfg["base_url"]
    razorpay_secret = cfg["razorpay_secret"]
    start_date = cfg["start_date"]
    end_date = cfg["end_date"]

    with create_local_session() as session:
        print("Logging in...")
        owner_token = login(session, base_url, cfg["owner_email"], cfg["owner_password"])
        renter_token = login(session, base_url, cfg["renter_email"], cfg["renter_password"])

        print("1. Creating Listing...")
        listing_payload = {
            "title": "API Flow Test Bike",
            "description": "A bike for testing complete flow.",
            "pricePerDay": 1000.0,
            "securityDeposit": 200.0,
            "location": "Test Area",
            "city": "Bangalore",
            "category": "BIKES",
            "condition": "EXCELLENT",
            "rules": "No stunts",
            "latitude": 12.9716,
            "longitude": 77.5946,
            "type": "DAILY",
        }
        headers_owner = {"Authorization": f"Bearer {owner_token}", "Content-Type": "application/json"}
        resp = local_request(session, "POST", base_url, "/listings", json=listing_payload, headers=headers_owner)
        if resp.status_code not in (200, 201):
            raise RuntimeError(f"Listing creation failed with status {resp.status_code}")
        listing_id = resp.json()["id"]
        print(f"Listing created: {listing_id}")

        print("2. Publishing Listing...")
        resp = local_request(session, "PATCH", base_url, f"/listings/{listing_id}/publish", headers=headers_owner)
        resp.raise_for_status()

        headers_renter = {"Authorization": f"Bearer {renter_token}", "Content-Type": "application/json"}

        print("2.5 Requesting Quote...")
        resp = local_request(
            session,
            "GET",
            base_url,
            "/payments/quote",
            params={"listingId": listing_id, "startDate": start_date, "endDate": end_date},
            headers=headers_renter,
        )
        resp.raise_for_status()
        quote_id = resp.json()["quote_id"]
        print(f"Quote received: {quote_id}")

        print("3. Creating Booking (Renter)...")
        booking_payload = {
            "listingId": listing_id,
            "startDate": start_date,
            "endDate": end_date,
            "quoteId": quote_id,
            "idempotencyKey": f"test-key-{int(time.time())}",
        }
        resp = local_request(session, "POST", base_url, "/bookings", json=booking_payload, headers=headers_renter)
        resp.raise_for_status()
        booking = resp.json()
        booking_id = booking["id"]
        print(f"Booking created: {booking_id}, Status: {booking['status']}, Escrow: {booking['escrowStatus']}")

        print("4. Confirming Booking (Owner)...")
        resp = local_request(session, "POST", base_url, f"/bookings/{booking_id}/confirm", headers=headers_owner)
        resp.raise_for_status()
        booking = resp.json()
        print(f"Booking confirmed. Status: {booking['status']}")

        print("5. Creating Razorpay Order (Renter)...")
        resp = local_request(
            session,
            "POST",
            base_url,
            "/payments/order",
            json={"bookingId": booking_id, "paymentKind": "ADVANCE"},
            headers=headers_renter,
        )
        resp.raise_for_status()
        razorpay_order_id = resp.json()["id"]
        print(f"Order created: {razorpay_order_id}")

        print("6. Simulating Razorpay Payment Confirmation...")
        razorpay_payment_id = f"pay_{int(time.time())}"
        payload = f"{razorpay_order_id}|{razorpay_payment_id}"
        signature = hmac.new(
            razorpay_secret.encode("utf-8"),
            msg=payload.encode("utf-8"),
            digestmod=hashlib.sha256,
        ).hexdigest()

        confirm_payload = {
            "bookingId": booking_id,
            "paymentKind": "ADVANCE",
            "razorpayOrderId": razorpay_order_id,
            "razorpayPaymentId": razorpay_payment_id,
            "razorpaySignature": signature,
        }
        resp = local_request(session, "POST", base_url, "/payments/confirm", json=confirm_payload, headers=headers_renter)
        resp.raise_for_status()
        print(f"Payment confirm status: {resp.status_code}")

        print("7. Fetching Escrow Summary...")
        resp = local_request(session, "GET", base_url, f"/payments/escrow/{booking_id}", headers=headers_renter)
        resp.raise_for_status()
        print(f"Escrow summary status: {resp.status_code}")


if __name__ == "__main__":
    main()
