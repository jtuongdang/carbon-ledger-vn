#!/bin/sh
# Disposable project and volumes. Launch from the repository root after npm ci.
set -eu
python3 init.py
export API_PORT=15186 UI_PORT=15176
export API="http://127.0.0.1:$API_PORT" UI="http://127.0.0.1:$UI_PORT"
export OUT="fixtures/generated/qa"
project="carbon-qa-$(date +%s)-$$"
compose_qa() {
  docker compose -p "$project" "$@"
}
trap 'compose_qa down --volumes' EXIT
compose_qa up --build --wait
curl --fail --silent --show-error --retry 15 --retry-connrefused --retry-delay 1 "$API/health"
mkdir -p fixtures/generated
compose_qa run --rm --no-deps -v ./fixtures/generated:/out worker python -m app.fixtures /out
node tests/phase1.mjs
compose_qa exec -T worker python -m unittest app.test_extract
node tests/phase2.mjs
dotnet run --project tests/EngineTests
node tests/failed.mjs
QA_PRODUCTS=2 node tests/phase3.mjs
compose_qa stop worker
node tests/phase4.mjs &
export_check=$!
for attempt in $(seq 1 30)
do
  jobs=$(compose_qa exec -T postgres psql -U postgres -At -d carbon -c "select count(*) from ledger.jobs where kind='RENDER' and due_at>now()")
  if [ "$jobs" = 4 ]; then break; fi
  sleep 1
done
test "$jobs" = 4
compose_qa exec -T redis redis-cli DEL carbon.v1
compose_qa start worker
wait "$export_check"
python3 tests/verify_pack.py
node esg-console/e2e.mjs
node esg-console/workflows.mjs
compose_qa exec -T postgres psql -U postgres -d carbon -v ON_ERROR_STOP=1 < tests/load.sql
node tests/load.mjs
node tests/security.mjs
node tests/business.mjs
python3 tests/business.py
compose_qa exec -T postgres sh < tests/restore.sh
