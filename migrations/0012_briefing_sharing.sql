ALTER TABLE briefing_requests ADD COLUMN share_token_hash TEXT;
ALTER TABLE briefing_requests ADD COLUMN share_token_ciphertext TEXT;
ALTER TABLE briefing_requests ADD COLUMN payment_conditions TEXT;

CREATE UNIQUE INDEX idx_briefing_share_token ON briefing_requests (share_token_hash);
