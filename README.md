# 🌿 ReLife AI v3 — Repair. Reuse. Rethink.

> **Gemini Interactions API + Gemini Live API** (`@google/genai`) + **ElevenLabs TTS** + **JWT Auth** + MongoDB with automatic local fallback persistence.

---

## 🏗️ Architecture

```
ReLife AI v3
├── backend/
│   ├── server.js                   ← Express HTTP + /ws/live WebSocket server
│   ├── nodemon.json                ← Watches .js, .json, and .env changes
│   ├── lib/
│   │   ├── db.js                   ← MongoDB connection with automatic local fallback
│   │   └── localStore.js           ← Local JSON fallback store (relife-db.local)
│   ├── models/
│   │   ├── User.js                 ← Mongoose User schema
│   │   └── Session.js              ← Mongoose Session schema
│   ├── services/
│   │   ├── geminiService.js        ← Vision, decisions & step guides (@google/genai Interactions API)
│   │   ├── liveProxyService.js     ← Gemini Live WebSocket proxy (gemini-4-live)
│   │   ├── elevenLabsService.js    ← TTS: buffered + streaming (eleven_flash_v2_5)
│   │   ├── userService.js          ← Auth user CRUD (MongoDB or local fallback)
│   │   ├── sessionService.js       ← Session persistence (MongoDB or local fallback)
│   │   └── tokenService.js         ← JWT access + refresh tokens
│   ├── middleware/
│   │   ├── authMiddleware.js       ← requireAuth / optionalAuth guards
│   │   └── errorHandler.js
│   ├── controllers/
│   │   ├── authController.js       ← register, login, refresh, me, logout
│   │   ├── analysisController.js   ← analyze, repair-step, continue, complete
│   │   └── voiceController.js      ← synthesize, voices, status
│   └── routes/
│       ├── auth.js                 → /api/auth/*
│       ├── analysis.js             → /api/analysis/*  (JWT protected)
│       ├── session.js              → /api/session/*   (JWT protected)
│       └── voice.js                → /api/voice/*     (synthesize/voices JWT protected)
│
└── frontend/
    ├── public/
    │   └── pcm-processor.js        ← AudioWorklet (16kHz PCM mic capture for Live mode)
    └── app/
        ├── components/
        │   ├── AppInitializer.tsx  ← Auto-login from localStorage tokens
        │   ├── AuthScreen.tsx      ← Login + Register with validation
        │   ├── LandingScreen.tsx   ← Hero + per-user stats + mode selection
        │   ├── ScanningScreen.tsx  ← Camera + voice trigger + image upload
        │   ├── DecisionsScreen.tsx ← 5-option dashboard + TTS intro
        │   ├── RepairScreen.tsx    ← Step-by-step guide + voice commands
        │   ├── ImpactScreen.tsx    ← Impact metrics + celebration
        │   └── RealtimeScreen.tsx  ← Real-time Gemini Live voice + camera mode
        └── lib/
            ├── useGeminiLive.ts    ← WebSocket client for /ws/live + PCM playback
            ├── useElevenLabs.ts    ← ElevenLabs hook with Web Audio + browser TTS fallback
            ├── authStore.ts        ← Zustand auth + localStorage sync
            ├── store.ts            ← App phase/analysis state + isSpeaking
            ├── api.ts              ← Typed HTTP client with JWT refresh
            └── useCamera.ts        ← Camera stream + frame capture
```

---

## 🤖 Full AI Pipeline

```
📷 Camera Frame / Image Upload
      ↓
[1] Gemini Interactions API (gemini-3.5-flash-lite / gemini-4-hydrogen) ← Visual analysis
    • Object type, brand, condition, damage, repairability (JSON schema enforced)
      ↓
[2] Gemini Interactions API ← Decision engine
    • 5 sustainability options (Repair, Replace Component, Resell for Parts, Donate, Recycle)
    • Cost (INR), time, difficulty, CO₂ impact, tools & repair steps
      ↓
[3] Gemini Interactions API ← Per-step detail
    • Voice-friendly instructions, safety warnings & pro tips
      ↓
[4] ElevenLabs TTS / Web Speech API ← Voice output
    • eleven_flash_v2_5 with automatic fallback to window.speechSynthesis

🎙️ Real-Time Live Mode (/ws/live)
    • Bidirectional camera (1 FPS JPEG) + 16kHz PCM mic → gemini-4-live → 24kHz PCM audio + transcripts
```

