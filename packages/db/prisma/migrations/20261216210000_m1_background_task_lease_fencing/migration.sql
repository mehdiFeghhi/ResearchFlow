-- M1 — additive worker lease fencing.
-- Each claim receives a fresh, unguessable lockToken (and worker identity in
-- lockedBy). Completion, failure, retry, progress and heartbeat mutations must
-- present the matching token/owner, so a stale worker whose lease was recovered
-- by another worker cannot commit a result or overwrite the new owner's state.
ALTER TABLE "BackgroundTask" ADD COLUMN "lockToken" TEXT;
