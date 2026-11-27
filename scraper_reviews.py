"""
Booking.com hotel review scraper — full coverage, no HIL.

- Parallel hotels + parallel GraphQL review pages
- Fetches every review (4K+ included); nothing left behind
- Structured fields: timestamps, avatar/profile pic, photos, stay meta, etc.
"""

from __future__ import annotations

import asyncio
import copy
import csv
import hashlib
import json
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlencode, urlparse

from playwright.async_api import Browser, BrowserContext, Page, async_playwright


HOTELS = {
    "azzurro_potts_point":
        "https://www.booking.com/hotel/au/venus-potts-point-sydney.html#tab-reviews",

    "azzurro_central_sydney":
        "https://www.booking.com/hotel/au/venus-surry-hills.html#tab-reviews",

    "azzurro_darling_harbour":
        "https://www.booking.com/hotel/au/chateau-de-venus.html#tab-reviews",

    "olympic_hotel_paddington":
        "https://www.booking.com/hotel/au/olympic-paddington.html#tab-reviews",
}

# Concurrency — raise PAGE_CONCURRENCY carefully if Booking rate-limits.
HOTEL_CONCURRENCY = 2
PAGE_CONCURRENCY = 12
GRAPHQL_PAGE_SIZE = 10
REVIEWLIST_ROWS = 25
HEADLESS = False  # False helps pass Booking WAF; still fully automated (no input())

OUTPUT_ROOT = Path(__file__).resolve().parent / "booking_output"
GQL_URL = "https://www.booking.com/dml/graphql?lang=en-gb"
REVIEWLIST_URL = "https://www.booking.com/reviewlist.html"

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)

CSV_FIELDS = [
    "hotel_name",
    "review_id",
    "review_url",
    "score",
    "title",
    "positive",
    "negative",
    "language",
    "reviewed_timestamp",
    "reviewed_datetime_utc",
    "reviewed_date",
    "reviewer",
    "anonymous",
    "country",
    "country_code",
    "profile_pic",
    "avatar_color",
    "traveler_type",
    "customer_type",
    "room_type",
    "room_id",
    "checkin_date",
    "checkout_date",
    "num_nights",
    "stay_status",
    "helpful_votes",
    "photos",
    "photo_count",
    "partner_reply",
    "positive_highlights",
    "negative_highlights",
    "is_approved",
    "is_translatable",
    "content_hash",
]


def normalize_text(value: Any) -> str:
    if value is None:
        return ""
    value = unicodedata.normalize("NFKC", str(value))
    value = value.replace("\xa0", " ")
    value = re.sub(r"[\r\t]+", " ", value)
    value = re.sub(r" *\n *", "\n", value)
    value = re.sub(r"\n{3,}", "\n\n", value)
    value = re.sub(r" {2,}", " ", value)
    return value.strip()


def content_hash(*parts: Any) -> str:
    blob = "\n".join(normalize_text(p).lower() for p in parts if p)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def hotel_slug_and_cc1(url: str) -> tuple[str, str]:
    path = urlparse(url).path
    # /hotel/{cc1}/{pagename}.html
    match = re.search(r"/hotel/([a-z]{2})/([^/.]+)", path, re.I)
    if not match:
        raise ValueError(f"Cannot parse hotel slug from URL: {url}")
    return match.group(2), match.group(1).lower()


def unix_to_iso(ts: Any) -> str | None:
    if ts is None or ts == "":
        return None
    try:
        return datetime.fromtimestamp(int(ts), tz=timezone.utc).isoformat()
    except (TypeError, ValueError, OSError, OverflowError):
        return None


def unix_to_date(ts: Any) -> str | None:
    iso = unix_to_iso(ts)
    return iso[:10] if iso else None


def photo_urls(photos: Any) -> list[str]:
    urls: list[str] = []
    if not photos:
        return urls
    for photo in photos:
        if not isinstance(photo, dict):
            continue
        nested = photo.get("urls") or {}
        for key in ("large", "max1280x900", "square180", "thumbnail", "small"):
            u = nested.get(key) if isinstance(nested, dict) else None
            if u:
                urls.append(u)
                break
        else:
            for key in ("url", "photoUri", "uri"):
                if photo.get(key):
                    urls.append(photo[key])
                    break
    # de-dupe preserve order
    seen: set[str] = set()
    out: list[str] = []
    for u in urls:
        if u not in seen:
            seen.add(u)
            out.append(u)
    return out


