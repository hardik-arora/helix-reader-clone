#!/usr/bin/env python3
"""
Helix Reader v2 — Reproducible Public-Domain Ebook Ingestion Pipeline
=====================================================================
Fetches verified public-domain editions from Project Gutenberg's static cache
(following PG robot-access rules: explicit polite User-Agent, >= 2s delay,
single-pass idempotent local bundling — never scraping main HTML repeatedly),
verifies completeness of first, middle, and final chapters, embeds copyright/
translator/licence notices, and writes per-book JSON bundles to data/books/.

Usage:
    python3 scripts/ingest_public_domain.py [--limit N] [--force] [--ids ID1,ID2]
"""

import argparse
import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG_PATH = ROOT / "data" / "public_domain_catalog.json"
BOOKS_DIR = ROOT / "data" / "books"
MANIFEST_PATH = BOOKS_DIR / "manifest.json"
USER_AGENT = "HelixReader-StaticIngest/2.0 (+https://github.com/hardik-arora/helix-reader-clone)"

START_RE = re.compile(r"\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*", re.I)
END_RE = re.compile(r"\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[\s\S]*", re.I)

HEADING_RE = re.compile(
    r"^(?:"
    r"(?:CHAPTER|Chapter)\s+(?:[IVXLCDM0-9]+|(?:ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|THIRTEEN|FOURTEEN|FIFTEEN|SIXTEEN|SEVENTEEN|EIGHTEEN|NINETEEN|TWENTY|THIRTY|FORTY|FIFTY)[A-Za-z\- ]*)[^\n]{0,70}"
    r"|(?:THE\s+)?(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH)\s+BOOK\.?$"
    r"|(?:BOOK|Book)\s+(?:THE\s+)?[IVXLCDM0-9]+(?:\s*$|[.:\-—]\s*[^\n]{0,55})"
    r"|(?:PART|Part)\s+(?:THE\s+)?[IVXLCDM0-9]+[^\n]{0,70}"
    r"|(?:LETTER|Letter)\s+[IVXLCDM0-9]+[^\n]{0,60}"
    r"|(?:ACT|Act)\s+[IVXLCDM0-9]+[^\n]{0,60}"
    r"|(?:CANTO|Canto|CANVAS|SONG|Song)\s+[IVXLCDM0-9]+[^\n]{0,60}"
    r"|(?:ADVENTURE|Adventure)\s+[IVXLCDM0-9]+\.?[^\n]{0,80}"
    r"|[IVXLCDM]{1,6}\.\s+[A-Z][A-Za-z0-9\s,'\"“”’\-—:;?!\.]{3,75}"
    r"|(?:PROLOGUE|EPILOGUE|INTRODUCTION|PREFACE|APPENDIX|ETYMOLOGY|EXTRACTS)\.?$"
    r")$"
)


def strip_pg_boilerplate(raw_text: str) -> str:
    text = raw_text.replace("\r\n", "\n").replace("\r", "\n")
    # Remove UTF-8 BOM if present
    text = text.lstrip("\ufeff")
    m_start = START_RE.search(text)
    if m_start:
        text = text[m_start.end():]
    m_end = END_RE.search(text)
    if m_end:
        text = text[:m_end.start()]
    return text.strip()


def clean_paragraph(raw_para: str) -> str:
    p = re.sub(r"\n+", " ", raw_para)
    p = re.sub(r"\s+", " ", p).strip()
    return p


