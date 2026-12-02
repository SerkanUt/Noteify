# Hosting plan: Oracle Cloud free VM

Status: **planned, not implemented.**

Goal: let anyone use Noteify at `noteify.osutoglu.com`, linked or embedded from a page on osutoglu.com.

## Why Oracle Cloud

osutoglu.com is a static site on Netlify, which can't run Noteify's backend. The backend needs:

- PyTorch;
- about 2 GB of models;
- Redis;
- a worker that's always running;
- 4–8 GB of RAM.

| Option | Cost | Notes |
|---|---|---|
| **Oracle Cloud Always Free** | Free | ARM VM, up to 4 CPUs and 24 GB RAM. Always on. |
| Hugging Face Space | About $9/month | Docker Spaces now need the PRO plan. The free hardware is only 2 CPUs. |
| VPS (Hetzner, DigitalOcean) | About $5–20/month | Same setup as Oracle, with simpler signup. |
| Mac + Cloudflare Tunnel | Free | Only works while the Mac is on and running the app. |

Check Oracle's current Always Free terms before starting; they change from time to time.

## Speed to expect

I tested the container on a 24-second clip:

| Setup | Time |
|---|---|
| Limited to 2 CPUs | About 3 minutes |
| 10 CPUs | About 70 seconds |

A 4-CPU Oracle VM should land between the two, so plan on a few minutes of processing per minute of audio. Start with a 3–5 minute song limit.

## Code that's already written

All of the code is saved in a git stash: `stash@{0}`, "Hosting implementation (Docker + public mode) for Oracle plan". To bring it back:

```bash
git stash list            # find it
git stash pop stash@{0}   # restore it (re-applies the files below)
```

| File | What it does |
|---|---|
| `Dockerfile` | One image with the frontend build, API, Celery worker, Redis and all models (CPU PyTorch). Serves everything on port 7860. |
| `.dockerignore` | Keeps `.env` (AWS keys), the venvs, models and test audio out of the image. |
| `deploy/start.sh` | Starts Redis, the worker and the API inside the container. |
| `deploy/push_to_hf.sh` | Hugging Face deploy script. Not needed for Oracle; delete it. |
| `backend/app/core/config.py` | New settings: `STATIC_DIR`, `PUBLIC_MODE`, `MAX_AUDIO_MINUTES`, `JOBS_PER_HOUR_PER_IP`, `MAX_QUEUED_JOBS`, `JOB_TTL_HOURS`. All are off by default, so the local setup is unchanged. |
| `backend/app/main.py` | When `STATIC_DIR` is set, also serves the API under `/api` and the built frontend at `/`. |
| `backend/app/api/jobs.py` | Public-mode limits: song length, uploads per IP per hour, queue cap. Hides the GPU worker option. |
| `backend/app/services/storage.py` | Deletes uploads older than `JOB_TTL_HOURS`. |
| `frontend/src/pages/components/Uploader.jsx` | Hides "Run on" when there's no GPU worker, and shows the limits. |
| `backend/scripts/setup_models.sh` | Uses `uv` instead of conda when conda isn't installed, and can install CPU-only PyTorch. |

The image was built and tested locally: upload, transcription, score rendering and synced playback all worked inside the container.

Two build notes:
- **C compiler:** the image needs `build-essential` because `ncls`, a Transkun dependency, has to be compiled.
- **Image size:** about 9 GB.

The Docker image is built for ARM, the same as Oracle's free VMs, so the arm64 build tested on the Mac should behave the same there.

## Steps

### 1. Create the VM

1. Sign up at cloud.oracle.com. A credit card is required for verification, and Always Free resources aren't charged. The **home region** you pick is permanent. Free ARM capacity varies by region, so if creation keeps failing, try again later or pick a less busy region at signup.
2. Go to **Compute → Instances → Create instance**:
   - **Image:** Ubuntu 24.04 (aarch64).
   - **Shape:** `VM.Standard.A1.Flex`, 4 OCPUs, 24 GB memory.
   - **Boot volume:** 100 GB, to leave room for the image and models.
   - **SSH key:** add your public key.
3. Note the instance's **public IP**.

### 2. Open the web ports

You have to open them in two places:

1. **In the console:** the instance's VCN → Security List → add ingress rules for TCP **80** and **443** from `0.0.0.0/0`.
2. **On the VM:** Oracle's Ubuntu images also block these ports in iptables:
   ```bash
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```

### 3. Install Docker and run Noteify

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # log out and back in

git clone https://github.com/SerkanUt/Sheetly.git noteify && cd noteify   # with the stash re-applied and committed
docker build -t noteify .
docker run -d --name noteify --restart unless-stopped -p 127.0.0.1:7860:7860 noteify
```

The app is bound to localhost only. Caddy, set up in the next step, is the only thing exposed to the internet.

### 4. Set up the domain and HTTPS

1. **DNS:** at Namecheap (osutoglu.com → Advanced DNS), add an **A record** with host `noteify` and the VM's public IP as the value.
2. **Caddy:** install it on the VM (`sudo apt install caddy`) and put this in `/etc/caddy/Caddyfile`:
   ```
   noteify.osutoglu.com {
       reverse_proxy 127.0.0.1:7860
       request_body {
           max_size 60MB
       }
   }
   ```
   Then run `sudo systemctl reload caddy`. Caddy gets the HTTPS certificate automatically.
3. Open https://noteify.osutoglu.com.

### 5. Add it to osutoglu.com

In the `osu-website` repo:

1. Add `src/pages/noteify.astro`: a page with a back link and a full-height `<iframe src="https://noteify.osutoglu.com">`, with `allow="autoplay"`.
2. Add `{ label: 'Try it', href: '/noteify' }` to the Noteify entry's `links` in `src/data/content.ts`.
3. Commit and push; Netlify deploys it.

## Things to watch for

- **Idle reclamation:** Oracle may reclaim Always Free VMs that stay almost idle for a week. Upgrading the account to Pay As You Go, while still using only free resources, avoids this.
- **Updates:** to deploy a new version, run `git pull && docker build -t noteify . && docker rm -f noteify && docker run …`, the same `run` command as step 3.
- **Logs:** run `docker logs -f noteify`.
- **Storage:** uploads live inside the container and are deleted after 24 hours. Restarting the container also clears them.
- **Licenses:** the piano model weights are trained on MAESTRO (non-commercial), which is fine for a free portfolio demo.
