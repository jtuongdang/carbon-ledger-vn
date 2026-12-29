-- CarbonLedger VN | Phase 0, §3 | PostgreSQL 16
-- Design reference for an empty database. Run as a migration owner with CREATEROLE.
BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE ROLE ledger_api NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE SCHEMA ledger;
REVOKE ALL ON SCHEMA ledger FROM PUBLIC;
SET LOCAL search_path = ledger, public;

CREATE DOMAIN digest32 AS bytea CHECK (octet_length(VALUE) = 32);
CREATE DOMAIN amount AS numeric(28,12) CHECK (VALUE <> 'NaN'::numeric);
CREATE DOMAIN fraction AS numeric(18,15) CHECK (VALUE BETWEEN 0 AND 1);
CREATE DOMAIN days AS daterange CHECK (
    NOT isempty(VALUE) AND isfinite(lower(VALUE)) AND isfinite(upper(VALUE))
    AND NOT lower_inf(VALUE) AND NOT upper_inf(VALUE)
);
CREATE DOMAIN nonblank AS text CHECK (btrim(VALUE) <> '');

-- Control plane. A consulting firm is a tenant of kind CONSULTANCY.
CREATE TABLE tenants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind text NOT NULL CHECK (kind IN ('DIRECT','CONSULTANCY')),
    name nonblank NOT NULL,
    branding jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE organizations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_tenant_id uuid NOT NULL REFERENCES tenants,
    legal_name nonblank NOT NULL,
    tax_code nonblank NOT NULL UNIQUE
);
CREATE TABLE memberships (
    org_id uuid NOT NULL REFERENCES organizations,
    tenant_id uuid NOT NULL REFERENCES tenants,
    subject_id uuid NOT NULL,
    role_code text NOT NULL CHECK (role_code IN
        ('ORG_ADMIN','EDITOR','HSE_MANAGER','AUDITOR','VIEWER')),
    expires_at timestamptz NOT NULL DEFAULT 'infinity',
    revoked_at timestamptz,
    PRIMARY KEY (org_id,tenant_id,subject_id,role_code)
);
CREATE INDEX access_by_subject ON memberships(subject_id,tenant_id) WHERE revoked_at IS NULL;

CREATE TABLE facilities (
    org_id uuid NOT NULL REFERENCES organizations,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    code nonblank NOT NULL,
    name nonblank NOT NULL,
    sector nonblank NOT NULL,
    timezone nonblank NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    PRIMARY KEY (org_id,id), UNIQUE (org_id,code)
);
CREATE TABLE reporting_periods (
    org_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    facility_id uuid NOT NULL,
    span days NOT NULL,
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    prior_id uuid,
    reason text,
    profile jsonb NOT NULL CHECK (jsonb_typeof(profile) = 'object'),
    PRIMARY KEY (org_id,id),
    UNIQUE (org_id,id,facility_id,span),
    FOREIGN KEY (org_id,facility_id) REFERENCES facilities,
    FOREIGN KEY (org_id,prior_id,facility_id,span)
        REFERENCES reporting_periods(org_id,id,facility_id,span),
    CHECK ((revision = 1 AND prior_id IS NULL) OR
           (revision > 1 AND prior_id IS NOT NULL AND length(btrim(coalesce(reason,''))) > 0)),
    EXCLUDE USING gist (org_id WITH =, facility_id WITH =, revision WITH =, span WITH &&)
);
CREATE UNIQUE INDEX one_successor ON reporting_periods(org_id,prior_id) WHERE prior_id IS NOT NULL;

