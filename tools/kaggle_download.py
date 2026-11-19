"""Unduh dataset Kaggle memakai token API baru (KGAT_...) lewat kagglesdk. Token dibaca dari ~/.kaggle/access_token."""
import os, sys, shutil, urllib.request
from kagglesdk import KaggleClient
from kagglesdk.datasets.types.dataset_api_service import ApiDownloadDatasetRequest

owner, slug, out = sys.argv[1], sys.argv[2], sys.argv[3]
token = open(os.path.expanduser("~/.kaggle/access_token")).read().strip()
with KaggleClient(api_token=token) as client:
    req = ApiDownloadDatasetRequest()
    req.owner_slug = owner
    req.dataset_slug = slug
    resp = client.datasets.dataset_api_client.download_dataset(req)
    # resp: requests.Response (stream) atau objek redirect berisi URL
    if hasattr(resp, "iter_content"):
        with open(out, "wb") as f:
            for chunk in resp.iter_content(1 << 20):
                f.write(chunk)
    else:
        url = getattr(resp, "url", None) or getattr(resp, "redirect_url", None)
        print("redirect", bool(url))
        with urllib.request.urlopen(url, timeout=600) as r, open(out, "wb") as f:
            shutil.copyfileobj(r, f, 1 << 20)
print("selesai", os.path.getsize(out) // (1 << 20), "MB")
