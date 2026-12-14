import json
import math
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt

VIDEO_ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = VIDEO_ROOT / "public" / "audio"
RAW_TIMINGS_PATH = AUDIO_DIR / "raw_timings.json"
MASTER_WAV_PATH = AUDIO_DIR / "master_mix.wav"
TIMELINE_TS_PATH = VIDEO_ROOT / "src" / "timeline.generated.ts"
SRT_PATH = VIDEO_ROOT / "out" / "ausd-intro-en.srt"

FPS = 30
WIDTH = 1920
HEIGHT = 1080
TRANSITION_FRAMES = 14
SR = 48000

PHRASE_REPLACEMENTS: list[tuple[tuple[str, ...], str]] = [
    (("stable", "dot", "astroteam", "dot", "site"), "stable.astroteam.site"),
    (("zero", "point", "nine", "eight", "five", "dollars"), "$0.985"),
    (("zero", "point", "nine", "eight", "five"), "$0.985"),
    (("one", "hundred", "point", "eight", "percent"), "100.8%"),
    (("four", "point", "four", "five", "million"), "4.45M+"),
    (("seventy-five", "percent"), "75%"),
    (("seventy", "five", "percent"), "75%"),
    (("twenty-five", "percent"), "25%"),
    (("twenty", "five", "percent"), "25%"),
    (("ninety-two", "percent"), "92%"),
    (("ninety", "two", "percent"), "92%"),
    (("five", "percent"), "5%"),
    (("one-to-one",), "1:1"),
    (("three-of-four",), "3-of-4"),
    (("ed", "twenty-five", "five", "nineteen"), "Ed25519"),
    (("ed", "twenty", "five", "five", "nineteen"), "Ed25519"),
    (("i", "b", "c", "u", "s", "d", "c"), "ibcUSDC"),
    (("l", "p", "n", "f", "t"), "LP NFT"),
    (("z", "k", "i", "b", "c"), "ZK-IBC"),
    (("p", "o", "r", "v", "two"), "por_v2"),
    (("a", "u", "s", "d", "v", "two"), "aUSD v2"),
    (("a", "u", "s", "d"), "aUSD"),
    (("u", "s", "d", "c"), "USDC"),
    (("c", "d", "p", "s"), "CDPs"),
    (("p", "s", "m"), "PSM"),
    (("s", "d", "k"), "SDK"),
    (("g", "not"), "GNOT"),
    (("w", "eth"), "wETH"),
    (("gno", "v", "m"), "GnoVM"),
    (("gno", "land"), "Gno.land"),
    (("astro", "perp"), "AstroPerp"),
    (("astro", "lock"), "AstroLock"),
    (("gnoswap",), "GnoSwap"),
    (("astrooracle",), "AstroOracle"),
    (("one-popup",), "1-popup"),
    (("three",), "3"),
    (("eleven",), "11"),
    (("v", "three"), "v3"),
    (("v", "two"), "v2"),
]


def strip_word(tok: str) -> tuple[str, str]:
    lead = ""
    trail = ""
    s = tok.strip()
    while s and s[0] in "\"'([":
        lead += s[0]
        s = s[1:]
    while s and s[-1] in ".,!?;:—-\"')]}":
        trail = s[-1] + trail
        s = s[:-1]
    return lead + s.lower(), trail


def normalize_words(words: list[dict]) -> list[dict]:
    items = [dict(w) for w in words if w.get("text", "").strip()]
    out: list[dict] = []
    i = 0
    n = len(items)
    while i < n:
        matched = False
        for seq, repl in PHRASE_REPLACEMENTS:
            k = len(seq)
            if i + k <= n:
                parts = []
                last_trail = ""
                for j in range(k):
                    base, trail = strip_word(items[i + j]["text"])
                    parts.append(base)
                    if j == k - 1:
                        last_trail = trail
                if tuple(parts) == seq:
                    out.append(
                        {
                            "text": repl + last_trail,
                            "startSec": items[i]["startSec"],
                            "endSec": items[i + k - 1]["endSec"],
                        }
                    )
                    i += k
                    matched = True
                    break
        if not matched:
            raw = items[i]["text"]
            lower = raw.lower().rstrip(".,!?;:—")
            trail = raw[len(lower) :]
            inline_map = {
                "proof-of-reserve": "Proof-of-Reserve",
                "gno-land": "Gno.land",
                "gnot": "GNOT",
                "multi-branch": "Multi-Branch",
                "self-repaying": "self-repaying",
                "real-time": "real-time",
                "market-driven": "market-driven",
                "non-custodial": "non-custodial",
                "auto-rate": "Auto-Rate",
                "four-gate": "4-Gate",
                "zero-dependency": "zero-dependency",
                "on-chain": "on-chain",
                "swap": "Swap",
                "depegs": "depegs",
                "typescript": "TypeScript",
                "defi": "DeFi",
                "cdp": "CDP",
                "cdps": "CDPs",
                "psm": "PSM",
                "por": "PoR",
                "sdk": "SDK",
            }
            text_val = inline_map.get(lower, raw)
            out.append(
                {
                    "text": text_val + (trail if lower in inline_map else ""),
                    "startSec": items[i]["startSec"],
                    "endSec": items[i]["endSec"],
                }
            )
            i += 1
    return out


