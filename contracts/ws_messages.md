# TrustVoice Frozen WebSocket & REST Contracts

> **Status:** FROZEN after Hour 1. Additive changes only via a `contract-change` PR approved by MR, SP, and SG.

## 1. WebSocket Endpoint

- **URL:** `/ws/session/{session_id}`
- **Transport:** Native FastAPI WebSocket
- **Framing:**
  - JSON text frames for control & status events
  - Binary frames for raw microphone audio (`pcm_s16le`, `16000 Hz`, `mono`, `100 ms` = `3,200 bytes`)

---

## 2. Enums & Canonical Values

### Risk Levels (`level`)
- `low` (fused score `< 0.25`; if `confidence < 0.50`, UI must display `"Low (limited evidence)"`, never `"Safe"`)
- `caution` (fused score `0.25 <= score < 0.50`)
- `high` (fused score `0.50 <= score < 0.75`)
- `critical` (fused score `>= 0.75`)

### Hold Statuses (`status`)
- `none`
- `codeword`
- `awaiting_circle`
- `released`
- `confirmed_scam`
- `held_no_reply`
- `cooling_off`
- `handover`

---

## 3. Client -> Server Messages

### 3.1 `session.start`
```json
{
  "type": "session.start",
  "mode": "live",
  "lang": "en",
  "scenario_id": "digital_arrest",
  "caller_number": "+919800000000",
  "local_time": "2026-12-11T23:15:00+05:30"
}
```
- `mode`: `"live" | "quick" | "scenario"` (required)
- `lang`: `"en" | "hi" | "mr"` (required)
- `scenario_id`: `string | null` (optional; used when `mode == "scenario"`)
- `caller_number`: `string | null` (optional)
- `local_time`: `string | null` (ISO-8601 timestamp, optional)

### 3.2 `audio.config` (followed by binary PCM frames)
```json
{
  "type": "audio.config",
  "format": "pcm_s16le",
  "sample_rate": 16000,
  "channels": 1,
  "frame_bytes": 3200
}
```
Binary frames sent immediately after `audio.config` must be 3,200 bytes (100 ms of 16 kHz mono signed 16-bit little-endian PCM).

### 3.3 `quick.submit`
```json
{
  "type": "quick.submit",
  "answers": {
    "who": "police-CBI-customs",
    "ask": "OTP-PIN",
    "behaviour": "secrecy",
    "origin": "unknown"
  }
}
```
- `who`: `"family" | "bank" | "police-CBI-customs" | "courier-other"`
- `ask`: `"OTP-PIN" | "money" | "cash_handover" | "personal_details" | "nothing"`
- `behaviour`: `"urgent" | "secrecy" | "arrest_threat" | "stay_on_line" | "none"` (or array of selected behaviours if multi-select)
- `origin`: `"unknown" | "known_but_new" | "hidden-intl" | "saved_contact"`

### 3.4 `hold.codeword_attempt`
```json
{
  "type": "hold.codeword_attempt",
  "answer_text": "mango-42",
  "refused": false
}
```
- Provide `answer_text` when the user types what the caller answered, OR `"refused": true` when the user taps "caller refused". Never log or echo the plain code word back to UI or audit log.

### 3.5 `hold.user_action`
```json
{
  "type": "hold.user_action",
  "action": "call_known_number_done"
}
```
- `action`: `"call_known_number_done" | "end_call"`

---

## 4. Server -> Client Messages

### 4.1 `risk.update`
```json
{
  "type": "risk.update",
  "session_id": "s1",
  "t_ms": 9000,
  "level": "high",
  "score": 0.71,
  "confidence": 0.82,
  "lanes": {
    "audio": { "score": 0.40, "reliability": 0.30 },
    "conversation": { "score": 0.82, "reliability": 0.85 },
    "context": { "score": 0.50, "reliability": 1.0 }
  },
  "reasons": [
    { "code": "otp", "text_key": "reason.otp" },
    { "code": "secrecy", "text_key": "reason.secrecy" }
  ],
  "stage": {
    "script": "digital_arrest",
    "index": 3,
    "total": 4
  },
  "hold_recommended": true
}
```

### 4.2 `transcript.partial`
UI display only — **never persisted or written to the audit log**.
```json
{
  "type": "transcript.partial",
  "t_ms": 4500,
  "text": "Sir this is Mumbai Crime Branch, share the OTP immediately",
  "lang": "en"
}
```

### 4.3 `hold.state`
```json
{
  "type": "hold.state",
  "status": "awaiting_circle",
  "contact_current": "Son (Aarav)",
  "deadline_ts": 1797000000,
  "escalation_idx": 0
}
```

### 4.4 `audit.entry`
```json
{
  "type": "audit.entry",
  "seq": 4,
  "event": "risk.level_changed",
  "hash_prefix": "9f3c1a2b"
}
```

### 4.5 `system.mode`
```json
{
  "type": "system.mode",
  "fallback": "local_simulator",
  "reason": "SMS provider not configured in demo mode; switched to /family local simulator"
}
```

---

## 5. REST Endpoint Prefixes

| Prefix | Owner | Purpose |
| :--- | :--- | :--- |
| `/api/core/*` | MR | Session management, Safety Hold controls, Trusted Circle invites & `/family` simulator endpoints, health |
| `/api/risk/*` | SP | WAV analysis (`EngineLab`), scenario replay, audit log list & `/api/risk/audit/verify`, eval metrics, health |
| `/api/academy/*` | SG | Quiz rounds, 4 scam drills, scoring & adaptive picker, Awareness Hub & 1930 rights seed endpoints, health |
