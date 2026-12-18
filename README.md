# C Lab Arena — Practice & Contest Judge

A tablet-friendly, zero-dependency Node.js + GCC web app for practicing C programming lab external exams with real compilation, custom stdin, visible/hidden test cases, and contest timer.

## Features
- Real C compilation & execution via GCC (`-std=c17 -O2 -Wall -Wextra -lm`)
- All 31 C Lab External questions (`1A`–`15C`) with 134 GCC-verified test cases in `data/contest.json`
- Tablet-friendly responsive UI with `Problem` / `Code` / `Console` switcher and one-tap C symbol bar
- Support for real CLI arguments (`15A`) and File I/O simulation (`14A`, `14B`)
- Contest countdown timer, submission history, local auto-save drafts, and Scratchpad mode
- Add / edit / delete problems and export contest JSON

## Run Locally
```bash
node server.js
```
Requires Node.js >= 18 and `gcc` installed on PATH.

## Deploy with Docker (Render / Railway / Koyeb / Hugging Face Spaces)
This repo includes a `Dockerfile` that installs `gcc` and runs the server on `0.0.0.0:${PORT:-3000}` as a non-root user.
