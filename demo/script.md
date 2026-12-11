# TrustVoice 5-Minute Demo Script (MR)

| Time | Action (driver) | Expected on screen | Fallback |
| :--- | :--- | :--- | :--- |
| 0:00–0:30 | Story: mother hears cloned son's voice; stats (MR) | Title slide | n/a |
| 0:30–1:30 | Scenario A: scripted "son in trouble" call near mic (MR) | Risk card Low -> Caution -> High; reasons + "stage 3 of 4" | Press "Play sample call" |
| 1:30–2:30 | Safety Hold: caller fails code word; Telegram prompt on SP's phone -> "Not me" (MR + SP) | `confirmed_scam`, cooling-off timer, Call 1930 button | `/family` simulator |
| 2:30–3:00 | Scenario B: genuine urgent call with right code word (MR) | Stays at Caution; released by code word, no cooling-off | `TV_MODE=scenario` |
| 3:00–3:20 | Engine Lab: toggle audio lane off; still reaches High (SP) | Lane bars with reliability; "Low never means Safe" | Show recorded run |
| 3:20–4:20 | Scam Drill in Hindi or Marathi with Elder Mode; Safety Score + adaptive drill (SG) | Paused yes/no, time-to-verify, missed red flags | Offline seed-only mode |
| 4:20–4:40 | Know Your Rights & 1930 guide; audit verify, tamper row, verify again (SG + SP) | Valid, then "broken at seq N" | Screenshot |
| 4:40–5:00 | Close with measured eval numbers and roadmap (all) | Measured detection and false-alarm rates | n/a |