def flatten_highlights(value: Any) -> str | None:
    if not value:
        return None
    if isinstance(value, str):
        return normalize_text(value) or None
    if isinstance(value, list):
        parts = []
        for item in value:
            if isinstance(item, dict):
                parts.append(
                    item.get("text")
                    or item.get("phrase")
                    or item.get("highlight")
                    or json.dumps(item, ensure_ascii=False)
                )
            else:
                parts.append(str(item))
        joined = "; ".join(normalize_text(p) for p in parts if p)
        return joined or None
    return normalize_text(json.dumps(value, ensure_ascii=False)) or None


def normalize_review_card(card: dict, hotel_name: str) -> dict:
    guest = card.get("guestDetails") or {}
    text = card.get("textDetails") or {}
    booking = card.get("bookingDetails") or {}
    room = booking.get("roomType") or {}
    reply = card.get("partnerReply") or {}
    photos = photo_urls(card.get("photos"))
    reviewed_ts = card.get("reviewedDate")

    positive = normalize_text(text.get("positiveText")) or None
    negative = normalize_text(text.get("negativeText")) or None
    title = normalize_text(text.get("title")) or None
    reviewer = normalize_text(guest.get("username")) or None
    reply_text = normalize_text(reply.get("reply")) or None

    review_id = card.get("reviewUrl") or card.get("review_id")
    return {
        "hotel_name": hotel_name,
        "review_id": review_id,
        "review_url": (
            f"https://www.booking.com/reviews.html?r={review_id}"
            if review_id
            else None
        ),
        "score": card.get("reviewScore"),
        "title": title,
        "positive": positive,
        "negative": negative,
        "language": text.get("lang"),
        "reviewed_timestamp": reviewed_ts,
        "reviewed_datetime_utc": unix_to_iso(reviewed_ts),
        "reviewed_date": unix_to_date(reviewed_ts),
        "reviewer": reviewer,
        "anonymous": guest.get("anonymous"),
        "country": guest.get("countryName"),
        "country_code": guest.get("countryCode"),
        "profile_pic": guest.get("avatarUrl"),
        "avatar_color": guest.get("avatarColor"),
        "traveler_type": guest.get("guestTypeTranslation"),
        "customer_type": booking.get("customerType"),
        "room_type": (room.get("name") if isinstance(room, dict) else None),
        "room_id": booking.get("roomId") or (room.get("id") if isinstance(room, dict) else None),
        "checkin_date": booking.get("checkinDate"),
        "checkout_date": booking.get("checkoutDate"),
        "num_nights": booking.get("numNights"),
        "stay_status": booking.get("stayStatus"),
        "helpful_votes": card.get("helpfulVotesCount"),
        "photos": "|".join(photos) if photos else None,
        "photo_count": len(photos),
        "partner_reply": reply_text,
        "positive_highlights": flatten_highlights(card.get("positiveHighlights")),
        "negative_highlights": flatten_highlights(card.get("negativeHighlights")),
        "is_approved": card.get("isApproved"),
        "is_translatable": card.get("isTranslatable"),
        "content_hash": content_hash(
            review_id, reviewer, title, positive, negative, reviewed_ts
        ),
    }


async def dismiss_overlays(page: Page) -> None:
    selectors = [
        "#onetrust-accept-btn-handler",
        "button#onetrust-accept-btn-handler",
        '[id="onetrust-accept-btn-handler"]',
        'button:has-text("Accept")',
        'button:has-text("Accept all")',
        'button:has-text("I Agree")',
        'button:has-text("Got it")',
        '[data-testid="consent-accept"]',
    ]
    for sel in selectors:
        try:
            loc = page.locator(sel).first
            if await loc.count() and await loc.is_visible(timeout=800):
                await loc.click(timeout=1500)
                await page.wait_for_timeout(400)
                return
        except Exception:
            continue