CREATE TABLE evidence_documents (
    org_id uuid NOT NULL REFERENCES organizations,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    sha256 digest32 NOT NULL,
    object_key nonblank NOT NULL,
    version_id nonblank NOT NULL,
    media_type nonblank NOT NULL,
    byte_count bigint NOT NULL CHECK (byte_count > 0),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id,id), UNIQUE (org_id,sha256),
    UNIQUE (org_id,object_key,version_id)
);
CREATE TABLE invoices (
    org_id uuid NOT NULL REFERENCES organizations,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    seller_tax_code nonblank NOT NULL,
    invoice_serial nonblank NOT NULL,
    invoice_no nonblank NOT NULL,
    issued_on date NOT NULL,
    kind text NOT NULL CHECK (kind IN ('ORIGINAL','ADJUSTMENT','REPLACEMENT','CANCELLATION')),
    original_id uuid,
    PRIMARY KEY (org_id,id),
    UNIQUE (org_id,seller_tax_code,invoice_serial,invoice_no),
    FOREIGN KEY (org_id,original_id) REFERENCES invoices,
    CHECK ((kind = 'ORIGINAL') = (original_id IS NULL) AND id IS DISTINCT FROM original_id)
);
CREATE TABLE invoice_documents (
    org_id uuid NOT NULL, invoice_id uuid NOT NULL, document_id uuid NOT NULL,
    PRIMARY KEY (org_id,invoice_id,document_id),
    FOREIGN KEY (org_id,invoice_id) REFERENCES invoices,
    FOREIGN KEY (org_id,document_id) REFERENCES evidence_documents
);
CREATE INDEX invoice_by_file ON invoice_documents(org_id,document_id);
CREATE TABLE proposals (
    org_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
    document_id uuid NOT NULL,
    extractor_version nonblank NOT NULL,
    line_key nonblank NOT NULL,
    fields jsonb NOT NULL CHECK (jsonb_typeof(fields) = 'object'),
    confidence_score fraction,
    flags text[] NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id,id),
    UNIQUE (org_id,document_id,extractor_version,line_key),
    FOREIGN KEY (org_id,document_id) REFERENCES evidence_documents
);

-- Immutable editions. Correcting history publishes a new complete edition.
CREATE TABLE emission_factors (
    org_id uuid NOT NULL REFERENCES organizations,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    edition nonblank NOT NULL, method nonblank NOT NULL,
    source_code nonblank NOT NULL, region nonblank NOT NULL,
    gas nonblank NOT NULL, numerator nonblank NOT NULL, denominator nonblank NOT NULL,
    value amount NOT NULL CHECK (value >= 0),
    valid_from date NOT NULL, valid_to date NOT NULL,
    gwp_version nonblank NOT NULL,
    source_citation nonblank NOT NULL, source_hash digest32 NOT NULL,
    published_on date NOT NULL, uncertainty_pct amount CHECK (uncertainty_pct >= 0),
    PRIMARY KEY (org_id,id), CHECK (valid_from < valid_to),
    EXCLUDE USING gist (org_id WITH =, edition WITH =, method WITH =,
        source_code WITH =, region WITH =, gas WITH =, numerator WITH =,
        denominator WITH =, gwp_version WITH =, daterange(valid_from,valid_to,'[)') WITH &&)
);
CREATE TABLE activity_records (
    org_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
    period_id uuid NOT NULL, logical_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    action text NOT NULL CHECK (action IN ('POST','VOID')),
    proposal_id uuid, invoice_id uuid, invoice_line text,
    source_key nonblank NOT NULL, category nonblank NOT NULL,
    service_span days NOT NULL, slice_span days NOT NULL,
    raw_qty amount NOT NULL, raw_unit nonblank NOT NULL,
    quantity amount NOT NULL, unit nonblank NOT NULL,
    inputs jsonb NOT NULL CHECK (jsonb_typeof(inputs) = 'object'),
    quality text NOT NULL CHECK (quality IN ('MEASURED','INVOICED','ESTIMATED')),
    uncertainty_pct amount CHECK (uncertainty_pct >= 0),
    factor_override_id uuid, requires_approval boolean NOT NULL,
    author_id uuid NOT NULL, content_hash digest32 NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id,id), UNIQUE (org_id,period_id,id),
    UNIQUE (org_id,period_id,logical_id,revision),
    FOREIGN KEY (org_id,period_id) REFERENCES reporting_periods,
    FOREIGN KEY (org_id,proposal_id) REFERENCES proposals,
    FOREIGN KEY (org_id,invoice_id) REFERENCES invoices,
    FOREIGN KEY (org_id,factor_override_id) REFERENCES emission_factors,
    CHECK ((invoice_id IS NULL) = (invoice_line IS NULL)),
    CHECK (slice_span <@ service_span),
    CHECK (factor_override_id IS NULL OR requires_approval)
);
CREATE INDEX activity_source ON activity_records(org_id,period_id,source_key,category);
CREATE INDEX activity_invoice ON activity_records(org_id,invoice_id,invoice_line);
CREATE INDEX activity_proposal ON activity_records(org_id,proposal_id);
CREATE TABLE activity_evidence (
    org_id uuid NOT NULL, period_id uuid NOT NULL, activity_id uuid NOT NULL,
    document_id uuid NOT NULL, field_key nonblank NOT NULL,
    locator jsonb NOT NULL CHECK (jsonb_typeof(locator) = 'object' AND locator ? 'type'),
    PRIMARY KEY (org_id,activity_id,document_id,field_key),
    FOREIGN KEY (org_id,period_id,activity_id) REFERENCES activity_records(org_id,period_id,id),
    FOREIGN KEY (org_id,document_id) REFERENCES evidence_documents
);
CREATE INDEX trace_from_document ON activity_evidence(org_id,document_id,activity_id);
CREATE TABLE approval_requests (
    org_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
    period_id uuid NOT NULL, activity_id uuid NOT NULL,
    requested_by uuid NOT NULL, reason nonblank NOT NULL,
    diff jsonb NOT NULL, basis_hash digest32 NOT NULL,
    requested_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id,id), UNIQUE (org_id,activity_id),
    UNIQUE (org_id,period_id,id,requested_by),
    FOREIGN KEY (org_id,period_id,activity_id) REFERENCES activity_records(org_id,period_id,id)
);
CREATE TABLE approval_decisions (
    org_id uuid NOT NULL, period_id uuid NOT NULL, request_id uuid NOT NULL,
    requested_by uuid NOT NULL, reviewer_id uuid NOT NULL,
    reviewer_role text NOT NULL CHECK (reviewer_role IN ('HSE_MANAGER','AUDITOR')),
    approved boolean NOT NULL, reason nonblank NOT NULL,
    decided_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id,request_id),
    FOREIGN KEY (org_id,period_id,request_id,requested_by)
        REFERENCES approval_requests(org_id,period_id,id,requested_by),
    CHECK (requested_by <> reviewer_id)
);

