# Feature slice: snapshots

`GET /sessions/:id/snapshot` returns what the browser needs for a first load or a resync: the session, the current surface, the recent messages, the current run and that run's activity events, all as of `seq`.

- Everything is read in one read-only repeatable-read transaction, so `seq` matches the surface and the run. The stream then resumes with `?after=<seq>`.
- The current run is the active one, or else the run of the newest event.
- `activity` leaves out surface events (the surface is already included) and holds at most the newest 500. `messages` holds the newest 200.
- Visibility follows the session's case (`404 Session not found` for a foreign or hidden session).
- `surfaceOrigin` (UI milestone M9b) is the origin of the stored view, read through `events.currentSurfaceOrigin` in the same transaction; `null` when there is no view, `unknown` when no snapshot event says.