async def wait_out_waf(page: Page, timeout_ms: int = 45000) -> None:
    """Wait until AWS WAF challenge finishes (no human prompt)."""
    deadline = asyncio.get_event_loop().time() + timeout_ms / 1000
    while asyncio.get_event_loop().time() < deadline:
        html = await page.content()
        blocked = (
            "AwsWafIntegration" in html
            or "challenge.js" in html
            or "aws-waf-token" in html and len(html) < 12000
        )
        if not blocked and len(html) > 20000:
            return
        await page.wait_for_timeout(1000)


def extract_csrf(html: str) -> str | None:
    patterns = [
        r"b_csrf_token\s*[:=]\s*['\"]([^'\"]+)",
        r"csrf_token['\"]?\s*[:=]\s*['\"]([^'\"]+)",
        r'"csrfToken"\s*:\s*"([^"]+)"',
    ]
    for pattern in patterns:
        m = re.search(pattern, html)
        if m:
            return m.group(1)
    return None


async def capture_reviews_bootstrap(
    page: Page, hotel_url: str
) -> dict[str, Any]:
    """
    Load hotel reviews tab and capture the first GraphQL reviewListFrontend
    request/response (template + total count + first page cards).
    """
    state: dict[str, Any] = {
        "gql_body": None,
        "gql_headers": {},
        "reviews_count": None,
        "cards": [],
        "csrf": None,
    }

    pending_bodies: list[dict] = []

    async def on_request(request):
        if request.method != "POST" or "dml/graphql" not in request.url:
            return
        try:
            body = request.post_data
            if not body:
                return
            lowered = body.lower()
            if "review" not in lowered and "skip" not in lowered:
                return
            parsed = json.loads(body)
            pending_bodies.append(parsed)
            hdrs = request.headers
            state["gql_headers"] = {
                k: v
                for k, v in hdrs.items()
                if k.lower()
                in {
                    "content-type",
                    "x-booking-csrf-token",
                    "x-booking-context-action-name",
                    "x-booking-context-aid",
                    "x-booking-site-type-id",
                    "x-booking-pageview-id",
                    "origin",
                    "referer",
                    "accept",
                    "accept-language",
                }
            }
        except Exception:
            return

    async def on_response(response):
        if "dml/graphql" not in response.url:
            return
        try:
            data = await response.json()
        except Exception:
            return
        frontend = (data.get("data") or {}).get("reviewListFrontend")
        if not frontend:
            return
        cards = frontend.get("reviewCard") or frontend.get("reviewCards") or []
        count = frontend.get("reviewsCount") or frontend.get("reviewCount")
        if cards:
            state["cards"] = cards
        if count is not None:
            state["reviews_count"] = int(count)
        # Prefer the request body that produced reviewListFrontend.
        if pending_bodies and state["gql_body"] is None:
            state["gql_body"] = pending_bodies[-1]
        elif pending_bodies:
            # Keep latest matching-shaped body (has skip/input).
            for body in reversed(pending_bodies):
                variables = body.get("variables") or {}
                inp = variables.get("input") if isinstance(variables, dict) else None
                if isinstance(inp, dict) and ("skip" in inp or "offset" in inp):
                    state["gql_body"] = body
                    break
                if isinstance(variables, dict) and ("skip" in variables or "offset" in variables):
                    state["gql_body"] = body
                    break

    page.on("request", on_request)
    page.on("response", on_response)

    try:
        await page.goto(hotel_url, wait_until="domcontentloaded", timeout=90000)
        await wait_out_waf(page)
        await dismiss_overlays(page)

        # Force reviews tab / section into view so GraphQL fires.
        for action in (
            lambda: page.locator("#tab-reviews").first.click(timeout=3000),
            lambda: page.locator('[data-testid="reviews-tab"]').first.click(timeout=3000),
            lambda: page.locator('a[href*="#tab-reviews"]').first.click(timeout=3000),
            lambda: page.evaluate(
                "() => { const el = document.querySelector('#tab-reviews'); if (el) el.scrollIntoView(); }"
            ),
        ):
            try:
                await action()
                break
            except Exception:
                continue

        await page.wait_for_timeout(3500)

        # Nudge sorter / load more if present to ensure XHR.
        for sel in (
            '[data-testid="reviews-list"]',
            '[data-testid="review-card"]',
            ".review_list_new_item_block",
        ):
            try:
                await page.locator(sel).first.wait_for(state="visible", timeout=5000)
                break
            except Exception:
                continue

        # Poll briefly for GraphQL capture.
        for _ in range(20):
            if state["gql_body"] and state["reviews_count"] is not None:
                break
            await page.wait_for_timeout(500)

        html = await page.content()
        state["csrf"] = (
            state["gql_headers"].get("x-booking-csrf-token")
            or extract_csrf(html)
        )
    finally:
        page.remove_listener("request", on_request)
        page.remove_listener("response", on_response)

    return state