-- The run is the seal. Insert its children first in the same transaction.
CREATE TABLE calculation_runs (
    org_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
    period_id uuid NOT NULL, engine_version nonblank NOT NULL,
    engine_digest digest32 NOT NULL, input_hash digest32 NOT NULL,
    snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
    totals jsonb NOT NULL, checksum digest32 NOT NULL,
    locked_by uuid NOT NULL, locked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id,id), UNIQUE (org_id,period_id), UNIQUE (org_id,period_id,id),
    FOREIGN KEY (org_id,period_id) REFERENCES reporting_periods
);
CREATE TABLE factor_snapshots (
    org_id uuid NOT NULL, period_id uuid NOT NULL, run_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    factor_id uuid NOT NULL, frozen_bundle jsonb NOT NULL, checksum digest32 NOT NULL,
    PRIMARY KEY (org_id,run_id,id),
    FOREIGN KEY (org_id,factor_id) REFERENCES emission_factors,
    FOREIGN KEY (org_id,period_id,run_id) REFERENCES calculation_runs(org_id,period_id,id)
        DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE emission_entries (
    org_id uuid NOT NULL, period_id uuid NOT NULL, run_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(), activity_id uuid NOT NULL,
    factor_snapshot_id uuid NOT NULL, segment days NOT NULL,
    scope smallint NOT NULL CHECK (scope BETWEEN 1 AND 3),
    basis text NOT NULL CHECK (basis IN ('DIRECT','LOCATION','MARKET','VALUE_CHAIN','MEMO')),
    gas nonblank NOT NULL, component nonblank NOT NULL,
    formula_id nonblank NOT NULL, formula_text nonblank NOT NULL,
    operands jsonb NOT NULL, gas_kg amount, tco2e amount NOT NULL,
    uncertainty_pct amount CHECK (uncertainty_pct >= 0),
    checksum digest32 NOT NULL,
    PRIMARY KEY (org_id,run_id,id),
    UNIQUE (org_id,run_id,activity_id,segment,basis,gas,component),
    FOREIGN KEY (org_id,period_id,activity_id) REFERENCES activity_records(org_id,period_id,id),
    FOREIGN KEY (org_id,run_id,factor_snapshot_id) REFERENCES factor_snapshots,
    FOREIGN KEY (org_id,period_id,run_id) REFERENCES calculation_runs(org_id,period_id,id)
        DEFERRABLE INITIALLY DEFERRED,
    CHECK (basis = 'MEMO' OR (scope = 1 AND basis = 'DIRECT')
        OR (scope = 2 AND basis IN ('LOCATION','MARKET'))
        OR (scope = 3 AND basis = 'VALUE_CHAIN'))
);
CREATE INDEX entries_by_activity ON emission_entries(org_id,activity_id);
CREATE TABLE report_lines (
    org_id uuid NOT NULL, period_id uuid NOT NULL, run_id uuid NOT NULL,
    line_key nonblank NOT NULL, measure nonblank NOT NULL,
    unit nonblank NOT NULL, value amount NOT NULL, mapping_version nonblank NOT NULL,
    PRIMARY KEY (org_id,run_id,line_key),
    FOREIGN KEY (org_id,period_id,run_id) REFERENCES calculation_runs(org_id,period_id,id)
        DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE line_entries (
    org_id uuid NOT NULL, period_id uuid NOT NULL, run_id uuid NOT NULL,
    line_key nonblank NOT NULL, entry_id uuid NOT NULL, contribution amount NOT NULL,
    PRIMARY KEY (org_id,run_id,line_key,entry_id),
    FOREIGN KEY (org_id,run_id,line_key) REFERENCES report_lines,
    FOREIGN KEY (org_id,run_id,entry_id) REFERENCES emission_entries,
    FOREIGN KEY (org_id,period_id,run_id) REFERENCES calculation_runs(org_id,period_id,id)
        DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX lines_by_entry ON line_entries(org_id,run_id,entry_id);
CREATE TABLE production_outputs (
    org_id uuid NOT NULL, period_id uuid NOT NULL, run_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    product_code nonblank NOT NULL, hs_code text NOT NULL CHECK (hs_code ~ '^[0-9]{6,10}$'),
    cn_code text CHECK (cn_code ~ '^[0-9]{8}$'), production_line_id uuid NOT NULL,
    process_code nonblank NOT NULL, output_t amount NOT NULL CHECK (output_t > 0),
    route_inputs jsonb NOT NULL,
    PRIMARY KEY (org_id,run_id,id),
    UNIQUE (org_id,run_id,production_line_id,process_code,product_code),
    FOREIGN KEY (org_id,period_id,run_id) REFERENCES calculation_runs(org_id,period_id,id)
        DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE allocations (
    org_id uuid NOT NULL, period_id uuid NOT NULL, run_id uuid NOT NULL,
    entry_id uuid NOT NULL, output_id uuid NOT NULL,
    allocation_ratio fraction NOT NULL, driver nonblank NOT NULL, allocated_tco2e amount NOT NULL,
    PRIMARY KEY (org_id,run_id,entry_id,output_id),
    FOREIGN KEY (org_id,run_id,entry_id) REFERENCES emission_entries,
    FOREIGN KEY (org_id,run_id,output_id) REFERENCES production_outputs,
    FOREIGN KEY (org_id,period_id,run_id) REFERENCES calculation_runs(org_id,period_id,id)
        DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX by_product ON allocations(org_id,run_id,output_id);
CREATE TABLE report_exports (
    org_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), run_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('VN06_DOCX','VN06_XLSX','CBAM_XLSX','EVIDENCE_ZIP')),
    template_version nonblank NOT NULL, options_hash digest32 NOT NULL,
    object_key nonblank NOT NULL, version_id nonblank NOT NULL, sha256 digest32 NOT NULL,
    created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id,id), FOREIGN KEY (org_id,run_id) REFERENCES calculation_runs,
    UNIQUE (org_id,run_id,kind,template_version,options_hash)
);
CREATE TABLE audit_grants (
    org_id uuid NOT NULL, run_id uuid NOT NULL, subject_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(), issued_by uuid NOT NULL,
    allow_original boolean NOT NULL DEFAULT false,
    expires_at timestamptz NOT NULL, revoked_at timestamptz,
    PRIMARY KEY (org_id,id), FOREIGN KEY (org_id,run_id) REFERENCES calculation_runs
);
CREATE INDEX active_grants ON audit_grants(org_id,subject_id,run_id) WHERE revoked_at IS NULL;
CREATE TABLE audit_logs (
    org_id uuid NOT NULL REFERENCES organizations, seq bigint NOT NULL CHECK (seq > 0),
    actor_id uuid NOT NULL, action nonblank NOT NULL,
    target nonblank NOT NULL, reason nonblank NOT NULL, detail jsonb NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    prev_hash digest32 NOT NULL, event_hash digest32 NOT NULL,
    PRIMARY KEY (org_id,seq), UNIQUE (org_id,prev_hash), UNIQUE (org_id,event_hash)
);
CREATE INDEX audit_by_target ON audit_logs(org_id,target,seq DESC);

-- Operational records. Expiration and retries must never delete business history.
CREATE TABLE request_keys (
    org_id uuid NOT NULL REFERENCES organizations, subject_id uuid NOT NULL,
    route nonblank NOT NULL, key nonblank NOT NULL, body_hash digest32 NOT NULL,
    http_status smallint NOT NULL CHECK (http_status BETWEEN 200 AND 599),
    response jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id,subject_id,route,key)
);
CREATE TABLE jobs (
    org_id uuid NOT NULL REFERENCES organizations, id uuid NOT NULL DEFAULT gen_random_uuid(),
    kind text NOT NULL CHECK (kind IN ('EXTRACT','RENDER')),
    document_id uuid, run_id uuid, requested_by uuid NOT NULL,
    job_key digest32 NOT NULL, payload jsonb NOT NULL, result jsonb,
    status text NOT NULL CHECK (status IN ('READY','LEASED','DONE','DEAD')),
    attempt integer NOT NULL DEFAULT 0 CHECK (attempt >= 0),
    due_at timestamptz NOT NULL DEFAULT now(), lease_id uuid,
    PRIMARY KEY (org_id,id), UNIQUE (org_id,job_key),
    FOREIGN KEY (org_id,document_id) REFERENCES evidence_documents,
    FOREIGN KEY (org_id,run_id) REFERENCES calculation_runs,
    CHECK ((kind = 'EXTRACT' AND document_id IS NOT NULL AND run_id IS NULL) OR
           (kind = 'RENDER' AND run_id IS NOT NULL AND document_id IS NULL)),
    CHECK ((status = 'LEASED') = (lease_id IS NOT NULL))
);
CREATE INDEX pending_jobs ON jobs(org_id,due_at) WHERE status IN ('READY','LEASED');
CREATE TABLE inbox (
    org_id uuid NOT NULL, job_id uuid NOT NULL, result_hash digest32 NOT NULL,
    accepted_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id,job_id), FOREIGN KEY (org_id,job_id) REFERENCES jobs
);

