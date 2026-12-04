#!/usr/bin/env bash
# Build the test site of this pack in a DDEV project, as the Webship Workspace's FreeScout plugin builds one: FreeScout
# 1.8.253 from its code at the commit pinned below (its tag fetched, checked to be that commit; FreeScout ships its
# vendor/), on a php project (Apache, PHP 8.3) and MariaDB 11.4, set up with FreeScout's own install steps
# (key:generate, migrate, its administrator, freescout:clear-cache, storage:link), then the mailboxes, the users of the
# suite and the sample conversations the features read. It is what CI runs; on a machine with Docker and DDEV it makes
# the same site.
#
#   SITE_DIR=<folder>   where the project goes (default: ../freescout-site beside the pack)
#   COUNTS_ONLY=1       build nothing: print what the site holds, one count a line (a run must leave them as it found them)
#   TIDY_ONLY=1         build nothing: remove what a run left ("Webship test …" conversations, the customers they made)
#
# The site answers at https://freescoutsteps.ddev.site, the address cucumber.js opens by default.
set -euo pipefail

PACK="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE_DIR="${SITE_DIR:-${PACK}/../freescout-site}"
NAME=freescoutsteps
URL="https://${NAME}.ddev.site"
RELEASE=1.8.253
COMMIT=aef194057f860e882e5699f043612e1bcedfa71e
FILES=workspace-freescout
CODE=freescout
PASSWORD='dD.123123ddd'

# The site script, with FreeScout's own application in the web container; what is piped in reaches it.
site() {
  ( cd "${SITE_DIR}" && ddev exec "cd /var/www/html/${CODE} && php /var/www/html/${FILES}/freescout-site.php $1 /var/www/html/${CODE}" )
}

if [ "${COUNTS_ONLY:-}" = 1 ] ; then
  echo '{}' | site counts | tr -d '\r' | grep '^{' | python3 -c 'import json, sys; [print("%s: %s" % kv) for kv in sorted(json.load(sys.stdin).items())]'
  exit 0
fi
if [ "${TIDY_ONLY:-}" = 1 ] ; then
  echo '{}' | site tidy
  exit 0
fi

mkdir -p "${SITE_DIR}/${FILES}" "${SITE_DIR}/${CODE}" "${SITE_DIR}/.ddev"
SITE_DIR="$(cd "${SITE_DIR}" && pwd)"
cd "${SITE_DIR}"

echo "Fetching FreeScout ${RELEASE} (${COMMIT:0:12})."
( cd "${CODE}" && { [ -d .git ] || { git init -q && git remote add origin https://github.com/freescout-help-desk/freescout.git ; } ; } \
  && for i in 1 2 3 4 5 ; do timeout 600 git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=60 fetch -q --depth 1 origin tag "${RELEASE}" && break ; [ "${i}" = 5 ] && exit 1 ; sleep 5 ; done \
  && git -c advice.detachedHead=false checkout -q "${RELEASE}" && test "$(git rev-parse HEAD)" = "${COMMIT}" )

ddev config --project-type=php --project-name="${NAME}" --docroot="${CODE}/public" --php-version=8.3 --webserver-type=apache-fpm --database=mariadb:11.4 < /dev/null
cp "${PACK}/site/freescout-site.php" "${FILES}/"
( umask 077 && cat > "${CODE}/.env" <<ENVEOF
APP_URL=${URL}
DB_CONNECTION=mysql
DB_HOST=db
DB_PORT=3306
DB_DATABASE=db
DB_USERNAME=db
DB_PASSWORD=db
APP_KEY=
ENVEOF
)

echo "Starting the project."
ddev start -y < /dev/null

echo "Setting FreeScout up with its own install steps."
# FreeScout's key goes into .env; what key:generate prints (the key) goes nowhere.
ddev exec "cd /var/www/html/${CODE} && php artisan key:generate --force" < /dev/null > /dev/null 2>&1
grep -q '^APP_KEY=base64:' "${CODE}/.env"
ddev exec "cd /var/www/html/${CODE} && php artisan migrate --force" < /dev/null > "${FILES}/migrate.log" 2>&1 || { tail -n 15 "${FILES}/migrate.log" ; exit 1 ; }
python3 - "${PASSWORD}" <<'PYEOF' | site admin
import json, sys
print(json.dumps({"email": "webmaster@example.com", "password": sys.argv[1], "first": "Webmaster", "last": "Workspace"}))
PYEOF
ddev exec "cd /var/www/html/${CODE} && php artisan freescout:clear-cache && php artisan storage:link" < /dev/null > /dev/null 2>&1
date -u +"FreeScout installed by the test site's build, %FT%TZ" > "${CODE}/storage/.installed"

# The mailboxes, the users of the suite, the sample conversations.
echo '{"mailboxes": [{"name": "Webship Support", "email": "support@example.com"}, {"name": "Webship Sales", "email": "sales.desk@example.com"}]}' | site mailboxes
python3 - "${PASSWORD}" <<'PYEOF' | site accounts
import json, sys
pw = sys.argv[1]
mailboxes = {"owner": ["Webship Support", "Webship Sales"], "developer": ["Webship Support"], "sales": ["Webship Sales"]}
print(json.dumps({"accounts": [
  {"email": f"{r}@example.com", "password": pw, "first": r.capitalize(), "last": "Test", "role": "admin" if r == "owner" else "user", "mailboxes": m}
  for r, m in mailboxes.items()]}))
PYEOF
site sample < "${PACK}/site/sample.json"
echo '{}' | site list

echo "The site: ${URL}"
[ -n "${GITHUB_ENV:-}" ] && echo "LAUNCH_URL=${URL}" >> "${GITHUB_ENV}"
exit 0