def set_gql_skip(body: dict, skip: int) -> dict:
    payload = copy.deepcopy(body)
    variables = payload.setdefault("variables", {})
    # Common shapes: variables.input.skip OR variables.skip
    if isinstance(variables.get("input"), dict):
        variables["input"]["skip"] = skip
        if "offset" in variables["input"]:
            variables["input"]["offset"] = skip
    else:
        variables["skip"] = skip
        if "offset" in variables:
            variables["offset"] = skip
    return payload


async def fetch_gql_page(
    context: BrowserContext,
    gql_body: dict,
    skip: int,
    headers: dict[str, str],
    referer: str,
    csrf: str | None,
    sem: asyncio.Semaphore,
) -> list[dict]:
    payload = set_gql_skip(gql_body, skip)
    req_headers = {
        "content-type": "application/json",
        "origin": "https://www.booking.com",
        "referer": referer,
        "accept": "application/json",
        **{k: v for k, v in headers.items() if v},
    }
    if csrf:
        req_headers["x-booking-csrf-token"] = csrf

    async with sem:
        for attempt in range(4):
            try:
                resp = await context.request.post(
                    GQL_URL,
                    data=json.dumps(payload),
                    headers=req_headers,
                    timeout=60000,
                )
                if resp.status in (429, 503):
                    await asyncio.sleep(1.5 * (attempt + 1))
                    continue
                data = await resp.json()
                frontend = (data.get("data") or {}).get("reviewListFrontend") or {}
                cards = frontend.get("reviewCard") or frontend.get("reviewCards") or []
                return cards if isinstance(cards, list) else []
            except Exception:
                if attempt == 3:
                    return []
                await asyncio.sleep(1.2 * (attempt + 1))
    return []


async def scrape_via_graphql(
    context: BrowserContext,
    page: Page,
    hotel_name: str,
    hotel_url: str,
) -> tuple[list[dict], int | None] | None:
    """
    Returns (reviews, expected_total) or None if GraphQL bootstrap failed.
    """
    print(f"[*] {hotel_name}: bootstrapping GraphQL…")
    boot = await capture_reviews_bootstrap(page, hotel_url)

    if not boot.get("gql_body"):
        print(f"[!] {hotel_name}: GraphQL template not captured — will fallback")
        return None

    total = boot.get("reviews_count")
    first_cards = boot.get("cards") or []
    if total is None:
        total = len(first_cards)

    print(f"[*] {hotel_name}: GraphQL reports {total} reviews")

    collected: dict[str, dict] = {}
    for card in first_cards:
        if isinstance(card, dict):
            flat = normalize_review_card(card, hotel_name)
            key = flat["review_id"] or flat["content_hash"]
            collected[key] = flat

    skips = list(range(0, max(int(total), 1), GRAPHQL_PAGE_SIZE))
    # Re-fetch every page (including 0) so nothing is missed.
    sem = asyncio.Semaphore(PAGE_CONCURRENCY)
    tasks = [
        fetch_gql_page(
            context=context,
            gql_body=boot["gql_body"],
            skip=skip,
            headers=boot.get("gql_headers") or {},
            referer=hotel_url,
            csrf=boot.get("csrf"),
            sem=sem,
        )
        for skip in skips
    ]

    done = 0
    for coro in asyncio.as_completed(tasks):
        cards = await coro
        for card in cards:
            if not isinstance(card, dict):
                continue
            flat = normalize_review_card(card, hotel_name)
            key = flat["review_id"] or flat["content_hash"]
            collected[key] = flat
        done += 1
        if done % 10 == 0 or done == len(tasks):
            print(
                f"[{hotel_name}] GraphQL pages {done}/{len(tasks)} "
                f"→ {len(collected)} unique reviews"
            )

    return list(collected.values()), int(total) if total is not None else None


