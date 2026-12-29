\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path=ledger,public;
-- Freshly inserted batches have no statistics. An index starting with just
-- the common tenant/run prefix makes a foreign key lookup scan every line.
DO $$
DECLARE legacy text;
BEGIN
 SELECT conname INTO legacy FROM pg_constraint
 WHERE conrelid='ledger.emission_entries'::regclass AND contype='u'
 AND pg_get_constraintdef(oid)='UNIQUE (org_id, run_id, activity_id, segment, basis, gas, component)';
 IF legacy IS NOT NULL THEN
   EXECUTE format('ALTER TABLE ledger.emission_entries DROP CONSTRAINT %I',legacy);
   ALTER TABLE emission_entries ADD CONSTRAINT emission_component_once
     UNIQUE(activity_id,org_id,run_id,segment,basis,gas,component);
   DROP INDEX IF EXISTS entries_by_activity;
   DROP INDEX IF EXISTS activity_source;
   CREATE INDEX activity_by_source ON activity_records(source_key,org_id,period_id,category);
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS local_users(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), login text UNIQUE NOT NULL,
 password_hash text, otp text, last_step bigint NOT NULL DEFAULT -1,
 disabled boolean NOT NULL DEFAULT false
);
INSERT INTO local_users(id,login) SELECT ('30000000-0000-0000-0000-00000000000'||i)::uuid,n
FROM (values(1,'editor'),(2,'hse'),(3,'consultant'),(4,'auditor')) u(i,n)
ON CONFLICT(id) DO NOTHING;
CREATE TABLE IF NOT EXISTS login_limits(
 subject uuid PRIMARY KEY REFERENCES local_users ON DELETE CASCADE,
 attempts integer NOT NULL, valid_until timestamptz NOT NULL
);
GRANT SELECT,INSERT,UPDATE,DELETE ON login_limits TO ledger_api;
CREATE TABLE IF NOT EXISTS local_sessions(
 id uuid PRIMARY KEY, subject uuid NOT NULL REFERENCES local_users,
 strong boolean NOT NULL, valid_until timestamptz NOT NULL
);
GRANT SELECT,UPDATE(otp,last_step,password_hash) ON local_users TO ledger_api;
GRANT SELECT,INSERT,DELETE ON local_sessions TO ledger_api;

-- Only the designated local installation owner may create a separate company.
CREATE OR REPLACE FUNCTION onboard(actor uuid, company uuid, title text, tax text, operator_name text, pwd text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ledger AS $$
DECLARE tenant uuid:=gen_random_uuid(); editor uuid:=gen_random_uuid();
BEGIN
 IF actor<>'30000000-0000-0000-0000-000000000002'::uuid OR actor IS NULL OR NOT EXISTS
 (SELECT FROM local_users WHERE id=actor AND otp IS NOT NULL AND NOT disabled)
 THEN RAISE EXCEPTION 'Owner required'; END IF;
 INSERT INTO local_users(id,login,password_hash) VALUES(editor,operator_name,pwd);
 INSERT INTO tenants VALUES(tenant,'DIRECT',title,'{}');
 INSERT INTO organizations VALUES(company,tenant,title,tax);
 INSERT INTO memberships(org_id,tenant_id,subject_id,role_code)
 VALUES(company,tenant,actor,'HSE_MANAGER'),(company,tenant,editor,'EDITOR');
 RETURN editor;
END $$;
REVOKE ALL ON FUNCTION onboard(uuid,uuid,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION onboard(uuid,uuid,text,text,text,text) TO ledger_api;
CREATE OR REPLACE FUNCTION invite_editor(owner_id uuid, company uuid, account text, pwd text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ledger AS $$
DECLARE editor uuid;
BEGIN
 IF company IS DISTINCT FROM current_setting('app.org_id')::uuid OR
    owner_id IS DISTINCT FROM '30000000-0000-0000-0000-000000000002'::uuid OR
    NOT EXISTS(SELECT FROM memberships m JOIN local_users u ON m.subject_id=u.id
      WHERE m.org_id=company AND m.subject_id=owner_id AND m.role_code='HSE_MANAGER'
      AND NOT u.disabled AND u.otp IS NOT NULL AND m.revoked_at IS NULL AND m.expires_at>now())
 THEN RAISE EXCEPTION 'Owner required'; END IF;
 INSERT INTO local_users(login,password_hash) VALUES(account,pwd) RETURNING id INTO editor;
 INSERT INTO memberships(org_id,tenant_id,subject_id,role_code)
 SELECT company,owner_tenant_id,editor,'EDITOR' FROM organizations WHERE id=company;
 RETURN editor;
END $$;
REVOKE ALL ON FUNCTION invite_editor(uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION invite_editor(uuid,uuid,text,text) TO ledger_api;
GRANT UPDATE(disabled) ON local_users TO ledger_api;
CREATE TABLE IF NOT EXISTS equipment(
 org_id uuid NOT NULL,facility_id uuid NOT NULL,id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 code nonblank NOT NULL,title nonblank NOT NULL,kind text NOT NULL CHECK(kind IN ('METER','VEHICLE','MACHINE','AREA')),
 responsible nonblank NOT NULL,active boolean NOT NULL DEFAULT true,
 UNIQUE(org_id,facility_id,code),FOREIGN KEY(org_id,facility_id) REFERENCES facilities);
ALTER TABLE equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE equipment FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS scoped ON equipment;
CREATE POLICY scoped ON equipment USING(org_id=current_setting('app.org_id',true)::uuid)
 WITH CHECK(org_id=current_setting('app.org_id',true)::uuid);
GRANT SELECT,INSERT,UPDATE(active) ON equipment TO ledger_api;
COMMIT;
