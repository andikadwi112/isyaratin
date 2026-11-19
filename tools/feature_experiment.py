"""Eksperimen fitur untuk pengenalan abjad statis: bandingkan beberapa representasi pada data lintas-sumber."""
import json, sys
import numpy as np

def load(f):
    return [(s["label"], s["frames"][0]) for s in json.load(open(f))["samples"]]

A, B = load(sys.argv[1]), load(sys.argv[2])

def pts(h):
    return np.array(h, dtype=float).reshape(21, 3) * [1, 1, 0.5]

def mirror(f):
    fl = lambda h: (np.array(h).reshape(21, 3) * [-1, 1, 1]).ravel().tolist() if h else None
    return {"l": fl(f["r"]), "r": fl(f["l"])}

FINGERS = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20]]

def size_of(p):
    return np.mean([np.linalg.norm(p[k] - p[0]) for k in (5, 9, 13, 17)]) + 1e-6

def feat_raw(p):
    return ((p - p[0]) / size_of(p)).ravel()

def feat_rot(p):
    q = (p - p[0]) / size_of(p)
    v = q[9, :2]; a = np.arctan2(v[0], -v[1])  # putar agar pergelangan→jari tengah menghadap atas
    c, s = np.cos(-a), np.sin(-a)
    R = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
    return (q @ R.T).ravel()

def feat_angles(p):
    out = []
    for fg in FINGERS:
        for i in range(1, 4):
            u = p[fg[i]] - p[fg[i - 1]]; w = p[fg[i + 1]] - p[fg[i]]
            out.append(np.dot(u, w) / (np.linalg.norm(u) * np.linalg.norm(w) + 1e-6))
    # sebaran jari & jarak ujung jari ke ujung ibu jari (dinormalisasi)
    sz = size_of(p)
    for a, b in [(8, 12), (12, 16), (16, 20), (4, 8), (4, 12), (4, 16), (4, 20), (4, 5), (8, 5), (4, 17)]:
        out.append(np.linalg.norm(p[a] - p[b]) / sz)
    return np.array(out)

def feat_combo(p):
    return np.concatenate([feat_angles(p) * 1.0, feat_rot(p) * 0.35])

def feat_combo_raw(p):
    return np.concatenate([feat_angles(p) * 1.0, feat_raw(p) * 0.35])

MISS = None
def make(fn):
    def featurize(f):
        return {k: (fn(pts(f[k])) if f[k] else None) for k in ("l", "r")}
    return featurize

def dist(a, b, miss):
    d = n = 0
    for k in ("l", "r"):
        if a[k] is None and b[k] is None: continue
        n += 1
        if a[k] is None or b[k] is None: d += miss; continue
        d += np.sqrt(np.mean((a[k] - b[k]) ** 2))
    return d / n if n else miss

def knn_eval(train, test, fz, k=5):
    tr = []
    for lab, f in train:
        tr.append((lab, fz(f))); tr.append((lab, fz(mirror(f))))
    # skala MISS mengikuti median jarak
    sample = [dist(tr[i][1], tr[j][1], 1) for i in range(0, len(tr), 7) for j in range(3, len(tr), 11)]
    miss = float(np.median(sample)) * 1.2
    ok = 0
    for lab, f in test:
        x = fz(f)
        ds = sorted(((dist(x, t, miss), l) for l, t in tr))[:k]
        votes = {}
        for d, l in ds: votes[l] = votes.get(l, 0) + 1 / (d + 1e-3)
        ok += max(votes, key=votes.get) == lab
    return ok / len(test)

for name, fn in [("raw", feat_raw), ("rot", feat_rot), ("angles", feat_angles), ("angles+rot", feat_combo), ("angles+raw", feat_combo_raw)]:
    fz = make(fn)
    a = knn_eval(A, B, fz); b = knn_eval(B, A, fz)
    allx = A + B
    cv = np.mean([knn_eval([x for i, x in enumerate(allx) if i % 4 != k], [x for i, x in enumerate(allx) if i % 4 == k], fz) for k in range(4)])
    print(f"{name:12s} K->U {a*100:5.1f}%  U->K {b*100:5.1f}%  gabungan {cv*100:5.1f}%", flush=True)
