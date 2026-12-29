#!/usr/bin/env bash
# Checks that the database in docker-compose.yml keeps its data when its container is
# recreated, including when it moves from the old mount (/var/lib/postgresql/data).
# Uses a throwaway Compose project and removes it afterwards. Runs in CI.
set -euo pipefail
cd "$(dirname "$0")/.."

export POSTGRES_PASSWORD=compose-test
export TRACEIQ_SECRET_ENCRYPTION_KEY=compose-test # required by the api service, which is not started here
project="traceiq-pgtest-$$"
old_file="$(mktemp)"
trap 'compose docker-compose.yml down -v --remove-orphans > /dev/null 2>&1 || true; rm -f "$old_file"' EXIT

compose() {
  local file="$1"
  shift
  docker compose --project-directory . -p "$project" -f "$file" "$@" < /dev/null
}
start() { compose "$1" up -d --wait --wait-timeout 90 postgres || { compose "$1" logs postgres; exit 1; }; }
query() { compose docker-compose.yml exec -T postgres psql -v ON_ERROR_STOP=1 -U traceiq -d traceiq -Atc "$1"; }
container() { compose docker-compose.yml ps -q postgres; }
mounts() { docker inspect "$(container)" --format '{{range .Mounts}}{{.Name}}:{{.Destination}} {{end}}'; }
expect_row() {
  test "$(query 'SELECT note FROM keep_me')" = "still here" || { echo "FAILED: data missing after: $1"; exit 1; }
  echo "ok: data kept after: $1 ($(mounts))"
}

sed 's#postgres_data:/var/lib/postgresql$#postgres_data:/var/lib/postgresql/data#' docker-compose.yml > "$old_file"
if cmp -s docker-compose.yml "$old_file"; then echo "FAILED: could not build the old compose file"; exit 1; fi

start docker-compose.yml
query "CREATE TABLE keep_me (note TEXT); INSERT INTO keep_me VALUES ('still here')" > /dev/null
expect_row "first start"

# How production got its second mount: Compose carries /var/lib/postgresql over.
before="$(container)"
start "$old_file"
test "$(container)" != "$before"
expect_row "switching to the old mount"

before="$(container)"
start docker-compose.yml
test "$(container)" != "$before"
expect_row "switching back to the current mount"

compose docker-compose.yml rm -sf postgres > /dev/null
start docker-compose.yml
expect_row "removing the container and creating it again"

test "$(mounts)" = "${project}_postgres_data:/var/lib/postgresql " || { echo "FAILED: unexpected mounts: $(mounts)"; exit 1; }
echo "All checks passed."
