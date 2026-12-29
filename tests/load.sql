-- Disposable QA database only. One prior annual fixture supplies the source locators.
BEGIN;
SET search_path=ledger,public;
CREATE TEMP TABLE sample AS
 SELECT DISTINCT ON (a.category) a.*,e.document_id,e.locator
 FROM activity_records a JOIN activity_evidence e ON a.id=e.activity_id
 JOIN reporting_periods p ON p.id=a.period_id JOIN facilities f ON f.id=p.facility_id
 WHERE f.code='TEST01' AND a.category IN ('DO','GRID') ORDER BY a.category,a.id;
CREATE TEMP TABLE generated AS
 SELECT n,gen_random_uuid() id, CASE WHEN n%4=0 THEN 'DO' ELSE 'GRID' END AS category,
 make_date(2027,1+((n-1)/4)%12,1) AS day
 FROM generate_series(1,10000) n;
INSERT INTO activity_records(org_id,id,period_id,logical_id,revision,action,invoice_id,invoice_line,
 source_key,category,service_span,slice_span,raw_qty,raw_unit,quantity,unit,inputs,quality,requires_approval,author_id,content_hash)
SELECT a.org_id,g.id,p.id,g.id,1,'POST',a.invoice_id,g.n::text,a.source_key,g.category,
 daterange(g.day,g.day+1),daterange(g.day,g.day+1),1,a.unit,1,a.unit,a.inputs,a.quality,false,a.author_id,a.content_hash
 FROM generated g JOIN sample a ON g.category=a.category
 JOIN reporting_periods original ON a.period_id=original.id
 JOIN reporting_periods p ON p.facility_id=original.facility_id AND lower(p.span)='2027-01-01';
INSERT INTO activity_evidence
 SELECT a.org_id,a.period_id,a.id,s.document_id,'quantity',s.locator FROM generated g
 JOIN activity_records a ON a.id=g.id JOIN sample s ON s.category=g.category;
COMMIT;
ANALYZE ledger.activity_records;
ANALYZE ledger.activity_evidence;