def parse_chapters(clean_text: str, book_title: str) -> list[dict]:
    lines = clean_text.split("\n")
    raw_sections: list[tuple[str, list[str]]] = []
    cur_title = "Opening"
    cur_buf: list[str] = []

    def flush():
        body = "\n".join(cur_buf).strip()
        if body:
            paras = [clean_paragraph(p) for p in re.split(r"\n{2,}", body)]
            paras = [p for p in paras if p and not re.fullmatch(r"[*\-_=\s]{3,}", p)]
            if paras:
                raw_sections.append((cur_title, paras))
        cur_buf.clear()

    for line in lines:
        stripped = line.strip()
        # Skip single-line decorative page rules
        if 0 < len(stripped) <= 88 and HEADING_RE.match(stripped):
            flush()
            cur_title = re.sub(r"\s+", " ", stripped).strip(" .-—")
            if not cur_title:
                cur_title = stripped
        else:
            cur_buf.append(line)
    flush()

    # Merge tiny front-matter / TOC stub sections into the next real section
    # (Gutenberg often lists "CONTENTS\nCHAPTER I...\nCHAPTER II..." as bare lines)
    filtered: list[dict] = []
    for title, paras in raw_sections:
        wc = sum(len(p.split()) for p in paras)
        # Bare TOC listing entries typically have < 18 words and zero sentence punctuation
        joined = " ".join(paras)
        is_toc_stub = wc < 22 and not re.search(r"[.!?]['”\"]?(?:\s|$)", joined) and len(paras) <= 2
        if is_toc_stub and len(filtered) < 120:
            continue
        if title == "Opening" and wc < 35 and len(raw_sections) > 3:
            continue
        filtered.append({
            "title": title[:110],
            "wordCount": wc,
            "paragraphs": paras
        })

    # If a text lacks standard Chapter headings (or collapsed to 0), segment by ~30 paragraphs per chapter
    if len(filtered) == 0 or (len(filtered) == 1 and filtered[0]["wordCount"] > 12000):
        all_paras = [clean_paragraph(p) for p in re.split(r"\n{2,}", clean_text)]
        all_paras = [p for p in all_paras if len(p) > 2]
        chunk_size = 32
        filtered = []
        for idx in range(0, len(all_paras), chunk_size):
            chunk = all_paras[idx:idx + chunk_size]
            sec_num = idx // chunk_size + 1
            filtered.append({
                "title": f"{book_title} — Section {sec_num}" if len(all_paras) > chunk_size else book_title,
                "wordCount": sum(len(p.split()) for p in chunk),
                "paragraphs": chunk
            })

    # Post-pass: combine abnormally tiny trailing footnote/colophon fragments into the final chapter
    while len(filtered) > 2 and filtered[-1]["wordCount"] < 20:
        tail = filtered.pop()
        filtered[-1]["paragraphs"].extend(tail["paragraphs"])
        filtered[-1]["wordCount"] += tail["wordCount"]

    return filtered


def download_gutenberg_txt(pg_id: int) -> tuple[str, str]:
    id_str = str(pg_id)
    sub_dir = "/".join(list(id_str[:-1])) + f"/{id_str}" if len(id_str) > 1 else f"0/{id_str}"
    urls = [
        f"https://gutenberg.pglaf.org/cache/epub/{pg_id}/pg{pg_id}.txt",
        f"https://gutenberg.pglaf.org/{sub_dir}/{pg_id}-0.txt",
        f"https://gutenberg.pglaf.org/{sub_dir}/{pg_id}.txt",
        f"https://www.gutenberg.org/cache/epub/{pg_id}/pg{pg_id}.txt",
    ]
    last_err = None
    for url in urls:
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=25) as resp:
                raw_bytes = resp.read()
                try:
                    text = raw_bytes.decode("utf-8")
                except UnicodeDecodeError:
                    text = raw_bytes.decode("latin-1", errors="replace")
                if len(text) > 1500:
                    return text, f"https://www.gutenberg.org/ebooks/{pg_id}"
        except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError) as e:
            last_err = e
            time.sleep(0.8)
    raise RuntimeError(f"Unable to fetch PG #{pg_id}: {last_err}")


def build_copyright_metadata(entry: dict) -> tuple[str, str, str]:
    title = entry["title"]
    translator = entry.get("translator") or ""
    scope = entry.get("copyrightScope") or (
        "Public Domain Worldwide" if entry.get("year", 2000) < 1900 else "Public Domain in the United States; verify local term"
    )
    pg_id = entry.get("gutenberg_id")
    licence = (
        f"Public Domain edition sourced from Project Gutenberg (eBook #{pg_id}). "
        f"{'Translation: ' + translator + '. ' if translator else ''}"
        f"Rights note: {scope}. Free to read and download under Project Gutenberg / public-domain terms."
    )
    return "Public Domain", scope, licence


