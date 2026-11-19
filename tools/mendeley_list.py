# Daftar file dataset abjad BISINDO (Mendeley, CC BY 4.0) per huruf.
import json, sys, urllib.request
import os
DS = os.environ.get("DS", "ywnjpbcz8m")
VER = os.environ.get("VER", "1")
folders = json.load(open(sys.argv[1]))
byid = {f["id"]: f for f in folders}
def path(f):
    p = [f["name"]]
    while f.get("parent_id") in byid:
        f = byid[f["parent_id"]]; p.append(f["name"])
    return "/".join(reversed(p))
want = sys.argv[2]  # mis. "02. Resized Images"
out = {}
for f in folders:
    pth = path(f)
    top = want == "." and pth.count("/") == 0 and len(f["name"]) == 1
    if top or (pth.startswith(want + "/") and pth.count("/") == 1):
        u = f"https://data.mendeley.com/public-api/datasets/{DS}/files?folder_id={f['id']}&version={VER}"
        files = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'curl/7.81.0'}), timeout=60))
        out[f["name"]] = [{"name": x["filename"], "size": x["size"], "url": x["content_details"]["download_url"]} for x in files]
json.dump(out, open(sys.argv[3], "w"))
for k in sorted(out):
    print(k, len(out[k]), sum(x["size"] for x in out[k]) // 1024, "KB", out[k][0]["name"] if out[k] else "")
