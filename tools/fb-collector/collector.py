#!/usr/bin/env python3
"""
Postmill Facebook Competitor Collector (CLI + Hardened Internal HTTP Sidecar).

Wraps `facebook-gql-scraper==0.13.0` (MIT License — https://github.com/XD-MHLOO/facebook-gql-scraper)
to collect normalized competitor intelligence directly into Postmill:
  - mode="page"       : Public or authorized Facebook Page/Profile posts + engagement counts
  - mode="group"      : Public or authorized Facebook Group posts + engagement counts
  - mode="ad_library" : Facebook Ad Library active competitor ads (by page_id and/or query)
  - mode="verify"     : Verify connectivity & resolve target Page/Group/Ad Library metadata

Security controls:
  - Mandatory shared secret (`FB_COLLECTOR_SECRET`, >= 16 chars) verified via constant-time
    `hmac.compare_digest` for all deployed HTTP sidecar mutations (`/collect`, `/verify`, `/purge-state`).
  - Per-organization + auth-mode state-cache isolation (`state_<anon|auth>_<orgHash>.json`, mode 0600)
    so `fb_dtsg` session tokens never leak across organizations or into anonymous caches.
  - Optional session cookies JSON is passed via stdin (CLI) or authenticated request body (sidecar),
    written ONLY to a mode-0600 temp file tracked for `finally` + `atexit` + `SIGTERM/SIGINT` cleanup.
  - Strict input validation (Facebook host allowlist, ISO country regex, mode allowlist, 256 KB body cap).
  - Secret redaction on all errors/logs and bounded concurrency semaphore (default 2).
"""

from __future__ import annotations

import argparse
import atexit
import datetime
import hashlib
import hmac
import json
import os
import re
import signal
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List, Optional, Set
from urllib.parse import parse_qs, urlparse

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

import facebook_gql_scraper as fgs


DEFAULT_STATE_DIR = os.environ.get(
    "FB_COLLECTOR_STATE_DIR",
    os.path.join(tempfile.gettempdir(), "postmill_fb_gql_states"),
)
MAX_BODY_BYTES = 262_144  # 256 KiB
MAX_CONCURRENCY = max(1, min(int(os.environ.get("FB_COLLECTOR_MAX_CONCURRENCY", "2")), 8))
VALID_MODES = frozenset({"page", "group", "ad_library", "verify"})
VALID_TARGET_MODES = frozenset({"page", "group", "ad_library"})
VALID_ACTIVE_STATUSES = frozenset({"ACTIVE", "INACTIVE", "ALL"})
ALLOWED_FB_HOST_SUFFIXES = (
    "facebook.com",
    "fb.com",
    "fb.watch",
)

_ACTIVE_TMP_FILES: Set[str] = set()
_TMP_LOCK = threading.Lock()
_JOB_SEMAPHORE = threading.BoundedSemaphore(MAX_CONCURRENCY)


def _cleanup_active_tmp_files() -> None:
    with _TMP_LOCK:
        paths = list(_ACTIVE_TMP_FILES)
        _ACTIVE_TMP_FILES.clear()
    for p in paths:
        try:
            if os.path.exists(p):
                os.remove(p)
        except OSError:
            pass


def _sweep_stale_cookie_tmp_files(max_age_seconds: int = 600) -> None:
    """Remove any orphaned `pm_fb_ck_*.json` files left by an earlier hard-killed process."""
    tmp_dir = tempfile.gettempdir()
    cutoff = time.time() - max_age_seconds
    try:
        for name in os.listdir(tmp_dir):
            if name.startswith("pm_fb_ck_") and name.endswith(".json"):
                full = os.path.join(tmp_dir, name)
                try:
                    if os.path.isfile(full) and os.path.getmtime(full) < cutoff:
                        os.remove(full)
                except OSError:
                    pass
    except OSError:
        pass


def _handle_shutdown_signal(signum: int, _frame: Any) -> None:
    _cleanup_active_tmp_files()
    raise SystemExit(128 + signum)


atexit.register(_cleanup_active_tmp_files)
for _sig in (signal.SIGINT, signal.SIGTERM):
    try:
        signal.signal(_sig, _handle_shutdown_signal)
    except (ValueError, OSError):
        pass