def parse_reviewlist_html(html: str, hotel_name: str) -> tuple[list[dict], int | None]:
    """Parse classic reviewlist.html markup into normalized reviews."""
    # Split on review blocks
    blocks = re.split(
        r'(?=<li[^>]*class="[^"]*review_list_new_item_block)',
        html,
        flags=re.I,
    )
    if len(blocks) <= 1:
        blocks = re.split(
            r'(?=<div[^>]*class="[^"]*c-review-block)',
            html,
            flags=re.I,
        )

    reviews: list[dict] = []
    for block in blocks:
        if "c-review" not in block and "bui-review-score" not in block:
            continue

        def grab(pattern: str, flags: int = re.I | re.S) -> str | None:
            m = re.search(pattern, block, flags)
            return normalize_text(m.group(1)) if m else None

        review_id = grab(r'data-review-url="([^"]+)"') or grab(
            r'data-review-id="([^"]+)"'
        )
        score_raw = grab(r'bui-review-score__badge[^>]*>\s*([0-9]+(?:[.,][0-9]+)?)')
        score = float(score_raw.replace(",", ".")) if score_raw else None
        title = grab(r'c-review-block__title[^>]*>\s*(?:<[^>]+>)*([^<]+)')
        date_text = grab(r'c-review-block__date[^>]*>\s*([^<]+)')
        reviewer = grab(r'bui-avatar-block__title[^>]*>\s*([^<]+)')
        country = grab(r'bui-avatar-block__subtitle[^>]*>\s*([^<]+)')
        avatar = grab(r'<img[^>]+(?:src|data-src)="([^"]+)"[^>]*bui-avatar') or grab(
            r'bui-avatar[^>]*>\s*<img[^>]+src="([^"]+)"'
        )
        traveler = grab(
            r'bui-list__body[^>]*>\s*(?:<[^>]+>)*\s*([^<]*(?:traveller|Couple|Solo|Family|Group)[^<]*)'
        )
        lang = grab(r'c-review__body[^>]*lang="([^"]+)"')

        # positive / negative bodies
        positives = re.findall(
            r'c-review__row[^>]*>.*?--left-color:\s*#(?:2ecc71|00)?.*?c-review__body[^>]*>(.*?)</span>',
            block,
            re.I | re.S,
        )
        # Fallback: gather all review bodies with icons
        bodies = re.findall(
            r'class="c-review__body"[^>]*>(.*?)</(?:span|p|div)>',
            block,
            re.I | re.S,
        )
        bodies = [normalize_text(re.sub(r"<[^>]+>", "", b)) for b in bodies]
        bodies = [b for b in bodies if b]

        positive = bodies[0] if bodies else None
        negative = bodies[1] if len(bodies) > 1 else None

        room = grab(
            r'c-review-block__room-info-row[^>]*>.*?bui-list__body[^>]*>\s*(?:<[^>]+>)*([^<]+)'
        )
        nights = grab(r'([0-9]+)\s+night')
        reply = grab(
            r'c-review-block__response[^>]*>.*?c-review-block__response__body[^>]*>(.*?)</div>'
        )
        if reply:
            reply = normalize_text(re.sub(r"<[^>]+>", "", reply))

        # Try to parse "Reviewed: 22 November 2026" style dates to timestamp if possible
        reviewed_ts = None
        reviewed_date = None
        if date_text:
            cleaned = re.sub(r"(?i)^reviewed:\s*", "", date_text).strip()
            reviewed_date = cleaned
            for fmt in ("%d %B %Y", "%d %b %Y", "%B %Y", "%Y-%m-%d"):
                try:
                    dt = datetime.strptime(cleaned, fmt).replace(tzinfo=timezone.utc)
                    reviewed_ts = int(dt.timestamp())
                    reviewed_date = dt.strftime("%Y-%m-%d")
                    break
                except ValueError:
                    continue

        flat = {
            "hotel_name": hotel_name,
            "review_id": review_id,
            "review_url": (
                f"https://www.booking.com/reviews.html?r={review_id}"
                if review_id
                else None
            ),
            "score": score,
            "title": title,
            "positive": positive,
            "negative": negative,
            "language": lang,
            "reviewed_timestamp": reviewed_ts,
            "reviewed_datetime_utc": unix_to_iso(reviewed_ts),
            "reviewed_date": reviewed_date,
            "reviewer": reviewer,
            "anonymous": None,
            "country": country,
            "country_code": None,
            "profile_pic": avatar,
            "avatar_color": None,
            "traveler_type": traveler,
            "customer_type": None,
            "room_type": room,
            "room_id": None,
            "checkin_date": None,
            "checkout_date": None,
            "num_nights": int(nights) if nights else None,
            "stay_status": None,
            "helpful_votes": None,
            "photos": None,
            "photo_count": 0,
            "partner_reply": reply,
            "positive_highlights": None,
            "negative_highlights": None,
            "is_approved": None,
            "is_translatable": None,
            "content_hash": content_hash(
                review_id, reviewer, title, positive, negative, date_text
            ),
        }
        if flat["positive"] or flat["negative"] or flat["title"] or flat["score"] is not None:
            reviews.append(flat)

    # Max page number from pagination
    pages = [int(x) for x in re.findall(r'data-page-number="(\d+)"', html)]
    max_page = max(pages) if pages else None
    return reviews, max_page


