ALTER TABLE ledger.report_exports DROP CONSTRAINT IF EXISTS report_exports_kind_check;
ALTER TABLE ledger.report_exports ADD CONSTRAINT report_exports_kind_check
  CHECK (kind IN ('VN06_DOCX','VN06_XLSX','CBAM_XLSX','EVIDENCE_ZIP',
                  'FORM_DOCX','FORM_XLSX','SIGNED_PDF'));