def redact_secrets(text: str) -> str:
    """Scrub potential Facebook session cookies, tokens, or Authorization headers from error text."""
    if not text:
        return ""
    scrubbed = str(text)
    # Strip Bearer tokens
    scrubbed = re.sub(r"(?i)(Bearer\s+)[A-Za-z0-9._\-+/=]+", r"\1[REDACTED]", scrubbed)
    # Strip Cookie key=value pairs for sensitive Facebook cookies
    scrubbed = re.sub(
        r"(?i)\b(c_user|xs|fr|datr|sb|wd|spin|fb_dtsg|lsd|access_token)\s*[:=]\s*['\"]?[^'\",;\s\}]+['\"]?",
        r"\1=[REDACTED]",
        scrubbed,
    )
    # Strip JSON value fields that may contain cookie tokens
    scrubbed = re.sub(
        r'(?i)("value"\s*:\s*)"[^"]+"',
        r'\1"[REDACTED]"',
        scrubbed,
    )
    return scrubbed[:1000]


def resolve_isolated_state_file(org_id: str, is_authenticated: bool) -> str:
    """
    Compute an isolated state cache path per organization & auth mode.
    Prevents authenticated `fb_dtsg` tokens from leaking across tenants or into anonymous caches.
    """
    state_dir = DEFAULT_STATE_DIR
    os.makedirs(state_dir, mode=0o700, exist_ok=True)
    try:
        os.chmod(state_dir, 0o700)
    except OSError:
        pass

    norm_org = (org_id or "default").strip()
    bucket = "auth" if is_authenticated else "anon"
    digest = hashlib.sha256(f"{bucket}:{norm_org}".encode("utf-8")).hexdigest()[:24]
    return os.path.join(state_dir, f"state_{bucket}_{digest}.json")


def purge_org_auth_state(org_id: str) -> bool:
    path = resolve_isolated_state_file(org_id, is_authenticated=True)
    if os.path.exists(path):
        try:
            os.remove(path)
            return True
        except OSError:
            return False
    return False


def _enforce_state_file_permissions(path: str) -> None:
    if path and os.path.exists(path):
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass


def validate_target_input(target: str) -> None:
    if not target:
        return
    if len(target) > 512:
        raise ValueError("Target exceeds maximum length (512 chars)")
    if target.startswith("http://") or target.startswith("https://"):
        parsed = urlparse(target)
        host = (parsed.hostname or "").lower().rstrip(".")
        if not any(
            host == suffix or host.endswith(f".{suffix}")
            for suffix in ALLOWED_FB_HOST_SUFFIXES
        ):
            raise ValueError(
                "Target URL must point to a facebook.com, fb.com, or fb.watch host"
            )
    elif "://" in target:
        raise ValueError("Unsupported URL scheme in target")


def parse_target_identifier(target: str) -> Dict[str, Optional[str]]:
    raw = (target or "").strip()
    if not raw:
        return {"id": None, "username": None, "group_id": None}

    validate_target_input(raw)

    if raw.isdigit():
        return {"id": raw, "username": None, "group_id": raw}

    if raw.startswith("http://") or raw.startswith("https://"):
        parsed = urlparse(raw)
        qs = parse_qs(parsed.query)
        segments = [s for s in parsed.path.split("/") if s]
        if segments and segments[0] == "groups" and len(segments) >= 2:
            seg = segments[1]
            return {
                "id": seg if seg.isdigit() else None,
                "username": None if seg.isdigit() else seg,
                "group_id": seg,
            }
        if segments and segments[0] == "profile.php" and "id" in qs:
            uid = qs["id"][0]
            return {"id": uid, "username": None, "group_id": None}
        if segments:
            seg = segments[0]
            return {
                "id": seg if seg.isdigit() else None,
                "username": None if seg.isdigit() else seg,
                "group_id": None,
            }

    return {"id": None, "username": raw.lstrip("@"), "group_id": raw}


