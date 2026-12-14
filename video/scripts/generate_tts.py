import asyncio
import json
import subprocess
from pathlib import Path

import edge_tts

VIDEO_ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = VIDEO_ROOT / "public" / "audio"
RAW_TIMINGS_PATH = AUDIO_DIR / "raw_timings.json"

VOICES = ["en-US-AndrewMultilingualNeural", "en-US-BrianNeural", "en-US-GuyNeural"]
RATE = "+5%"

SCENES = [
    {
        "id": "intro",
        "act": 1,
        "actLabel": "01 / INTRO",
        "title": "aUSD · Astro USD",
        "leadSec": 1.25,
        "tailSec": 0.85,
        "tts": (
            "Meet a U S D — the native Proof-of-Reserve decentralized stablecoin for Gno land. "
            "Overcollateralized, isolated by collateral type, and live on Onyx testnet."
        ),
    },
    {
        "id": "problem-scale",
        "act": 1,
        "actLabel": "01 / PROBLEM & SCALE",
        "title": "Built for Gno.land DeFi",
        "leadSec": 0.60,
        "tailSec": 0.80,
        "tts": (
            "Gno land DeFi needs a resilient dollar without bridge contagion or stablecoin depeg spillover. "
            "a U S D delivers eleven pure Gno V M packages, over four point four five million fuzz runs with zero panics, "
            "one hundred point eight percent Proof of Reserve backing, and seventy-five percent real yield powering Astro Perp, GnoSwap, and Astro Lock."
        ),
    },
    {
        "id": "highlight-isolated-cdp",
        "act": 2,
        "actLabel": "02 / CORE HIGHLIGHTS",
        "title": "Isolated Multi-Branch CDPs",
        "leadSec": 0.60,
        "tailSec": 0.80,
        "tts": (
            "Highlight one: Isolated Multi-Branch C D P s. "
            "Native G not vaults operate independently from bridged w ETH vaults — each with its own debt ceiling, liquidation pool, and collateral parameters, "
            "plus a built-in adapter for self-repaying GnoSwap L P N F T vaults."
        ),
    },
    {
        "id": "highlight-por-breaker",
        "act": 2,
        "actLabel": "02 / CORE HIGHLIGHTS",
        "title": "por_v2 Bridge Circuit Breaker",
        "leadSec": 0.60,
        "tailSec": 0.80,
        "tts": (
            "Highlight two: Real-time Proof-of-Reserve Circuit Breakers. "
            "Before any bridged debt mints, p o r v two verifies three-of-four Ed twenty-five five nineteen attestations. "
            "If bridge backing drops to ninety-two percent, w ETH borrowing pauses automatically within one block — while native G not keeps running smoothly."
        ),
    },
    {
        "id": "highlight-rate-yield",
        "act": 2,
        "actLabel": "02 / CORE HIGHLIGHTS",
        "title": "User-Set Rates & Real Yield",
        "leadSec": 0.60,
        "tailSec": 0.80,
        "tts": (
            "Highlight three: Market-Driven Interest Rates and Real Yield. "
            "Borrowers choose their own rate using the live Redemption Risk Bar and non-custodial Auto-Rate Delegates — "
            "while seventy-five percent of borrow interest and five percent liquidation discounts flow straight to isolated Stability Pools."
        ),
    },
    {
        "id": "highlight-capped-psm",
        "act": 2,
        "actLabel": "02 / CORE HIGHLIGHTS",
        "title": "4-Gate Capped PSM & Peg",
        "leadSec": 0.60,
        "tailSec": 0.80,
        "tts": (
            "Highlight four: The Four-Gate Capped P S M. "
            "One-to-one i b c U S D C swaps require active bridge reserves, a price above zero point nine eight five dollars, and a strict twenty-five percent supply cap. "
            "Even if U S D C depegs and Swap In locks, Swap Out stays open so holders can always exit."
        ),
    },
    {
        "id": "dev-guide",
        "act": 3,
        "actLabel": "03 / DEVELOPER GUIDE",
        "title": "Integrate in 3 Steps",
        "leadSec": 0.60,
        "tailSec": 0.85,
        "tts": (
            "Building with a U S D takes minutes. Install the zero-dependency TypeScript S D K, "
            "fetch live AstroOracle price bundles for one-popup Adena transactions, "
            "and integrate composable Gno V M realms protected by on-chain invariants."
        ),
    },
    {
        "id": "roadmap-outro",
        "act": 4,
        "actLabel": "04 / ROADMAP & LAUNCH",
        "title": "Onyx Live · Mainnet Ready",
        "leadSec": 0.60,
        "tailSec": 3.50,
        "tts": (
            "a U S D v two and p o r v two are live today on Onyx testnet. "
            "Next come self-repaying L P N F T collateral, Oracle v three Merkle proofs, external audits, and Gno land mainnet with Union Z K I B C. "
            "Explore the live app at stable dot astroteam dot site."
        ),
    },
]


