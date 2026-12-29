\getenv pass DB_PASS
BEGIN;
SET search_path=ledger,public;
CREATE ROLE carbon_app LOGIN PASSWORD :'pass' IN ROLE ledger_api;
ALTER ROLE carbon_app SET search_path=ledger,public;
GRANT INSERT,UPDATE(revoked_at) ON audit_grants TO ledger_api;
ALTER TABLE evidence_documents ADD COLUMN filename nonblank NOT NULL;
ALTER TABLE evidence_documents ADD COLUMN facility_id uuid NOT NULL;
ALTER TABLE evidence_documents ADD FOREIGN KEY(org_id,facility_id) REFERENCES facilities;
CREATE UNIQUE INDEX invoice_once ON activity_records(org_id,period_id,invoice_id,invoice_line)
    WHERE revision=1;
CREATE UNIQUE INDEX proposal_once ON activity_records(org_id,period_id,proposal_id)
    WHERE revision=1;
CREATE FUNCTION clients_for(who uuid) RETURNS TABLE(id uuid,name text,role text,workspace text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,ledger AS $$
    SELECT o.id,o.legal_name::text,m.role_code,t.name::text
    FROM memberships m JOIN organizations o ON m.org_id=o.id
      JOIN tenants t ON t.id=m.tenant_id
    WHERE m.subject_id=who AND revoked_at IS NULL AND expires_at>now()
    ORDER BY o.tax_code
$$;
CREATE FUNCTION due_orgs() RETURNS SETOF uuid
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,ledger AS $$
    SELECT DISTINCT org_id FROM jobs WHERE status IN ('READY','LEASED') AND due_at<=now()
$$;
REVOKE ALL ON FUNCTION clients_for(uuid),due_orgs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION clients_for(uuid),due_orgs() TO ledger_api;
INSERT INTO tenants VALUES
('10000000-0000-0000-0000-000000000001','DIRECT','An Phú','{}'),
('10000000-0000-0000-0000-000000000002','DIRECT','Minh Hải','{}'),
('10000000-0000-0000-0000-000000000003','CONSULTANCY','Tư vấn Xanh','{}');
INSERT INTO organizations VALUES
('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Dệt may An Phú','TEST01'),
('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','Kho lạnh Minh Hải','TEST02');
INSERT INTO memberships(org_id,tenant_id,subject_id,role_code)
SELECT id,CASE WHEN n=3 THEN '10000000-0000-0000-0000-000000000003'::uuid ELSE owner_tenant_id END,
('30000000-0000-0000-0000-00000000000'||n)::uuid,role
FROM organizations CROSS JOIN (VALUES(1,'EDITOR'),(2,'HSE_MANAGER'),(3,'EDITOR')) AS users(n,role)
WHERE n<>1 OR tax_code='TEST01';
INSERT INTO facilities(org_id,code,name,sector)
SELECT id,tax_code,CASE WHEN tax_code='TEST01' THEN 'Nhà máy Bình Dương' ELSE 'Kho Cần Thơ' END,'Công nghiệp' FROM organizations;
INSERT INTO facilities(org_id,code,name,sector)
SELECT id,'AP02','Xưởng Đồng Nai','May mặc' FROM organizations WHERE tax_code='TEST01';
INSERT INTO reporting_periods(org_id,facility_id,span,profile)
SELECT org_id,id,daterange(make_date(y,1,1),make_date(y+1,1,1)),
'{"mode":"TEST_ONLY","edition":"TEST-v1","gwp":"AR5","expected":["GRID","DO"]}'
FROM facilities CROSS JOIN generate_series(2026,2027) y;
COMMIT;