def epoch_to_iso(value: Any) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, datetime.datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=datetime.timezone.utc)
        return value.isoformat()
    try:
        ts = int(value)
        if ts > 1e12:
            ts = ts // 1000
        if ts > 0:
            return datetime.datetime.fromtimestamp(
                ts, tz=datetime.timezone.utc
            ).isoformat()
    except (TypeError, ValueError, OSError):
        pass
    return None


def safe_int(value: Any) -> Optional[int]:
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return int(value) if value >= 0 else None
    if isinstance(value, str):
        m = re.match(r"^\s*(\d+(?:[.,]\d+)?)\s*([kKmMbB])?\s*$", value)
        if not m:
            return None
        num = float(m.group(1).replace(",", "."))
        suffix = (m.group(2) or "").lower()
        mult = {"k": 1000, "m": 1_000_000, "b": 1_000_000_000}.get(suffix, 1)
        return int(round(num * mult))
    return None


def extract_media_urls(obj: Any) -> List[str]:
    urls: List[str] = []

    def walk(node: Any, depth: int = 0) -> None:
        if node is None or depth > 4:
            return
        if isinstance(node, str):
            if re.match(r"^https?://", node, re.I) and any(
                ext in node.lower()
                for ext in (".jpg", ".jpeg", ".png", ".webp", ".mp4", "scontent", "fbcdn")
            ):
                urls.append(node)
            return
        if isinstance(node, (list, tuple, set)):
            for item in node:
                walk(item, depth + 1)
            return
        if isinstance(node, dict):
            for k, v in node.items():
                if k in (
                    "image_url",
                    "video_url",
                    "preview_image_url",
                    "original_image_url",
                    "resized_image_url",
                    "uri",
                    "url",
                ) and isinstance(v, str):
                    if re.match(r"^https?://", v, re.I) and "facebook.com/photo" not in v:
                        urls.append(v)
                else:
                    walk(v, depth + 1)
            return
        for attr in (
            "image_url",
            "video_url",
            "preview_image_url",
            "original_image_url",
            "resized_image_url",
            "attachments",
            "media",
            "images",
            "videos",
            "cards",
            "extra_images",
            "extra_videos",
            "image",
            "video",
        ):
            if hasattr(node, attr):
                try:
                    walk(getattr(node, attr), depth + 1)
                except Exception:
                    pass

    walk(obj)
    deduped: List[str] = []
    seen = set()
    for u in urls:
        if u not in seen:
            seen.add(u)
            deduped.append(u)
    return deduped[:10]


def normalize_post(
    post: Any, default_author: Optional[str], default_author_url: Optional[str]
) -> Optional[Dict[str, Any]]:
    text = (getattr(post, "text", None) or "").strip()
    title = (getattr(post, "title", None) or "").strip()
    media_urls = extract_media_urls(post)

    if not text and not title:
        if not media_urls:
            return None
        text = "[Media post]"

    owner = getattr(post, "owner", None)
    author_name = (
        getattr(owner, "display_name", None)
        or getattr(owner, "username", None)
        or default_author
    )
    author_url = getattr(owner, "url", None) or default_author_url

    post_id = getattr(post, "id", None)
    post_url = getattr(post, "url", None) or (
        f"https://www.facebook.com/{post_id}" if post_id else None
    )

    # Preserve unavailable metrics honestly as null (never fabricate confirmed 0s)
    likes = safe_int(getattr(post, "reaction_count", None))
    comments = safe_int(getattr(post, "comments_count", None))
    shares = safe_int(getattr(post, "share_count", None))
    metrics = (
        {"likes": likes, "comments": comments, "shares": shares}
        if any(v is not None for v in (likes, comments, shares))
        else None
    )

    return {
        "externalId": str(post_id) if post_id else None,
        "platform": "facebook",
        "canonicalUrl": post_url,
        "authorName": author_name,
        "authorUrl": author_url,
        "title": (title or text)[:140],
        "content": text or title,
        "mediaUrls": media_urls,
        "publishedAt": epoch_to_iso(getattr(post, "creation_time", None)),
        "metrics": metrics,
        "rawMetadata": {
            "collector": "facebook-gql-scraper",
            "collectorVersion": getattr(fgs, "__version__", "0.13.0"),
        },
    }


