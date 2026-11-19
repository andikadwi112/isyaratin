"""Bangun contoh abjad jari BISINDO dari dataset foto publik (Mendeley, CC BY 4.0).

Setiap foto diproses dengan MediaPipe Hand Landmarker (model yang sama dengan aplikasi web),
lalu diubah ke format frame Isyaratin: {l, r, t} dengan x & z dikali rasio aspek, dibulatkan 3 desimal.

Pemakaian:
  python build_alphabet.py <list.json> <sumber> <label_recorder> <per_huruf> <keluaran.json> [filter_regex]
"""
import json
import os
import random
import re
import sys
import time
import urllib.request

import cv2
import mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision

MODEL = "/opt/rwsys/web/public/models/hand_landmarker.task"
UA = {"User-Agent": "curl/7.81.0"}

list_file, source, recorder, per_letter, out_file = sys.argv[1:6]
name_filter = re.compile(sys.argv[6]) if len(sys.argv) > 6 else None
per_letter = int(per_letter)
cache_dir = os.path.join(os.path.dirname(os.path.abspath(list_file)), "cache")
os.makedirs(cache_dir, exist_ok=True)

detector = vision.HandLandmarker.create_from_options(vision.HandLandmarkerOptions(
    base_options=mpt.BaseOptions(model_asset_path=MODEL),
    running_mode=vision.RunningMode.IMAGE,
    num_hands=2,
    min_hand_detection_confidence=0.5,
    min_hand_presence_confidence=0.5,
))


def fetch(url, name):
    path = os.path.join(cache_dir, re.sub(r"[^A-Za-z0-9._-]", "_", name))
    if not os.path.exists(path):
        for attempt in range(3):
            try:
                data = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()
                open(path, "wb").write(data)
                break
            except Exception as e:  # noqa: BLE001
                if attempt == 2:
                    raise
                time.sleep(2)
    return path


def to_frame(res, aspect):
    f = {"l": None, "r": None}
    for lm, hd in zip(res.hand_landmarks, res.handedness):
        side = "l" if hd[0].category_name == "Left" else "r"
        key = side if f[side] is None else ("r" if side == "l" else "l")
        if f[key] is not None:
            continue
        f[key] = [round(v, 3) for p in lm for v in (p.x * aspect, p.y, p.z * aspect)]
    return f


def process(path):
    img = cv2.imread(path)  # OpenCV menerapkan orientasi EXIF secara otomatis
    if img is None:
        return None, 0
    h, w = img.shape[:2]
    scale = 1280 / max(h, w)
    if scale < 1:
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
        h, w = img.shape[:2]
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    res = detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
    if not res.hand_landmarks:
        return None, 0
    score = min(hd[0].score for hd in res.handedness)
    return to_frame(res, w / h), score


files = json.load(open(list_file))
random.seed(42)
samples, report = [], {}
for letter in sorted(files):
    cands = [x for x in files[letter] if not name_filter or name_filter.search(x["name"])]
    random.shuffle(cands)
    got = []
    tried = 0
    for x in cands:
        if len(got) >= per_letter or tried >= per_letter * 4:
            break
        tried += 1
        try:
            frame, score = process(fetch(x["url"], f"{letter}_{x['name']}"))
        except Exception as e:  # noqa: BLE001
            print("gagal", letter, x["name"], e, file=sys.stderr)
            continue
        if frame and score >= 0.6:
            got.append((score, frame, x["name"]))
    got.sort(key=lambda g: -g[0])
    for score, frame, name in got[:per_letter]:
        # foto tunggal → 5 frame identik (format sampel statis butuh >= 3 frame)
        frames = [dict(frame, t=i * 33) for i in range(5)]
        samples.append({"label": letter.lower(), "kind": "static", "frames": frames, "recorder": recorder, "source_file": name})
    report[letter] = f"{len(got)}/{tried}"
    print(letter, report[letter], flush=True)

json.dump({"source": source, "samples": samples}, open(out_file, "w"))
print("total", len(samples), "contoh ->", out_file)
