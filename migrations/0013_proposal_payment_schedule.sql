ALTER TABLE proposal_payment_milestones ADD COLUMN due_date TEXT;

CREATE TABLE proposal_payment_claims (
  milestone_id TEXT PRIMARY KEY REFERENCES proposal_payment_milestones(id),
  claimed_at TEXT NOT NULL
);