def probe_duration(mp3_path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(mp3_path),
        ],
        text=True,
    ).strip()
    return float(out)


def proportional_fallback_words(text: str, duration: float) -> list[dict]:
    tokens = text.split()
    total_chars = max(1, sum(len(t) for t in tokens))
    cur = 0.0
    items = []
    for tok in tokens:
        share = (len(tok) / total_chars) * duration
        items.append({"text": tok, "startSec": round(cur, 4), "endSec": round(cur + share, 4)})
        cur += share
    return items


async def _stream_once(scene: dict, voice: str, mp3_path: Path) -> list[dict]:
    comm = edge_tts.Communicate(
        scene["tts"],
        voice,
        rate=RATE,
        boundary="WordBoundary",
    )
    raw_words: list[dict] = []
    with open(mp3_path, "wb") as f:
        async for chunk in comm.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                f.write(chunk["data"])
            elif ctype == "WordBoundary":
                start_sec = chunk["offset"] / 10_000_000.0
                dur_sec = chunk["duration"] / 10_000_000.0
                raw_words.append(
                    {
                        "text": str(chunk.get("text", "")).strip(),
                        "startSec": round(start_sec, 4),
                        "endSec": round(start_sec + dur_sec, 4),
                    }
                )
    return raw_words


async def synthesize_scene(scene: dict) -> dict:
    mp3_path = AUDIO_DIR / f"scene-{scene['id']}.mp3"
    raw_words: list[dict] = []
    chosen_voice = VOICES[0]

    for attempt in range(4):
        voice = VOICES[0] if attempt < 2 else VOICES[min(attempt - 1, len(VOICES) - 1)]
        try:
            raw_words = await asyncio.wait_for(_stream_once(scene, voice, mp3_path), timeout=25.0)
            if mp3_path.exists() and mp3_path.stat().st_size > 2000:
                chosen_voice = voice
                break
        except Exception as exc:
            print(f"[warn] attempt {attempt+1} failed for {scene['id']} ({voice}): {exc}", flush=True)
            await asyncio.sleep(1.0)
    else:
        raise RuntimeError(f"Failed TTS for scene {scene['id']} after 4 attempts")

    dur = probe_duration(mp3_path)
    used_fallback = False
    if not raw_words:
        raw_words = proportional_fallback_words(scene["tts"], dur)
        used_fallback = True

    return {
        **scene,
        "voice": chosen_voice,
        "mp3File": mp3_path.name,
        "durationSec": round(dur, 4),
        "usedFallbackWords": used_fallback,
        "words": raw_words,
    }


async def main() -> None:
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    results = []
    for s in SCENES:
        res = await synthesize_scene(s)
        results.append(res)
        print(
            f"[tts] {res['id']}: {res['durationSec']:.2f}s | {res['voice']} | "
            f"{len(res['words'])} words (fallback={res['usedFallbackWords']})",
            flush=True,
        )

    RAW_TIMINGS_PATH.write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[tts] Wrote {RAW_TIMINGS_PATH}", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