-- No updates to immutable tables. Every period-scoped insert takes the same row lock.
CREATE FUNCTION protect_period() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, ledger AS $$
DECLARE
    bounds daterange;
BEGIN
    SELECT span INTO STRICT bounds FROM reporting_periods
      WHERE org_id = NEW.org_id AND id = NEW.period_id FOR UPDATE;
    IF EXISTS (SELECT FROM calculation_runs WHERE org_id = NEW.org_id AND period_id = NEW.period_id)
    THEN RAISE EXCEPTION 'PERIOD_LOCKED' USING ERRCODE = 'P0423'; END IF;
    IF TG_TABLE_NAME = 'activity_records' THEN
        IF NOT (NEW.slice_span <@ bounds) THEN RAISE EXCEPTION 'OUTSIDE_PERIOD'; END IF;
    ELSIF TG_TABLE_NAME = 'emission_entries' THEN
        IF NOT EXISTS (SELECT FROM activity_records a WHERE a.org_id = NEW.org_id
           AND a.id = NEW.activity_id AND a.action = 'POST' AND NEW.segment <@ a.slice_span)
        THEN RAISE EXCEPTION 'INVALID_SEGMENT'; END IF;
    END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION validate_seal() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, ledger AS $$
BEGIN
    IF EXISTS (
        SELECT FROM (
            SELECT DISTINCT ON (logical_id) * FROM activity_records
            WHERE org_id = NEW.org_id AND period_id = NEW.period_id
            ORDER BY logical_id, revision DESC
        ) a
        WHERE NOT EXISTS (SELECT FROM activity_evidence e WHERE e.org_id = a.org_id AND e.activity_id = a.id)
           OR (a.requires_approval AND NOT EXISTS (
               SELECT FROM approval_requests r JOIN approval_decisions d
                 ON d.org_id = r.org_id AND d.request_id = r.id
               WHERE r.org_id = a.org_id AND r.activity_id = a.id AND r.basis_hash = a.content_hash
                 AND r.requested_by = a.author_id AND d.approved))
           OR (a.action = 'POST' AND NOT EXISTS (SELECT FROM emission_entries x
               WHERE x.org_id = a.org_id AND x.run_id = NEW.id AND x.activity_id = a.id))
    ) THEN RAISE EXCEPTION 'INCOMPLETE_LEDGER'; END IF;
    IF NOT EXISTS (SELECT FROM emission_entries WHERE org_id = NEW.org_id AND run_id = NEW.id)
       OR EXISTS (
           SELECT FROM emission_entries x JOIN activity_records a
             ON a.org_id = x.org_id AND a.id = x.activity_id
           WHERE x.org_id = NEW.org_id AND x.run_id = NEW.id AND (
             EXISTS (SELECT FROM activity_records b WHERE b.org_id = a.org_id AND b.period_id = a.period_id
                AND b.logical_id = a.logical_id AND b.revision > a.revision)
             OR NOT EXISTS (SELECT FROM line_entries l WHERE l.org_id = x.org_id
                AND l.run_id = x.run_id AND l.entry_id = x.id))
       ) THEN RAISE EXCEPTION 'INVALID_ENTRY_SET'; END IF;
    IF EXISTS (
        SELECT FROM report_lines l LEFT JOIN line_entries e USING (org_id,run_id,line_key)
        WHERE l.org_id = NEW.org_id AND l.run_id = NEW.id
        GROUP BY l.line_key,l.value HAVING sum(e.contribution) IS DISTINCT FROM l.value
    ) THEN RAISE EXCEPTION 'UNBALANCED_REPORT'; END IF;
    IF EXISTS (
        SELECT FROM allocations a JOIN emission_entries e
          ON e.org_id = a.org_id AND e.run_id = a.run_id AND e.id = a.entry_id
        WHERE a.org_id = NEW.org_id AND a.run_id = NEW.id
        GROUP BY a.entry_id,e.tco2e HAVING sum(a.allocation_ratio) <> 1 OR sum(a.allocated_tco2e) <> e.tco2e
    ) THEN RAISE EXCEPTION 'UNBALANCED_ALLOCATION'; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER verify_run BEFORE INSERT ON calculation_runs