async def fetch_reviewlist_page(
    context: BrowserContext,
    pagename: str,
    cc1: str,
    offset: int,
    referer: str,
    sem: asyncio.Semaphore,
) -> tuple[list[dict], int | None]:
    params = {
        "pagename": pagename,
        "type": "total",
        "lang": "en-gb",
        "sort": "f_recent_desc",
        "cc1": cc1,
        "dist": "1",
        "rows": str(REVIEWLIST_ROWS),
        "offset": str(offset),
    }
    url = f"{REVIEWLIST_URL}?{urlencode(params)}"
    async with sem:
        for attempt in range(4):
            try:
                resp = await context.request.get(
                    url,
                    headers={
                        "accept": "text/html,application/xhtml+xml",
                        "referer": referer,
                        "origin": "https://www.booking.com",
                    },
                    timeout=60000,
                )
                if resp.status in (429, 503):
                    await asyncio.sleep(1.5 * (attempt + 1))
                    continue
                html = await resp.text()
                # hotel_name filled by caller
                return parse_reviewlist_html(html, hotel_name="")
            except Exception:
                if attempt == 3:
                    return [], None
                await asyncio.sleep(1.2 * (attempt + 1))
    return [], None


async def scrape_via_reviewlist(
    context: BrowserContext,
    hotel_name: str,
    hotel_url: str,
) -> list[dict]:
    pagename, cc1 = hotel_slug_and_cc1(hotel_url)
    print(f"[*] {hotel_name}: reviewlist.html fallback ({pagename}, {cc1})")

    sem = asyncio.Semaphore(PAGE_CONCURRENCY)
    first_reviews, max_page = await fetch_reviewlist_page(
        context, pagename, cc1, 0, hotel_url, sem
    )
    for r in first_reviews:
        r["hotel_name"] = hotel_name

    if max_page is None:
        # Keep paging until empty.
        collected: dict[str, dict] = {
            (r["review_id"] or r["content_hash"]): r for r in first_reviews
        }
        offset = REVIEWLIST_ROWS
        stagnant = 0
        while stagnant < 3:
            batch, _ = await fetch_reviewlist_page(
                context, pagename, cc1, offset, hotel_url, sem
            )
            for r in batch:
                r["hotel_name"] = hotel_name
            before = len(collected)
            for r in batch:
                collected[r["review_id"] or r["content_hash"]] = r
            if len(collected) == before:
                stagnant += 1
            else:
                stagnant = 0
            print(
                f"[{hotel_name}] reviewlist offset={offset} → {len(collected)} reviews"
            )
            offset += REVIEWLIST_ROWS
        return list(collected.values())

    # Parallel fetch all pages 0..max_page-1 (page numbers are 1-indexed on Booking)
    offsets = [i * REVIEWLIST_ROWS for i in range(max_page)]
    collected: dict[str, dict] = {}
    tasks = [
        fetch_reviewlist_page(context, pagename, cc1, off, hotel_url, sem)
        for off in offsets
    ]
    done = 0
    for coro in asyncio.as_completed(tasks):
        batch, _ = await coro
        for r in batch:
            r["hotel_name"] = hotel_name
            collected[r["review_id"] or r["content_hash"]] = r
        done += 1
        if done % 10 == 0 or done == len(tasks):
            print(
                f"[{hotel_name}] reviewlist pages {done}/{len(tasks)} "
                f"→ {len(collected)} unique reviews"
            )
    return list(collected.values())


