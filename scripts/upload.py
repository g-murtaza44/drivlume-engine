"""Builder step: upload each new posts/<name>/reel.mp4 to the GitHub release 'queue' as <name>.mp4.
Videos are NOT committed to git. The posting workflow deletes each asset right after it is posted."""
import os, subprocess, sys
R = "g-murtaza44/drivlume-engine"
def gh(*a, check=True): return subprocess.run(["gh", *a, "-R", R], capture_output=True, text=True, check=check)
if gh("release", "view", "queue", check=False).returncode != 0:
    gh("release", "create", "queue", "--title", "Video queue (temporary, auto-deleted after posting)", "--notes", "Do not edit.")
have = set(gh("release", "view", "queue", "--json", "assets", "-q", ".assets[].name").stdout.split())
n = 0
for f in sorted(os.listdir("posts")):
    v = f"posts/{f}/reel.mp4"
    if os.path.exists(v) and f"{f}.mp4" not in have:
        os.link(v, f"/tmp/{f}.mp4") if not os.path.exists(f"/tmp/{f}.mp4") else None
        gh("release", "upload", "queue", f"/tmp/{f}.mp4"); n += 1; print("uploaded", f)
print("done, uploaded", n)
