CREATE TABLE IF NOT EXISTS ledger.extension_versions (
 org_id uuid NOT NULL, period_id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0),
 actor uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 state text NOT NULL CHECK(state IN ('DRAFT','REVIEW','ACCEPTED','RETURNED')),
 reason text NOT NULL, snapshot jsonb NOT NULL, digest bytea NOT NULL CHECK(octet_length(digest)=32),
 PRIMARY KEY(org_id,period_id,revision),
 FOREIGN KEY(org_id,period_id) REFERENCES ledger.reporting_periods(org_id,id)
);
ALTER TABLE ledger.extension_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger.extension_versions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS scoped ON ledger.extension_versions;
CREATE POLICY scoped ON ledger.extension_versions USING(org_id=current_setting('app.org_id',true)::uuid)
 WITH CHECK(org_id=current_setting('app.org_id',true)::uuid);
GRANT SELECT,INSERT ON ledger.extension_versions TO ledger_api;