---

## 🚀 Run Locally

### Prerequisites

- **Node.js** `>= 18` (includes `npm`)
- **Gemini API key** from [Google AI Studio](https://aistudio.google.com/) (optional for booting the UI with fallback responses, required for real AI analysis & Live mode)
- **Optional:**
  - **MongoDB** (local or MongoDB Atlas URI) — if omitted or unreachable, the backend automatically falls back to a local persistent JSON file (`backend/relife-db.local`).
  - **ElevenLabs API key** — if omitted, the frontend automatically falls back to browser `window.speechSynthesis`.

### 1. Install Dependencies & Create Env Files

**macOS / Linux (Bash):**
```bash
cd backend && npm install && cp .env.example .env
cd ../frontend && npm install && cp .env.local.example .env.local
```

**Windows (PowerShell):**
```powershell
cd backend; npm install; Copy-Item .env.example .env
cd ..\frontend; npm install; Copy-Item .env.local.example .env.local
```

### 2. Configure `backend/.env`

Edit `backend/.env` and add your API key(s):

```env
PORT=3001
NODE_ENV=development
FRONTEND_URL=http://localhost:3000

# Gemini API (get a key at https://aistudio.google.com/)
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite        # Fast default; or gemini-4-hydrogen for deeper reasoning
GEMINI_THINKING_LEVEL=minimal             # minimal|low|medium|high (gemini-4-* supports low|medium|high|xhigh)
GEMINI_LIVE_MODEL=gemini-4-live

# Optional ElevenLabs TTS (falls back to browser speechSynthesis if omitted)
ELEVENLABS_API_KEY=
ELEVENLABS_VOICE_ID=21m00Tcm4TlvDq8ikWAM

# Auth secrets (change these in production)
JWT_SECRET=change-me-to-a-long-random-access-secret
JWT_REFRESH_SECRET=change-me-to-a-long-random-refresh-secret

# Optional MongoDB (if omitted or unreachable, uses backend/relife-db.local automatically)
# MONGODB_URI=mongodb://127.0.0.1:27017/relife
```

Ensure `frontend/.env.local` points to the backend:

```env
NEXT_PUBLIC_API_URL=http://localhost:3001
```

### 3. Start Backend & Frontend

Run each server in its own terminal from the repo root:

**Terminal 1 — Backend (`http://localhost:3001`):**
```powershell
cd backend
npm run dev
```
> `nodemon.json` watches `.js`, `.json`, and `.env` files, so edits to `backend/.env` restart the server automatically.

**Terminal 2 — Frontend (`http://localhost:3000`):**
```powershell
cd frontend
npm run dev
```

Open **http://localhost:3000** in your browser → create an account → choose **Start Diagnostics** (photo/upload scan) or **Real-Time Interaction** (live camera + voice).

### 4. Verify / Run Tests

With the backend running on port `3001`, run the API integration test suite:

```powershell
cd backend
npm run test:run
```

Frontend typecheck and production build:

```powershell
cd frontend
npx tsc --noEmit
npm run build
```

---

## 🔊 ElevenLabs Integration

| Screen | What is spoken |
|---|---|
| **Decisions** | Recommendation + reasoning on load |
| **Repair** | Every step read aloud automatically |
| **Impact** | Personalised celebration message |
| **All** | Replay button to re-hear content |

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/voice/status` | Check if ElevenLabs is configured (public) |
| `POST` | `/api/voice/synthesize` | Synthesize MP3 buffer or stream (auth required) |
| `GET` | `/api/voice/voices` | List available voices on your account (auth required) |

---

## 📱 Voice Commands (Web Speech API)

| Say | Action |
|---|---|
| `"analyze"` / `"scan"` / `"capture"` | Trigger camera capture on Scanning screen |
| `"done"` / `"next"` / `"continue"` | Advance repair step |
| `"repeat"` / `"again"` | Re-read current step |
| `"help"` / `"tips"` | Read pro tips aloud |