def normalize_ad(ad: Any) -> Optional[Dict[str, Any]]:
    snap = getattr(ad, "snapshot", None)
    advertiser = getattr(ad, "advertiser", None)

    parts: List[str] = []
    ad_text = (getattr(ad, "text", None) or "").strip()
    if ad_text:
        parts.append(ad_text)

    if snap is not None:
        for attr in (
            "headline",
            "primary_text",
            "title",
            "body",
            "caption",
            "link_description",
        ):
            val = getattr(snap, attr, None)
            if isinstance(val, str) and val.strip() and val.strip() not in parts:
                parts.append(val.strip())
        extra_texts = getattr(snap, "extra_texts", None) or []
        for et in extra_texts[:5]:
            val = et.get("text") if isinstance(et, dict) else getattr(et, "text", None)
            if isinstance(val, str) and val.strip() and val.strip() not in parts:
                parts.append(val.strip())
        cards = getattr(snap, "cards", None) or []
        for card in cards[:5]:
            for attr in ("title", "body", "link_description"):
                val = getattr(card, attr, None)
                if isinstance(val, str) and val.strip() and val.strip() not in parts:
                    parts.append(val.strip())
        cta_text = getattr(snap, "cta_text", None)
        if isinstance(cta_text, str) and cta_text.strip():
            parts.append(f"CTA: {cta_text.strip()}")

    content = "\n\n".join(parts).strip()
    media_urls = extract_media_urls(snap) if snap is not None else []
    page_name = (
        getattr(advertiser, "display_name", None)
        or getattr(snap, "page_name", None)
        or "Facebook Advertiser"
    )
    ad_id = getattr(ad, "id", None)

    if not content:
        content = f"[Active Ad by {page_name} — ID {ad_id}]"

    return {
        "externalId": f"ad_{ad_id}" if ad_id else None,
        "platform": "facebook",
        "canonicalUrl": f"https://www.facebook.com/ads/library/?id={ad_id}" if ad_id else None,
        "authorName": page_name,
        "authorUrl": getattr(advertiser, "url", None),
        "title": content[:140],
        "content": content[:10000],
        "mediaUrls": media_urls,
        "publishedAt": epoch_to_iso(getattr(ad, "start_date", None)),
        "metrics": None,
        "rawMetadata": {
            "collector": "facebook-gql-scraper:ad_library",
            "isActive": getattr(ad, "is_active", None),
            "publisherPlatforms": list(getattr(ad, "publisher_platforms", None) or []),
            "impressions": getattr(ad, "impressions", None),
        },
    }


