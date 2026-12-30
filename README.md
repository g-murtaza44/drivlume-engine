# Drivlume engine
Posts @drivlume reels to Instagram (reel + story) and Threads.
- `.github/workflows/post.yml`: fixed schedule, 5 short runs a day, one reel per run, exits when the queue is empty. No self-triggering.
- Videos are never committed. The builder uploads each `posts/<name>/reel.mp4` to the `queue` release (`scripts/upload.py`); the post workflow deletes the asset right after posting.
- Secrets: IG_TOKEN (never-expiring page token), THREADS_TOKEN.
