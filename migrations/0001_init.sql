-- payout_usdc is what the address is paid once verified: integer stroops (7 decimals) stored as text.
CREATE TABLE payees (
  address TEXT PRIMARY KEY,
  payout_usdc TEXT NOT NULL
);

CREATE TABLE claims (
  address TEXT PRIMARY KEY,
  didit_session_id TEXT,
  state TEXT NOT NULL CHECK (state IN ('in_progress', 'cleared', 'review', 'declined')),
  declined_count INTEGER NOT NULL DEFAULT 0,
  cleared_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX claims_didit_session_id ON claims (didit_session_id);