def run_collection(payload: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("Payload must be a JSON object")

    mode = str(payload.get("mode") or "page").strip().lower()
    if mode not in VALID_MODES:
        raise ValueError(f"Unsupported collector mode: {mode}")

    org_id = str(payload.get("organizationId") or "default").strip()[:128]
    target = str(payload.get("target") or "").strip()
    query = str(payload.get("query") or "").strip()[:200]
    country = str(payload.get("country") or "VN").strip().upper()
    if not re.match(r"^[A-Z]{2}$", country):
        raise ValueError("country must be a 2-letter ISO code (e.g. VN, US)")

    active_status = str(payload.get("activeStatus") or "ACTIVE").strip().upper()
    if active_status not in VALID_ACTIVE_STATUSES:
        raise ValueError("activeStatus must be ACTIVE, INACTIVE, or ALL")

    try:
        limit = max(1, min(int(payload.get("limit") or 10), 30))
    except (TypeError, ValueError):
        raise ValueError("limit must be an integer between 1 and 30")

    cookies_raw = payload.get("cookies")
    # Proxy comes exclusively from operator env config (never arbitrary caller payload)
    proxy = os.environ.get("FB_COLLECTOR_PROXY") or None

    cookie_tmp_path: Optional[str] = None
    state_file: Optional[str] = None
    try:
        if cookies_raw:
            try:
                cookie_obj = (
                    json.loads(cookies_raw) if isinstance(cookies_raw, str) else cookies_raw
                )
            except json.JSONDecodeError:
                raise ValueError("Invalid session cookies JSON format")
            if not isinstance(cookie_obj, (list, dict)):
                raise ValueError("Session cookies JSON must be an array or object")
            fd, cookie_tmp_path = tempfile.mkstemp(prefix="pm_fb_ck_", suffix=".json")
            with _TMP_LOCK:
                _ACTIVE_TMP_FILES.add(cookie_tmp_path)
            try:
                os.chmod(cookie_tmp_path, 0o600)
            except OSError:
                pass
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(cookie_obj, fh)

        is_authenticated = bool(cookie_tmp_path)
        state_file = resolve_isolated_state_file(org_id, is_authenticated=is_authenticated)

        ctx = fgs.FacebookContext(
            cookies_file=cookie_tmp_path,
            state_file=state_file,
            proxy=proxy,
            quiet=True,
        )

        auth_mode = "authenticated_session" if is_authenticated else "anonymous_public"

        if mode == "verify":
            target_mode = str(payload.get("verifyTargetMode") or "page").strip().lower()
            if target_mode not in VALID_TARGET_MODES:
                raise ValueError(f"Unsupported verifyTargetMode: {target_mode}")
            if target_mode == "ad_library":
                search_query = query or target
                parsed = parse_target_identifier(target) if target else {"id": None}
                filter_page_id = parsed.get("id") or "0"
                if not search_query and filter_page_id == "0":
                    raise ValueError(
                        "ad_library verify requires 'query' or numeric page_id 'target'"
                    )
                engine = fgs.SearchEngine(ctx)
                matched = 0
                for idx, _ in enumerate(
                    engine.ad_library.search(
                        query=search_query or "",
                        filter_page_id=filter_page_id,
                        filter_active_status=active_status,
                        filter_country=country,
                    )
                ):
                    matched += 1
                    if idx >= 0:
                        break
                return {
                    "ok": True,
                    "mode": "verify",
                    "authMode": auth_mode,
                    "sourceProfile": {
                        "id": filter_page_id if filter_page_id != "0" else None,
                        "name": f"Ad Library ({country}): {search_query or filter_page_id} [{matched}+ active]",
                    },
                    "items": [],
                }
            if target_mode == "group":
                parsed = parse_target_identifier(target)
                if not parsed.get("group_id"):
                    raise ValueError(
                        "group verify requires a Facebook Group URL, ID, or slug"
                    )
                gid = parsed["group_id"]
                group = (
                    fgs.Group.from_group_id(ctx, group_id=gid)
                    if gid.isdigit()
                    else fgs.Group.from_groupname(ctx, groupname=gid)
                )
                return {
                    "ok": True,
                    "mode": "verify",
                    "authMode": auth_mode,
                    "sourceProfile": {
                        "id": getattr(group, "id", None),
                        "name": getattr(group, "display_name", None) or gid,
                        "members": getattr(group, "member_count", None),
                        "url": getattr(group, "url", None),
                    },
                    "items": [],
                }

        if mode == "ad_library":
            search_query = query or target
            parsed = parse_target_identifier(target) if target else {"id": None}
            filter_page_id = parsed.get("id") or "0"
            if not search_query and filter_page_id == "0":
                raise ValueError(
                    "ad_library mode requires 'query' or numeric page_id 'target'"
                )
            engine = fgs.SearchEngine(ctx)
            items: List[Dict[str, Any]] = []
            for idx, ad in enumerate(
                engine.ad_library.search(
                    query=search_query or "",
                    filter_page_id=filter_page_id,
                    filter_active_status=active_status,
                    filter_country=country,
                )
            ):
                if idx >= limit:
                    break
                norm = normalize_ad(ad)
                if norm:
                    items.append(norm)
            return {
                "ok": True,
                "mode": mode,
                "authMode": auth_mode,
                "items": items,
            }

        if mode == "group":
            parsed = parse_target_identifier(target)
            if not parsed.get("group_id"):
                raise ValueError(
                    "group mode requires a Facebook Group URL, ID, or slug"
                )
            gid = parsed["group_id"]
            group = (
                fgs.Group.from_group_id(ctx, group_id=gid)
                if gid.isdigit()
                else fgs.Group.from_groupname(ctx, groupname=gid)
            )
            items = []
            for idx, post in enumerate(group.get_posts()):
                if idx >= limit:
                    break
                norm = normalize_post(
                    post,
                    getattr(group, "display_name", None),
                    getattr(group, "url", None),
                )
                if norm:
                    items.append(norm)
            return {
                "ok": True,
                "mode": mode,
                "authMode": auth_mode,
                "sourceProfile": {
                    "id": getattr(group, "id", None),
                    "name": getattr(group, "display_name", None),
                    "members": getattr(group, "member_count", None),
                },
                "items": items,
            }

        # Default: page / verify(page)
        parsed = parse_target_identifier(target)
        if not parsed.get("id") and not parsed.get("username"):
            raise ValueError(
                "page/verify mode requires a Facebook Page URL, username, or numeric Page ID"
            )

        if parsed.get("id"):
            try:
                profile = fgs.Profile.from_page_id(ctx, page_id=parsed["id"])
            except Exception:
                profile = fgs.Profile.from_user_id(ctx, user_id=parsed["id"])
        else:
            profile = fgs.Profile.from_username(ctx, username=parsed["username"])

        profile_meta = {
            "id": getattr(profile, "id", None),
            "name": getattr(profile, "display_name", None),
            "username": getattr(profile, "username", None),
            "followers": getattr(profile, "followers_count", None),
            "url": getattr(profile, "url", None),
        }

        if mode == "verify":
            return {
                "ok": True,
                "mode": "verify",
                "authMode": auth_mode,
                "sourceProfile": profile_meta,
                "items": [],
            }

        items = []
        for idx, post in enumerate(profile.get_posts()):
            if idx >= limit:
                break
            norm = normalize_post(post, profile_meta["name"], profile_meta["url"])
            if norm:
                items.append(norm)

        return {
            "ok": True,
            "mode": "page",
            "authMode": auth_mode,
            "sourceProfile": profile_meta,
            "items": items,
        }
    finally:
        if state_file:
            _enforce_state_file_permissions(state_file)
        if cookie_tmp_path:
            with _TMP_LOCK:
                _ACTIVE_TMP_FILES.discard(cookie_tmp_path)
            if os.path.exists(cookie_tmp_path):
                try:
                    os.remove(cookie_tmp_path)
                except OSError:
                    pass


def serve_http(host: str, port: int, allow_insecure_local: bool = False) -> None:
    _sweep_stale_cookie_tmp_files()
    expected_token = os.environ.get("FB_COLLECTOR_SECRET", "").strip()
    if len(expected_token) < 16 and not allow_insecure_local:
        sys.stderr.write(
            "[fb-collector] FATAL: FB_COLLECTOR_SECRET (>= 16 chars) is required in --serve mode.\n"
        )
        raise SystemExit(2)

    class Handler(BaseHTTPRequestHandler):
        def _send(self, code: int, body: Dict[str, Any], close: bool = False) -> None:
            raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            if close:
                self.send_header("Connection", "close")
                self.close_connection = True
            self.end_headers()
            self.wfile.write(raw)
            self.wfile.flush()

        def _is_authorized(self) -> bool:
            if not expected_token:
                return allow_insecure_local
            auth = self.headers.get("Authorization", "")
            if not auth.startswith("Bearer "):
                return False
            supplied = auth[7:].strip()
            return hmac.compare_digest(supplied, expected_token)

        def log_message(self, fmt: str, *args: Any) -> None:
            # Never log request bodies, cookies, or headers
            sys.stderr.write(f"[fb-collector] {self.address_string()} {fmt % args}\n")

        def do_GET(self) -> None:
            if self.path == "/health":
                if expected_token and not self._is_authorized():
                    self._send(401, {"ok": False, "error": "Unauthorized"})
                    return
                self._send(
                    200,
                    {
                        "ok": True,
                        "service": "postmill-fb-collector",
                        "engine": "facebook-gql-scraper",
                        "version": getattr(fgs, "__version__", "0.13.0"),
                        "authEnforced": bool(expected_token),
                        "maxConcurrency": MAX_CONCURRENCY,
                    },
                )
                return
            self._send(404, {"ok": False, "error": "Not found"})

        def do_POST(self) -> None:
            if self.path not in ("/collect", "/verify", "/purge-state"):
                self._send(404, {"ok": False, "error": "Not found"})
                return
            if not self._is_authorized():
                self._send(401, {"ok": False, "error": "Unauthorized"})
                return

            try:
                length = int(self.headers.get("Content-Length") or "0")
            except ValueError:
                self._send(400, {"ok": False, "error": "Invalid Content-Length"})
                return

            if length < 0 or length > MAX_BODY_BYTES:
                self._send(
                    413,
                    {"ok": False, "error": f"Payload too large (max {MAX_BODY_BYTES} bytes)"},
                    close=True,
                )
                return

            try:
                raw = self.rfile.read(length) if length > 0 else b"{}"
                payload = json.loads(raw.decode("utf-8") or "{}")
            except Exception:
                self._send(400, {"ok": False, "error": "Invalid JSON body", "items": []})
                return

            if self.path == "/purge-state":
                org_id = str((payload or {}).get("organizationId") or "").strip()
                if not org_id:
                    self._send(400, {"ok": False, "error": "organizationId required"})
                    return
                purged = purge_org_auth_state(org_id)
                self._send(200, {"ok": True, "purged": purged})
                return

            acquired = _JOB_SEMAPHORE.acquire(blocking=False)
            if not acquired:
                self._send(
                    429,
                    {
                        "ok": False,
                        "error": "Collector busy (max concurrency reached); retry shortly",
                        "items": [],
                    },
                )
                return

            try:
                if self.path == "/verify":
                    payload["mode"] = "verify"
                result = run_collection(payload)
                self._send(200, result)
            except ValueError as err:
                self._send(
                    400,
                    {
                        "ok": False,
                        "error": redact_secrets(f"ValueError: {err}"),
                        "items": [],
                    },
                )
            except Exception as err:
                self._send(
                    400,
                    {
                        "ok": False,
                        "error": redact_secrets(f"{type(err).__name__}: {err}"),
                        "items": [],
                    },
                )
            finally:
                _JOB_SEMAPHORE.release()

    server = ThreadingHTTPServer((host, port), Handler)
    server.daemon_threads = True
    sys.stderr.write(
        f"[fb-collector] Listening on {host}:{port} (auth={'required' if expected_token else 'insecure-local'}, max_concurrency={MAX_CONCURRENCY})\n"
    )
    server.serve_forever()


def main() -> int:
    _sweep_stale_cookie_tmp_files()
    parser = argparse.ArgumentParser(
        description="Postmill Facebook Competitor Collector"
    )
    parser.add_argument("--serve", action="store_true", help="Run as HTTP sidecar")
    parser.add_argument(
        "--allow-insecure-local",
        action="store_true",
        help="Allow --serve without FB_COLLECTOR_SECRET for local debugging only",
    )
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8091)
    parser.add_argument(
        "--mode", choices=["page", "group", "ad_library", "verify"], default="page"
    )
    parser.add_argument("--target", default="", help="Facebook Page/Group URL, username, or ID")
    parser.add_argument("--query", default="", help="Search query (ad_library mode)")
    parser.add_argument("--country", default="VN", help="ISO country code (ad_library mode)")
    parser.add_argument("--limit", type=int, default=10)
    parser.add_argument(
        "--stdin-json",
        action="store_true",
        help="Read full JSON payload from stdin (recommended for secrets)",
    )
    args = parser.parse_args()

    if args.serve:
        serve_http(args.host, args.port, allow_insecure_local=args.allow_insecure_local)
        return 0

    try:
        if args.stdin_json:
            raw_in = sys.stdin.read(MAX_BODY_BYTES + 1)
            if len(raw_in) > MAX_BODY_BYTES:
                raise ValueError("stdin payload exceeds max size")
            payload = json.loads(raw_in or "{}")
        else:
            payload = {
                "mode": args.mode,
                "target": args.target,
                "query": args.query,
                "country": args.country,
                "limit": args.limit,
            }
        result = run_collection(payload)
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except Exception as err:
        print(
            json.dumps(
                {
                    "ok": False,
                    "error": redact_secrets(f"{type(err).__name__}: {err}"),
                    "items": [],
                },
                ensure_ascii=False,
            )
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