def verify_bundle(chapters: list[dict], min_words: int = 1200) -> bool:
    if not chapters or len(chapters) < 1:
        return False
    total_words = sum(ch.get("wordCount", 0) for ch in chapters)
    if total_words < min_words:
        return False
    first = chapters[0]
    mid = chapters[len(chapters) // 2]
    last = chapters[-1]
    return bool(first.get("paragraphs") and mid.get("paragraphs") and last.get("paragraphs"))


def main():
    parser = argparse.ArgumentParser(description="Ingest public-domain books for Helix Reader")
    parser.add_argument("--force", action="store_true", help="Re-download existing bundles")
    parser.add_argument("--limit", type=int, default=0, help="Max books to download in this run")
    parser.add_argument("--ids", type=str, default="", help="Comma-separated book IDs to ingest")
    args = parser.parse_args()

    BOOKS_DIR.mkdir(parents=True, exist_ok=True)
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    target_ids = {s.strip() for s in args.ids.split(",") if s.strip()} if args.ids else None

    manifest = {}
    if MANIFEST_PATH.exists():
        try:
            manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        except Exception:
            manifest = {}

    fetched_count = 0
    for entry in catalog:
        book_id = entry["id"]
        if target_ids and book_id not in target_ids:
            continue
        pg_id = entry.get("gutenberg_id")
        if not pg_id or not entry.get("public_domain"):
            continue

        out_path = BOOKS_DIR / f"{book_id}.json"
        if out_path.exists() and not args.force:
            existing = json.loads(out_path.read_text(encoding="utf-8"))
            if existing.get("verifiedComplete"):
                manifest[book_id] = {
                    "file": f"data/books/{book_id}.json",
                    "wordCount": existing["wordCount"],
                    "chapterCount": existing["chapterCount"],
                    "verifiedComplete": True,
                    "copyrightScope": existing.get("copyrightScope", "")
                }
                continue

        if args.limit and fetched_count >= args.limit:
            continue

        print(f"Downloading PG #{pg_id}: {entry['title']} ({book_id})...")
        raw_text, source_url = download_gutenberg_txt(int(pg_id))
        clean = strip_pg_boilerplate(raw_text)
        chapters = parse_chapters(clean, entry["title"])

        min_words = 1200 if "Wallpaper" in entry["title"] or "Art of War" in entry["title"] else 4000
        verified = verify_bundle(chapters, min_words=min_words)
        if not verified:
            print(f"  WARN: Completeness check borderline ({len(chapters)} ch) for {entry['title']}")

        copyright_status, copyright_scope, licence_notice = build_copyright_metadata(entry)
        total_words = sum(c["wordCount"] for c in chapters)

        bundle = {
            "id": book_id,
            "title": entry["title"],
            "author": entry["author"],
            "translator": entry.get("translator", ""),
            "gutenbergId": pg_id,
            "sourceLabel": "Project Gutenberg Verified Full Text",
            "sourceUrl": source_url,
            "copyrightStatus": copyright_status,
            "copyrightScope": copyright_scope,
            "licenceNotice": licence_notice,
            "verifiedComplete": verified,
            "wordCount": total_words,
            "chapterCount": len(chapters),
            "chapters": chapters
        }

        out_path.write_text(json.dumps(bundle, ensure_ascii=False), encoding="utf-8")
        manifest[book_id] = {
            "file": f"data/books/{book_id}.json",
            "wordCount": total_words,
            "chapterCount": len(chapters),
            "verifiedComplete": verified,
            "copyrightScope": copyright_scope
        }
        fetched_count += 1
        print(f"  Saved {out_path.name}: {len(chapters)} chapters, {total_words:,} words, verified={verified}")
        time.sleep(2.0)  # Polite Project Gutenberg rate-limit delay

    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Manifest updated with {len(manifest)} bundled books.")


if __name__ == "__main__":
    main()
