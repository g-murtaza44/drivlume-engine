"""Builder step (run after build.py):
1. upload each new posts/<name>/reel.mp4 to the GitHub release 'queue' as <name>.mp4 (videos are never committed),
2. append new names to queue.json (the Cloudflare poster reads it),
3. delete release assets of reels already posted (from the poster's /posted list)."""
import json, os, subprocess, urllib.request
R = "g-murtaza44/drivlume-engine"
POSTER = "https://drivlume-poster.ghulammurtaza-wa.workers.dev"
def gh(*a, check=True): return subprocess.run(["gh", *a, "-R", R], capture_output=True, text=True, check=check)
if gh("release", "view", "queue", check=False).returncode != 0:
    gh("release", "create", "queue", "--title", "Video queue (temporary, auto-deleted after posting)", "--notes", "Do not edit.")
have = set(gh("release", "view", "queue", "--json", "assets", "-q", ".assets[].name").stdout.split())
q = json.load(open("queue.json")) if os.path.exists("queue.json") else []
for f in sorted(os.listdir("posts")):
    v = f"posts/{f}/reel.mp4"
    if not os.path.exists(v): continue
    if f"{f}.mp4" not in have:
        tmp = f"/tmp/{f}.mp4"
        if not os.path.exists(tmp): os.link(v, tmp)
        gh("release", "upload", "queue", tmp); print("uploaded", f)
    if f not in q: q.append(f)
json.dump(q, open("queue.json", "w"), indent=0)
try:
    posted = {p["name"] for p in json.load(urllib.request.urlopen(POSTER + "/posted", timeout=30))}
    for name in posted & have:
        gh("release", "delete-asset", "queue", f"{name}.mp4", "-y", check=False); print("deleted posted asset", name)
except Exception as e: print("cleanup skipped:", e)
print("queue length", len(q))
