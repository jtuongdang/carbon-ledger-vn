CREATE TABLE IF NOT EXISTS ledger.recovery_codes (
  subject uuid NOT NULL REFERENCES ledger.local_users(id) ON DELETE CASCADE,
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  PRIMARY KEY(subject,digest)
);
CREATE TABLE IF NOT EXISTS ledger.security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject uuid NOT NULL REFERENCES ledger.local_users(id),
  event text NOT NULL CHECK(event IN ('codes_issued','device_replaced','password_recovered')),
  happened_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT,INSERT,DELETE ON ledger.recovery_codes TO ledger_api;
GRANT INSERT(subject,event) ON ledger.security_events TO ledger_api;
GRANT SELECT ON ledger.security_events TO ledger_api;