def group_captions(norm_words: list[dict], vo_start_sec: float, vo_start_frame: int) -> list[dict]:
    cues: list[dict] = []
    cur: list[dict] = []

    def flush() -> None:
        nonlocal cur
        if not cur:
            return
        words_payload = []
        for w in cur:
            ws = max(0, vo_start_frame + round(w["startSec"] * FPS))
            we = max(ws + 1, vo_start_frame + round(w["endSec"] * FPS))
            words_payload.append({"text": w["text"], "startFrame": ws, "endFrame": we})
        c_start_f = words_payload[0]["startFrame"]
        c_end_f = max(c_start_f + 6, words_payload[-1]["endFrame"] + 3)
        c_start_s = vo_start_sec + cur[0]["startSec"]
        c_end_s = max(c_start_s + 0.25, vo_start_sec + cur[-1]["endSec"] + 0.10)
        cues.append(
            {
                "text": " ".join(w["text"] for w in cur),
                "startFrame": c_start_f,
                "endFrame": c_end_f,
                "startSec": round(c_start_s, 3),
                "endSec": round(c_end_s, 3),
                "words": words_payload,
            }
        )
        cur = []

    for idx, w in enumerate(norm_words):
        gap = (w["startSec"] - cur[-1]["endSec"]) if cur else 0.0
        next_len = len(" ".join([x["text"] for x in cur] + [w["text"]]))
        if cur and (len(cur) >= 8 or next_len > 48 or gap > 0.34):
            flush()
        cur.append(w)
        tok = w["text"]
        if tok.endswith((".", "—", "!", "?")) or (tok.endswith(",") and len(cur) >= 4):
            flush()
        elif idx == len(norm_words) - 1:
            flush()
    return cues


