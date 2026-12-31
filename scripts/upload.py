"""Builder step (run after build.py):
1. upload each new posts/<name>/reel.mp4 to the Cloudflare poster (videos are never committed to git),
2. append new names to queue.json (the poster reads it from this repo).
Needs env DRIVLUME_UPLOAD_KEY."""
import json, os, urllib.request
POSTER = "https://drivlume-poster.ghulammurtaza-wa.workers.dev"
KEY = os.environ["DRIVLUME_UPLOAD_KEY"]
UA = {"User-Agent": "curl/8.5.0"}  # Cloudflare blocks the default Python-urllib agent
have = set(json.load(urllib.request.urlopen(urllib.request.Request(POSTER + "/videos", headers=UA), timeout=30)))
posted = {p["name"] for p in json.load(urllib.request.urlopen(urllib.request.Request(POSTER + "/posted", headers=UA), timeout=30))}
q = json.load(open("queue.json")) if os.path.exists("queue.json") else []
for f in sorted(os.listdir("posts")):
    v = f"posts/{f}/reel.mp4"
    if not os.path.exists(v) or f in posted: continue
    if f not in have:
        r = urllib.request.Request(f"{POSTER}/upload/{f}", data=open(v, "rb").read(), method="PUT", headers={**UA, "x-key": KEY, "content-type": "video/mp4"})
        print("uploaded", json.load(urllib.request.urlopen(r, timeout=120)))
    if f not in q: q.append(f)
json.dump(q, open("queue.json", "w"), indent=0)
print("queue length", len(q), "unposted", len([n for n in q if n not in posted]))
