"""Ekstrak isyarat kata dari video WL-BISINDO (CC BY-NC 4.0) ke format kamus Isyaratin.

Setiap video diproses MediaPipe Hand Landmarker (mode VIDEO, model yang sama dengan aplikasi web).
Hasil: deretan frame {l, r, t}; x & z dikali rasio aspek, dibulatkan 3 desimal; frame tanpa tangan
di awal/akhir dibuang; maksimal 150 frame (batas server).

Pemakaian: python build_words.py <folder_video> <keluaran.json>
"""
import json
import os
import re
import sys
from collections import defaultdict

import cv2
import mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision

MODEL = "/opt/rwsys/web/public/models/hand_landmarker.task"
root, out_file = sys.argv[1], sys.argv[2]
RECORDER = "Dataset WL-BISINDO (CC BY-NC 4.0)"

# label numerik di README WL-BISINDO → kata
GLOSSES = ["air", "belajar", "cari", "hari", "ingat", "lagi", "maaf", "makan", "motor", "saya", "terima kasih", "tuli",
           "apa", "siapa", "kapan", "di mana", "mengapa", "bagaimana", "merah", "kuning", "hijau", "hitam", "dengar",
           "berangkat", "datang", "teman", "keluarga", "rumah", "pagi", "siang", "sore", "malam"]


NAME_RE = re.compile(r"signer(\d+)_label(\d+)_sample(\d+)\.mp4$")


def parse(path):
    m = NAME_RE.search(path)
    if not m:
        return None, None
    return GLOSSES[int(m.group(2))], m.group(1)


def to_frame(res, aspect, t):
    f = {"l": None, "r": None, "t": int(t)}
    for lm, hd in zip(res.hand_landmarks, res.handedness):
        side = "l" if hd[0].category_name == "Left" else "r"
        key = side if f[side] is None else ("r" if side == "l" else "l")
        if f[key] is not None:
            continue
        f[key] = [round(v, 3) for p in lm for v in (p.x * aspect, p.y, p.z * aspect)]
    return f


def extract(path):
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    det = vision.HandLandmarker.create_from_options(vision.HandLandmarkerOptions(
        base_options=mpt.BaseOptions(model_asset_path=MODEL), running_mode=vision.RunningMode.VIDEO,
        num_hands=2, min_hand_detection_confidence=0.5, min_hand_presence_confidence=0.5, min_tracking_confidence=0.5))
    frames, i = [], 0
    while True:
        ok, img = cap.read()
        if not ok:
            break
        h, w = img.shape[:2]
        s = 640 / max(h, w)
        if s < 1:
            img = cv2.resize(img, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)
            h, w = img.shape[:2]
        t = i * 1000 / fps
        res = det.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB)), int(t))
        frames.append(to_frame(res, w / h, t))
        i += 1
    cap.release()
    det.close()
    # buang frame tanpa tangan di awal/akhir
    a, b = 0, len(frames) - 1
    while a <= b and not (frames[a]["l"] or frames[a]["r"]):
        a += 1
    while b >= a and not (frames[b]["l"] or frames[b]["r"]):
        b -= 1
    frames = frames[a:b + 1]
    # frame kosong di tengah: isi dengan frame sebelumnya (server mewajibkan minimal satu tangan)
    for k in range(1, len(frames)):
        if not (frames[k]["l"] or frames[k]["r"]):
            frames[k] = dict(frames[k - 1], t=frames[k]["t"])
    if len(frames) > 150:
        step = len(frames) / 150
        frames = [frames[int(j * step)] for j in range(150)]
    if frames:
        t0 = frames[0]["t"]
        for f in frames:
            f["t"] -= t0
    hands_ratio = len(frames) / max(1, i)
    return frames, hands_ratio


videos = []
for dp, _, fs in os.walk(root):
    for f in sorted(fs):
        lab, sg = parse(f)
        if lab:
            videos.append((lab, sg, os.path.join(dp, f)))
print(len(videos), "video", flush=True)

samples = []
for lab in GLOSSES:
    got = 0
    for lab2, sg, p in videos:
        if lab2 != lab:
            continue
        frames, ratio = extract(p)
        if len(frames) < 8:
            continue
        samples.append({"label": lab, "kind": "dynamic", "frames": frames, "recorder": RECORDER,
                        "signer": sg, "source_file": os.path.basename(p)})
        got += 1
    print(f"{lab}: {got}", flush=True)

json.dump({"source": "wl-bisindo", "samples": samples}, open(out_file, "w"))
print("total", len(samples), "->", out_file)
