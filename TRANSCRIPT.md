# Transcript Model

The transcript is the complete record of player inputs for a match. Its SHA-256 is written on-chain when the match
closes, so anyone can check that a recorded result matches the inputs that produced it.

---

## Structure

`GET /transcript/{roomId}` returns the transcript as JSON:

```json
{
  "rounds": [
    {
      "seed": 123456789,
      "mapIndex": 3,
      "winner": 0,
      "transcript": [
        [{ "buttons": 1, "aim_x": 127, "aim_y": 0 }, { "buttons": 0, "aim_x": -127, "aim_y": 0 }]
      ]
    }
  ],
  "usernames": ["Ana", "Beto"],
  "characters": [0, 2]
}
```

- One entry per round played, in order. Each round has its own seed and arena (`mapIndex` into `MAP_POOL`).
- `transcript` holds one pair of inputs per tick (60 Hz, up to 1800 ticks per round).
- `buttons` is the button bitmask without the taunt bit (cosmetic, it does not affect the sim); `aim_x` and `aim_y` are
  signed bytes.

---

## Hashing

`transcript_hash = SHA-256(JSON of the object above)`, exactly as the server serializes it (the bytes served by
`/transcript/{roomId}`). The server computes it when the match ends and passes it to `finish_match`.

---

## Checking a match

1. Read the record on-chain: `get_match(session_id)` returns players, score, winner and `transcript_hash`.
2. Download `/transcript/{roomId}` and hash it: it must equal `transcript_hash`.
3. Replay each round with the engine (`services/engine`, or the WASM build) from its seed and arena: the round winners
   must give the recorded score and winner.

---

## Integrity guarantees

**Current (server-authoritative):**
- The server records every round's inputs during gameplay
- The match is opened on-chain when it starts and closed with the result and the transcript hash when it ends
- The engine is deterministic, so the transcript fully determines the result

**Future:**
- Players sign input batches (non-repudiation)
- Server verifies signatures

---

## Data availability

- Persisted in server SQLite (survives room cleanup and server restarts)
- Available via `GET /transcript/{roomId}`
- Optionally pinned to IPFS through Pinata (`PINATA_JWT`); the CID is shown in the match detail