def fmt_srt_ts(sec: float) -> str:
    ms = max(0, int(round(sec * 1000)))
    h = ms // 3_600_000
    ms %= 3_600_000
    m = ms // 60_000
    ms %= 60_000
    s = ms // 1000
    ms %= 1000
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def build_ambient_bed(total_samples: int, total_sec: float, scenes: list[dict]) -> tuple[np.ndarray, np.ndarray]:
    chords = [
        [146.83, 220.00, 261.63, 329.63, 440.00],  # Dm9
        [116.54, 174.61, 220.00, 293.66, 349.23],  # Bbmaj7
        [87.31, 174.61, 261.63, 329.63, 392.00],   # Fmaj9
        [130.81, 196.00, 246.94, 329.63, 440.00],  # Cmaj7
    ]
    roots = [73.42, 58.27, 43.65, 65.41]
    chord_dur = 4.2
    xfade = 1.0

    pad_l = np.zeros(total_samples, dtype=np.float32)
    pad_r = np.zeros(total_samples, dtype=np.float32)
    sub = np.zeros(total_samples, dtype=np.float32)

    n_chords = int(math.ceil(total_sec / chord_dur)) + 1
    for ci in range(n_chords):
        c_start = ci * chord_dur
        s0 = max(0, int((c_start - xfade * 0.5) * SR))
        s1 = min(total_samples, int((c_start + chord_dur + xfade * 0.5) * SR))
        if s1 <= s0:
            continue
        seg_t = np.arange(s0, s1, dtype=np.float64) / SR
        env = np.ones_like(seg_t)
        rel_in = (seg_t - (c_start - xfade * 0.5)) / xfade
        rel_out = ((c_start + chord_dur + xfade * 0.5) - seg_t) / xfade
        env *= np.clip(rel_in, 0.0, 1.0)
        env *= np.clip(rel_out, 0.0, 1.0)
        env = 0.5 - 0.5 * np.cos(np.pi * env)

        freqs = chords[ci % len(chords)]
        seg_l = np.zeros_like(seg_t)
        seg_r = np.zeros_like(seg_t)
        for fi, f0 in enumerate(freqs):
            detune = 1.0 + (fi - 2) * 0.0014
            seg_l += np.sin(2.0 * np.pi * f0 * detune * seg_t + fi * 0.7) * 0.20
            seg_r += np.sin(2.0 * np.pi * (f0 / detune) * seg_t + fi * 1.1) * 0.20
            seg_l += np.sin(2.0 * np.pi * f0 * 2.0 * seg_t) * 0.04
            seg_r += np.sin(2.0 * np.pi * f0 * 2.0 * seg_t + 0.4) * 0.04

        pad_l[s0:s1] += (seg_l * env).astype(np.float32)
        pad_r[s0:s1] += (seg_r * env).astype(np.float32)

        rf = roots[ci % len(roots)]
        pulse = 0.55 + 0.45 * np.power(0.5 + 0.5 * np.sin(2.0 * np.pi * 1.5 * seg_t - np.pi * 0.5), 2.0)
        sub[s0:s1] += (np.sin(2.0 * np.pi * rf * seg_t) * env * pulse * 0.34).astype(np.float32)

    sos = butter(2, 460.0, btype="low", fs=SR, output="sos")
    pad_l = sosfilt(sos, pad_l).astype(np.float32)
    pad_l += sub
    pad_r = sosfilt(sos, pad_r).astype(np.float32)
    pad_r += sub
    del sub

    pent = [587.33, 659.25, 698.46, 880.00, 1046.50]
    for pi in range(int(total_sec / 2.6) + 1):
        ps = int((0.4 + pi * 2.6) * SR)
        plen = int(1.6 * SR)
        if ps + plen > total_samples:
            plen = total_samples - ps
        if plen <= 0:
            continue
        pt = np.arange(plen, dtype=np.float64) / SR
        pf = pent[(pi * 3 + 1) % len(pent)]
        atk = np.clip(pt / 0.02, 0.0, 1.0)
        dec = np.exp(-pt * 2.8)
        sig = (np.sin(2.0 * np.pi * pf * pt) * atk * dec * 0.045).astype(np.float32)
        pan = np.float32(0.35 + 0.30 * ((pi % 3) / 2.0))
        pad_l[ps : ps + plen] += sig * (1.0 - pan)
        pad_r[ps : ps + plen] += sig * pan

    bed = np.stack([pad_l, pad_r], axis=0)
    bed *= np.float32(0.55)
    del pad_l, pad_r

    sfx = np.zeros((2, total_samples), dtype=np.float32)
    rng = np.random.default_rng(77031)

    # 1. Sub drop + crystalline chime on logo lock @ frame 26
    lock_idx = int((26 / FPS) * SR)
    dlen = int(1.2 * SR)
    if lock_idx + dlen < total_samples:
        dt = np.arange(dlen, dtype=np.float64) / SR
        freq_sweep = 96.0 * np.exp(-dt * 4.5) + 42.0
        phase = 2.0 * np.pi * np.cumsum(freq_sweep) / SR
        drop = (np.sin(phase) * np.clip(dt / 0.025, 0.0, 1.0) * np.exp(-dt * 2.6) * 0.55).astype(np.float32)
        chime = ((np.sin(2.0 * np.pi * 440.0 * dt) + 0.6 * np.sin(2.0 * np.pi * 659.25 * dt)) * np.exp(-dt * 3.1) * 0.16).astype(np.float32)
        sfx[0, lock_idx : lock_idx + dlen] += drop + chime * np.float32(0.9)
        sfx[1, lock_idx : lock_idx + dlen] += drop + chime * np.float32(1.1)

    # 2. Soft air whoosh on scene transitions (scenes 1..7)
    whoosh_sos = butter(2, [320.0, 1400.0], btype="band", fs=SR, output="sos")
    for s in scenes[1:]:
        center = int((s["startFrame"] / FPS) * SR)
        wlen = int(0.46 * SR)
        s0 = max(0, center - wlen // 2)
        s1 = min(total_samples, s0 + wlen)
        if s1 <= s0:
            continue
        noise = sosfilt(whoosh_sos, rng.normal(0.0, 1.0, s1 - s0))
        env = np.sin(np.pi * np.linspace(0.0, 1.0, s1 - s0)) ** 1.6
        sfx[0, s0:s1] += (noise * env * 0.24).astype(np.float32)
        sfx[1, s0:s1] += (np.roll(noise, 180) * env * 0.24).astype(np.float32)

    # 3. Scene-accent SFX (alert + reverse-rewind sweep in PoR breaker, gate ticks in PSM/Dev, outro chime)
    for s in scenes:
        if s["id"] == "highlight-por-breaker":
            trip_i = int(((s["startFrame"] + (s["endFrame"] - s["startFrame"]) * 0.42) / FPS) * SR)
            tlen = int(0.32 * SR)
            if trip_i + tlen < total_samples:
                tt = np.arange(tlen, dtype=np.float64) / SR
                beep = (np.sin(2.0 * np.pi * 780.0 * tt) * np.clip(tt / 0.01, 0.0, 1.0) * np.exp(-tt * 9.0) * 0.18).astype(np.float32)
                sfx[0, trip_i : trip_i + tlen] += beep
                sfx[1, trip_i : trip_i + tlen] += beep
            rev_i = int(((s["startFrame"] + (s["endFrame"] - s["startFrame"]) * 0.72) / FPS) * SR)
            rlen = int(0.55 * SR)
            if rev_i + rlen < total_samples:
                rt = np.arange(rlen, dtype=np.float64) / SR
                rev_sweep = (np.sin(2.0 * np.pi * (380.0 + 480.0 * (rt / 0.55)) * rt) * (rt / 0.55) * np.exp(-rt * 2.2) * 0.16).astype(np.float32)
                sfx[0, rev_i : rev_i + rlen] += rev_sweep * np.float32(0.9)
                sfx[1, rev_i : rev_i + rlen] += rev_sweep * np.float32(1.1)
        elif s["id"] in ("highlight-capped-psm", "dev-guide"):
            for frac in (0.18, 0.45, 0.72):
                ti = int(((s["startFrame"] + (s["endFrame"] - s["startFrame"]) * frac) / FPS) * SR)
                tlen = int(0.09 * SR)
                if ti + tlen < total_samples:
                    tt = np.arange(tlen, dtype=np.float64) / SR
                    tick = (np.sin(2.0 * np.pi * 1180.0 * tt) * np.clip(tt / 0.004, 0.0, 1.0) * np.exp(-tt * 42.0) * 0.17).astype(np.float32)
                    sfx[0, ti : ti + tlen] += tick
                    sfx[1, ti : ti + tlen] += tick * np.float32(0.95)
        elif s["id"] == "roadmap-outro":
            for frac in (0.20, 0.72):
                ti = int(((s["startFrame"] + (s["endFrame"] - s["startFrame"]) * frac) / FPS) * SR)
                tlen = int(1.1 * SR)
                if ti + tlen < total_samples:
                    tt = np.arange(tlen, dtype=np.float64) / SR
                    ping = (
                        (np.sin(2.0 * np.pi * 587.33 * tt) + 0.5 * np.sin(2.0 * np.pi * 880.0 * tt))
                        * np.clip(tt / 0.012, 0.0, 1.0) * np.exp(-tt * 3.0) * 0.16
                    ).astype(np.float32)
                    sfx[0, ti : ti + tlen] += ping
                    sfx[1, ti : ti + tlen] += ping * np.float32(1.05)

    return bed, sfx


def main() -> None:
    raw = json.loads(RAW_TIMINGS_PATH.read_text(encoding="utf-8"))
    scenes_out = []
    captions_out = []
    cursor_frame = 0

    for idx, s in enumerate(raw):
        vo_dur = float(s["durationSec"])
        lead_frames = round(float(s["leadSec"]) * FPS)
        tail_frames = round(float(s["tailSec"]) * FPS)
        vo_frames = max(15, round(vo_dur * FPS))
        content_frames = lead_frames + vo_frames + tail_frames

        start_frame = cursor_frame
        end_frame = start_frame + content_frames
        render_from = max(0, start_frame - (TRANSITION_FRAMES if idx > 0 else 0))
        render_dur = end_frame - render_from
        vo_start_frame = start_frame + lead_frames
        vo_end_frame = vo_start_frame + vo_frames

        norm = normalize_words(s["words"])
        scene_cues = group_captions(norm, vo_start_frame / FPS, vo_start_frame)
        captions_out.extend(scene_cues)

        scenes_out.append(
            {
                "id": s["id"],
                "act": s["act"],
                "actLabel": s["actLabel"],
                "title": s["title"],
                "startFrame": start_frame,
                "endFrame": end_frame,
                "renderFrom": render_from,
                "renderDuration": render_dur,
                "voStartFrame": vo_start_frame,
                "voEndFrame": vo_end_frame,
                "voDurationSec": vo_dur,
            }
        )
        cursor_frame = end_frame

    for ci in range(len(captions_out) - 1):
        nxt = captions_out[ci + 1]
        cur = captions_out[ci]
        if cur["endFrame"] >= nxt["startFrame"]:
            cur["endFrame"] = max(cur["startFrame"] + 1, nxt["startFrame"] - 1)
        if cur["endSec"] >= nxt["startSec"] - 0.01:
            cur["endSec"] = round(max(cur["startSec"] + 0.05, nxt["startSec"] - 0.02), 3)
        for wi, w in enumerate(cur["words"]):
            if wi < len(cur["words"]) - 1:
                w["endFrame"] = min(w["endFrame"], cur["words"][wi + 1]["startFrame"])
            w["endFrame"] = min(w["endFrame"], cur["endFrame"])

    total_frames = cursor_frame
    total_sec = total_frames / FPS

    ts_lines = [
        "// Auto-generated by scripts/build_mix_and_timeline.py — do not hand-edit.",
        "export interface SceneTiming {",
        "  id: string;",
        "  act: number;",
        "  actLabel: string;",
        "  title: string;",
        "  startFrame: number;",
        "  endFrame: number;",
        "  renderFrom: number;",
        "  renderDuration: number;",
        "  voStartFrame: number;",
        "  voEndFrame: number;",
        "  voDurationSec: number;",
        "}",
        "",
        "export interface CaptionWord {",
        "  text: string;",
        "  startFrame: number;",
        "  endFrame: number;",
        "}",
        "",
        "export interface CaptionCue {",
        "  text: string;",
        "  startFrame: number;",
        "  endFrame: number;",
        "  startSec: number;",
        "  endSec: number;",
        "  words: CaptionWord[];",
        "}",
        "",
        f"export const FPS = {FPS} as const;",
        f"export const WIDTH = {WIDTH} as const;",
        f"export const HEIGHT = {HEIGHT} as const;",
        f"export const TRANSITION_FRAMES = {TRANSITION_FRAMES} as const;",
        f"export const TOTAL_FRAMES = {total_frames} as const;",
        "",
        f"export const SCENES: SceneTiming[] = {json.dumps(scenes_out, indent=2, ensure_ascii=False)};",
        "",
        f"export const CAPTIONS: CaptionCue[] = {json.dumps(captions_out, indent=2, ensure_ascii=False)};",
        "",
        "export function getSceneById(id: string): SceneTiming {",
        "  const found = SCENES.find((s) => s.id === id);",
        "  if (!found) throw new Error(`Unknown scene id: ${id}`);",
        "  return found;",
        "}",
        "",
    ]
    TIMELINE_TS_PATH.parent.mkdir(parents=True, exist_ok=True)
    TIMELINE_TS_PATH.write_text("\n".join(ts_lines), encoding="utf-8")

    SRT_PATH.parent.mkdir(parents=True, exist_ok=True)
    srt_blocks = []
    for idx, c in enumerate(captions_out, start=1):
        srt_blocks.append(f"{idx}\n{fmt_srt_ts(c['startSec'])} --> {fmt_srt_ts(c['endSec'])}\n{c['text']}\n")
    SRT_PATH.write_text("\n".join(srt_blocks), encoding="utf-8")

    total_samples = int(round(total_sec * SR))
    voice_bus = np.zeros((2, total_samples), dtype=np.float32)

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        for s_raw, s_meta in zip(raw, scenes_out):
            src_mp3 = AUDIO_DIR / s_raw["mp3File"]
            cond_wav = tmp / f"{s_meta['id']}.wav"
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-v",
                    "error",
                    "-i",
                    str(src_mp3),
                    "-ar",
                    str(SR),
                    "-ac",
                    "1",
                    "-af",
                    "highpass=f=75,equalizer=f=3200:t=q:w=1.2:g=2.0,acompressor=threshold=-20dB:ratio=2.8:attack=15:release=140,loudnorm=I=-16:TP=-1.5:LRA=9",
                    str(cond_wav),
                ],
                check=True,
            )
            with wave.open(str(cond_wav), "rb") as wf:
                frames_bytes = wf.readframes(wf.getnframes())
                pcm = np.frombuffer(frames_bytes, dtype=np.int16).astype(np.float32) / np.float32(32768.0)
            offset = int(round((s_meta["voStartFrame"] / FPS) * SR))
            end = min(total_samples, offset + len(pcm))
            seg = pcm[: max(0, end - offset)]
            voice_bus[0, offset : offset + len(seg)] += seg
            voice_bus[1, offset : offset + len(seg)] += seg

    hop = 480
    n_hops = int(math.ceil(total_samples / hop))
    voice_mono = np.float32(0.5) * (voice_bus[0] + voice_bus[1])
    pad_len = n_hops * hop - total_samples
    rms_hops = np.sqrt(np.mean(np.pad(voice_mono, (0, pad_len)).reshape(n_hops, hop) ** 2, axis=1))
    del voice_mono
    target_gain = np.where(rms_hops > 0.015, 0.16, 0.42)
    env_hops = np.zeros_like(target_gain, dtype=np.float32)
    cur_g = 0.42
    for hi, tg in enumerate(target_gain):
        alpha = 0.18 if tg < cur_g else 0.025
        cur_g = cur_g + alpha * (tg - cur_g)
        env_hops[hi] = cur_g
    duck_env = np.repeat(env_hops, hop)[:total_samples].astype(np.float32)

    bed, sfx = build_ambient_bed(total_samples, total_sec, scenes_out)

    fade_in_n = min(total_samples, int(0.6 * SR))
    fade_out_n = min(total_samples, int(1.8 * SR))
    master_fade = np.ones(total_samples, dtype=np.float32)
    if fade_in_n > 0:
        master_fade[:fade_in_n] *= np.linspace(0.0, 1.0, fade_in_n, dtype=np.float32)
    if fade_out_n > 0:
        master_fade[-fade_out_n:] *= np.linspace(1.0, 0.0, fade_out_n, dtype=np.float32)

    bed *= duck_env[None, :]
    bed *= master_fade[None, :]
    del duck_env
    sfx *= np.float32(0.40) * master_fade[None, :]
    del master_fade

    voice_bus += bed
    del bed
    voice_bus += sfx
    del sfx
    voice_bus *= np.float32(1.08)
    np.tanh(voice_bus, out=voice_bus)
    peak = float(np.max(np.abs(voice_bus)))
    if peak > 0.89:
        voice_bus *= np.float32(0.89 / peak)

    with wave.open(str(MASTER_WAV_PATH), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        chunk = SR * 4
        for pos in range(0, total_samples, chunk):
            c_end = min(total_samples, pos + chunk)
            inter = np.column_stack([voice_bus[0, pos:c_end], voice_bus[1, pos:c_end]]).reshape(-1)
            pcm16 = np.clip(np.round(inter * 32767.0), -32768, 32767).astype(np.int16)
            wf.writeframes(pcm16.tobytes())

    print(f"[mix] TOTAL_FRAMES={total_frames} ({total_sec:.2f}s) -> {MASTER_WAV_PATH}")
    print(f"[mix] Wrote {TIMELINE_TS_PATH} and {SRT_PATH} ({len(captions_out)} cues)")
    for s in scenes_out:
        print(
            f"  scene={s['id']:<22} start={s['startFrame']:>4} end={s['endFrame']:>4} "
            f"render=[{s['renderFrom']:>4},+{s['renderDuration']:>3}] vo=[{s['voStartFrame']:>4}..{s['voEndFrame']:>4}]"
        )


if __name__ == "__main__":
    main()
