"""Gambar kerangka tangan beberapa contoh per huruf dari dua dataset, berdampingan."""
import json, sys
import cv2
import numpy as np
BONES = [(0,1),(1,2),(2,3),(3,4),(0,5),(5,6),(6,7),(7,8),(5,9),(9,10),(10,11),(11,12),(9,13),(13,14),(14,15),(15,16),(13,17),(17,18),(18,19),(19,20),(0,17)]
A = json.load(open(sys.argv[1]))["samples"]; B = json.load(open(sys.argv[2]))["samples"]
letters = sys.argv[4].split(",")
N, S = 4, 150
img = np.full((len(letters) * S, 2 * N * S + 40, 3), 255, np.uint8)
def draw(f, x0, y0):
    hs = [np.array(f[k]).reshape(21, 3)[:, :2] for k in ("l", "r") if f[k]]
    allp = np.vstack(hs); lo, hi = allp.min(0), allp.max(0); sc = (S - 30) / max(hi - lo)
    for k, col in (("l", (127, 163, 18)), ("r", (74, 107, 255))):
        if not f[k]: continue
        p = (np.array(f[k]).reshape(21, 3)[:, :2] - lo) * sc + [x0 + 15, y0 + 15]
        for a, b in BONES: cv2.line(img, tuple(p[a].astype(int)), tuple(p[b].astype(int)), col, 2)
        for i in (4, 8, 12, 16, 20): cv2.circle(img, tuple(p[i].astype(int)), 4, (40, 40, 40), -1)
for r, L in enumerate(letters):
    for side, data in enumerate((A, B)):
        xs = [s for s in data if s["label"] == L][:N]
        for i, s in enumerate(xs):
            draw(s["frames"][0], side * (N * S + 40) + i * S, r * S)
    cv2.putText(img, L.upper(), (N * S + 5, r * S + 80), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (0, 0, 0), 2)
cv2.imwrite(sys.argv[3], img)
