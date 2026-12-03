# Dino Run — Jump Edition (with MediaPipe Hand Control)

A minimal 2D endless runner inspired by Google Chrome's Dino game, using **only the Jump command** to clear ground obstacles, controllable via keyboard/tap or webcam hand gestures powered by MediaPipe.

## Run Locally

Serve the folder over HTTP (required for webcam permissions & ES module loading):

```bash
cd Dino-Run-Jump-Edition-with-MediaPipe-Hand-Control-
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8000`.

## Controls

- **Keyboard / Mouse**: `Space`, `↑`, `W`, or **Click / Tap** on the canvas to start, jump, and restart.
- **MediaPipe Hand Control**:
  1. Click **Enable Hand Control** and grant webcam permission.
  2. Choose your preferred jump gesture:
     - **Pinch (Thumb + Index)** *(default)* — touch thumb and index fingertips together to jump.
     - **Open Palm (From Fist)** — open 3+ fingers from a closed fist to jump.
     - **Index Finger Up** — extend your index finger upward to jump.
  3. Watch the mirrored preview with live hand landmark overlay and status indicator.
- **Sound: ON/OFF** toggles procedural Web Audio sound effects.
