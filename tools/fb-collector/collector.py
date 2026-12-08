#!/usr/bin/env python3
"""
Postmill Facebook Competitor Collector (CLI + Lightweight HTTP Sidecar).

Wraps `facebook-gql-scraper` (MIT License — https://github.com/XD-MHLOO/facebook-gql-scraper)
to collect normalized competitor intelligence directly into Postmill:
  - mode="page"       : Public or authorized Facebook Page/Profile posts + engagement counts
  - mode="group"      : Public or authorized Facebook Group posts + engagement counts
  - mode="ad_library" : Facebook Ad Library active competitor ads (by page_id and/or query)
  - mode="verify"     : Verify connectivity & resolve target Page/Group metadata

Security:
  - Optional user-controlled session cookies JSON is passed via stdin (CLI) or
    request JSON body (HTTP sidecar), written ONLY to a mode-0600 temp file for
    the duration of the call, and immediately deleted in a `finally` block.
  - Never logs cookies, tokens, or personal credentials.
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import re
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List, Optional
from urllib.parse import parse_qs, urlparse

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

import facebook_gql_scraper as fgs


DEFAULT_STATE_FILE = os.environ.get(
    "FB_COLLECTOR_STATE_FILE",
    os.path.join(tempfile.gettempdir(), "postmill_fb_gql_state.json"),
)


def parse_target_identifier(target: str) -> Dict[str, Optional[str]]:
    raw = (target or "").strip()
    if not raw:
        return {"id": None, "username": None, "group_id": None}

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


def normalize_post(post: Any, default_author: Optional[str], default_author_url: Optional[str]) -> Optional[Dict[str, Any]]:
    text = (getattr(post, "text", None) or "").strip()
    title = (getattr(post, "title", None) or "").strip()
    media_urls = extract_media_urls(post)

    # Keep photo-only posts with a concise fallback caption if engagement exists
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
        "metrics": {
            "likes": safe_int(getattr(post, "reaction_count", None)),
            "comments": safe_int(getattr(post, "comments_count", None)),
            "shares": safe_int(getattr(post, "share_count", None)),
        },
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
        for attr in ("headline", "primary_text", "title", "body", "caption", "link_description"):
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
    mode = (payload.get("mode") or "page").lower()
    target = (payload.get("target") or "").strip()
    query = (payload.get("query") or "").strip()
    country = (payload.get("country") or "VN").upper()
    active_status = (payload.get("activeStatus") or "ACTIVE").upper()
    limit = max(1, min(int(payload.get("limit") or 10), 30))
    cookies_raw = payload.get("cookies")
    proxy = payload.get("proxy") or os.environ.get("FB_COLLECTOR_PROXY")
    state_file = payload.get("stateFile") or DEFAULT_STATE_FILE

    cookie_tmp_path: Optional[str] = None
    try:
        if cookies_raw:
            cookie_obj = (
                json.loads(cookies_raw) if isinstance(cookies_raw, str) else cookies_raw
            )
            fd, cookie_tmp_path = tempfile.mkstemp(prefix="pm_fb_ck_", suffix=".json")
            try:
                os.chmod(cookie_tmp_path, 0o600)
            except OSError:
                pass
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(cookie_obj, fh)

        ctx = fgs.FacebookContext(
            cookies_file=cookie_tmp_path,
            state_file=state_file,
            proxy=proxy,
            quiet=True,
        )

        auth_mode = "authenticated_session" if cookie_tmp_path else "anonymous_public"

        if mode == "verify":
            target_mode = (payload.get("verifyTargetMode") or "page").lower()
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
                    raise ValueError("group verify requires a Facebook Group URL, ID, or slug")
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
                raise ValueError("ad_library mode requires 'query' or numeric page_id 'target'")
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
                raise ValueError("group mode requires a Facebook Group URL, ID, or slug")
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
                norm = normalize_post(post, getattr(group, "display_name", None), getattr(group, "url", None))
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

        # Default: page / verify
        parsed = parse_target_identifier(target)
        if not parsed.get("id") and not parsed.get("username"):
            raise ValueError("page/verify mode requires a Facebook Page URL, username, or numeric Page ID")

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
            norm = normalize_post(profile_meta and post, profile_meta["name"], profile_meta["url"])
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
        if cookie_tmp_path and os.path.exists(cookie_tmp_path):
            try:
                os.remove(cookie_tmp_path)
            except OSError:
                pass


def serve_http(host: str, port: int) -> None:
    expected_token = os.environ.get("FB_COLLECTOR_SECRET", "").strip()

    class Handler(BaseHTTPRequestHandler):
        def _send(self, code: int, body: Dict[str, Any]) -> None:
            raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, fmt: str, *args: Any) -> None:
            # Never log request bodies or credentials
            sys.stderr.write(f"[fb-collector] {self.address_string()} {fmt % args}\n")

        def do_GET(self) -> None:
            if self.path == "/health":
                self._send(
                    200,
                    {
                        "ok": True,
                        "service": "postmill-fb-collector",
                        "engine": "facebook-gql-scraper",
                        "version": getattr(fgs, "__version__", "0.13.0"),
                    },
                )
                return
            self._send(404, {"ok": False, "error": "Not found"})

        def do_POST(self) -> None:
            if self.path not in ("/collect", "/verify"):
                self._send(404, {"ok": False, "error": "Not found"})
                return
            if expected_token:
                auth = self.headers.get("Authorization", "")
                if auth != f"Bearer {expected_token}":
                    self._send(401, {"ok": False, "error": "Unauthorized"})
                    return
            try:
                length = int(self.headers.get("Content-Length") or "0")
                raw = self.rfile.read(min(length, 2_000_000))
                payload = json.loads(raw.decode("utf-8") or "{}")
                if self.path == "/verify":
                    payload["mode"] = "verify"
                result = run_collection(payload)
                self._send(200, result)
            except Exception as err:
                self._send(
                    400,
                    {
                        "ok": False,
                        "error": f"{type(err).__name__}: {err}",
                        "items": [],
                    },
                )

    server = ThreadingHTTPServer((host, port), Handler)
    sys.stderr.write(f"[fb-collector] Listening on {host}:{port}\n")
    server.serve_forever()


def main() -> int:
    parser = argparse.ArgumentParser(description="Postmill Facebook Competitor Collector")
    parser.add_argument("--serve", action="store_true", help="Run as HTTP sidecar")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8091)
    parser.add_argument("--mode", choices=["page", "group", "ad_library", "verify"], default="page")
    parser.add_argument("--target", default="", help="Facebook Page/Group URL, username, or ID")
    parser.add_argument("--query", default="", help="Search query (ad_library mode)")
    parser.add_argument("--country", default="VN", help="ISO country code (ad_library mode)")
    parser.add_argument("--limit", type=int, default=10)
    parser.add_argument("--stdin-json", action="store_true", help="Read full JSON payload from stdin (recommended for secrets)")
    args = parser.parse_args()

    if args.serve:
        serve_http(args.host, args.port)
        return 0

    try:
        if args.stdin_json:
            payload = json.loads(sys.stdin.read() or "{}")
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
                {"ok": False, "error": f"{type(err).__name__}: {err}", "items": []},
                ensure_ascii=False,
            )
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
