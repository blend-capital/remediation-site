-- One row per Didit session of an address: its history of checks. A new session adds a row,
-- a status change updates that session's row. declined_at is when the session first reached
-- Declined, so a decline is counted once per session even after a resubmission.
-- Claims from before this table get a row for their current session on its next decision.
CREATE TABLE claim_sessions (
  session_id TEXT PRIMARY KEY,
  address TEXT NOT NULL,
  status TEXT NOT NULL,
  declined_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX claim_sessions_address ON claim_sessions (address);