FOR EACH ROW EXECUTE FUNCTION validate_seal();

GRANT USAGE ON SCHEMA ledger TO ledger_api;
DO $$
DECLARE
    item record;
BEGIN
    FOR item IN
        SELECT table_name, bool_or(column_name = 'period_id') AS has_period
        FROM information_schema.columns WHERE table_schema = 'ledger'
        GROUP BY table_name HAVING bool_or(column_name = 'org_id')
    LOOP
        EXECUTE format('ALTER TABLE ledger.%I ENABLE ROW LEVEL SECURITY',item.table_name);
        EXECUTE format('ALTER TABLE ledger.%I FORCE ROW LEVEL SECURITY',item.table_name);
        EXECUTE format($policy$
            CREATE POLICY scoped ON ledger.%I
            USING (org_id = nullif(current_setting('app.org_id',true),'')::uuid)
            WITH CHECK (org_id = nullif(current_setting('app.org_id',true),'')::uuid)
        $policy$,item.table_name);
        EXECUTE format('GRANT SELECT ON ledger.%I TO ledger_api',item.table_name);
        IF item.table_name NOT IN ('memberships','audit_grants') THEN
            EXECUTE format('GRANT INSERT ON ledger.%I TO ledger_api',item.table_name);
        END IF;
        IF item.has_period THEN
            EXECUTE format('CREATE TRIGGER guard_period BEFORE INSERT ON ledger.%I
                FOR EACH ROW EXECUTE FUNCTION ledger.protect_period()',item.table_name);
        END IF;
    END LOOP;
END $$;
-- SELECT FOR UPDATE needs UPDATE privilege on at least one column. Deny actual period edits.
CREATE POLICY no_period_edits ON reporting_periods AS RESTRICTIVE FOR UPDATE
    USING (true) WITH CHECK (false);
GRANT UPDATE (reason) ON reporting_periods TO ledger_api;
GRANT UPDATE (status,attempt,due_at,lease_id,result) ON jobs TO ledger_api;
COMMIT;