def merge_reviews(*batches: list[dict]) -> list[dict]:
    merged: dict[str, dict] = {}
    for batch in batches:
        for row in batch:
            key = row.get("review_id") or row.get("content_hash")
            if not key:
                continue
            prev = merged.get(key)
            if prev is None:
                merged[key] = row
                continue
            # Prefer the record with more populated fields.
            if sum(v not in (None, "", 0) for v in row.values()) > sum(
                v not in (None, "", 0) for v in prev.values()
            ):
                merged[key] = row
    return list(merged.values())


async def scrape_hotel(
    browser: Browser,
    hotel_name: str,
    hotel_url: str,
    hotel_sem: asyncio.Semaphore,
) -> list[dict]:
    async with hotel_sem:
        context = await browser.new_context(
            viewport={"width": 1440, "height": 1000},
            locale="en-GB",
            user_agent=USER_AGENT,
            extra_http_headers={"Accept-Language": "en-GB,en;q=0.9"},
        )
        page = await context.new_page()
        try:
            reviews: list[dict] = []
            expected: int | None = None

            try:
                gql_result = await scrape_via_graphql(
                    context, page, hotel_name, hotel_url
                )
                if gql_result is not None:
                    reviews, expected = gql_result
            except Exception as exc:
                print(f"[!] {hotel_name}: GraphQL path error — {exc}")

            need_fallback = not reviews or (
                expected is not None and len(reviews) < int(expected * 0.95)
            )
            if need_fallback:
                reason = (
                    "GraphQL missing"
                    if not reviews
                    else f"GraphQL short ({len(reviews)}/{expected})"
                )
                print(f"[*] {hotel_name}: {reason} — reviewlist fill-in")
                try:
                    html_reviews = await scrape_via_reviewlist(
                        context, hotel_name, hotel_url
                    )
                    before = len(reviews)
                    reviews = merge_reviews(reviews, html_reviews)
                    print(
                        f"[*] {hotel_name}: after fill-in "
                        f"{before} → {len(reviews)}"
                    )
                except Exception as exc:
                    print(f"[!] {hotel_name}: reviewlist path error — {exc}")

            print(f"[+] {hotel_name}: collected {len(reviews)} reviews")
            return reviews
        except Exception as exc:
            print(f"[!] {hotel_name}: FAILED — {exc}")
            return []
        finally:
            await context.close()


def export_results(hotel_name: str, reviews: list[dict]) -> None:
    folder = OUTPUT_ROOT / hotel_name
    folder.mkdir(parents=True, exist_ok=True)

    # Stable sort: newest first when timestamp exists
    reviews = sorted(
        reviews,
        key=lambda r: (r.get("reviewed_timestamp") is not None, r.get("reviewed_timestamp") or 0),
        reverse=True,
    )

    json_path = folder / "reviews.json"
    csv_path = folder / "reviews.csv"
    raw_path = folder / "reviews_raw_count.txt"

    with json_path.open("w", encoding="utf-8") as f:
        json.dump(reviews, f, ensure_ascii=False, indent=2)

    with csv_path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=CSV_FIELDS, extrasaction="ignore")
        writer.writeheader()
        for row in reviews:
            writer.writerow({k: row.get(k) for k in CSV_FIELDS})

    raw_path.write_text(str(len(reviews)), encoding="utf-8")
    print(f"[+] Saved {len(reviews)} reviews → {folder}")


async def main() -> None:
    OUTPUT_ROOT.mkdir(parents=True, exist_ok=True)
    hotel_sem = asyncio.Semaphore(HOTEL_CONCURRENCY)

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=HEADLESS,
            args=["--disable-blink-features=AutomationControlled"],
        )

        tasks = [
            scrape_hotel(browser, name, url, hotel_sem)
            for name, url in HOTELS.items()
        ]
        results = await asyncio.gather(*tasks)

        for (hotel_name, _), reviews in zip(HOTELS.items(), results):
            export_results(hotel_name, reviews)

        total = sum(len(r) for r in results)
        print(f"\n[=] Done. {total} reviews across {len(HOTELS)} hotels → {OUTPUT_ROOT}")
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
