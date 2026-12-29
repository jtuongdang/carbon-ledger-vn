#!/bin/sh
# Run inside the disposable QA database container as the postgres administrator.
set -eu
backup=$(mktemp)
trap 'rm -f "$backup"' EXIT
pg_dump -U postgres -Fc -d carbon -f "$backup"
createdb -U postgres carbon_restored
pg_restore -U postgres --exit-on-error --dbname=carbon_restored "$backup"
for database in carbon carbon_restored
do
  psql -U postgres -At -d "$database" -v ON_ERROR_STOP=1 -c "
   SELECT encode(checksum,'hex'),encode(sha256(convert_to(snapshot::text,'utf8')),'hex')
     FROM ledger.calculation_runs ORDER BY id;
   SELECT count(*) FROM ledger.emission_entries;
   SELECT encode(sha256(convert_to(string_agg(version_id||encode(sha256,'hex'),',' ORDER BY id),'utf8')),'hex')
     FROM ledger.evidence_documents;
   SELECT count(*) FROM ledger.report_exports;
  " > "/tmp/$database.check"
done
cmp /tmp/carbon.check /tmp/carbon_restored.check
echo 'PASS restore: PostgreSQL runs, snapshot hashes, evidence versions, entries and exports'
