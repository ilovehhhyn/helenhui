#!/usr/bin/env bash
# Moves helenhui.com from the temporary mirror repo back to this repo, so the github.io address redirects again.
#
# Until 2027-01-05 the mirror repo ilovehhhyn/helenhui.com holds the custom domain and
# ilovehhhyn.github.io/helenhui/ serves the site without a redirect. This script ends that:
#   1. disable the mirror workflow and delete the mirror's Pages site, which frees the domain;
#   2. set helenhui.com as this repo's Pages custom domain (GitHub commits a CNAME file);
#   3. wait for the HTTPS certificate, then enforce HTTPS;
#   4. verify that the old address redirects and the new address serves the site;
#   5. archive the mirror repo (reversible from its settings page).
#
# Usage: scripts/restore-custom-domain.sh check|apply
#   check  verifies the starting state and prints the steps, with no effects.
#   apply  runs the steps. Running it again after a full restore exits 0 and changes nothing.
set -euo pipefail

readonly SOURCE_REPOSITORY="ilovehhhyn/helenhui"
readonly MIRROR_REPOSITORY="ilovehhhyn/helenhui.com"
readonly MIRROR_WORKFLOW="mirror.yml"
readonly DOMAIN="helenhui.com"
readonly OLD_URL="https://ilovehhhyn.github.io/helenhui/"
readonly NEW_URL="https://${DOMAIN}/"
# GitHub usually approves a certificate within minutes; its docs allow up to 24 hours.
readonly CERTIFICATE_TIMEOUT_SECONDS=$((60 * 60))
# GitHub's CDN caches pages for 600 seconds, so the old address can serve a cached page that long.
readonly REDIRECT_TIMEOUT_SECONDS=$((20 * 60))
readonly POLL_INTERVAL_SECONDS=30

fail() {
  echo "restore-custom-domain: $*" >&2
  exit 1
}

pages_cname() {
  # Prints the repo's Pages custom domain, or nothing when the repo has none.
  gh api "repos/$1/pages" --jq '.cname // ""'
}

mirror_pages_exists() {
  gh api "repos/${MIRROR_REPOSITORY}/pages" --silent 2>/dev/null
}

is_mirror_archived() {
  [ "$(gh api "repos/${MIRROR_REPOSITORY}" --jq '.archived')" = "true" ]
}

is_fully_restored() {
  [ "$(pages_cname "${SOURCE_REPOSITORY}")" = "${DOMAIN}" ] && ! mirror_pages_exists && is_mirror_archived
}

assert_starting_state() {
  gh auth status >/dev/null 2>&1 || fail "gh is not signed in; run \`gh auth login\` and retry"
  local source_cname mirror_cname
  source_cname="$(pages_cname "${SOURCE_REPOSITORY}")"
  [ -z "${source_cname}" ] || fail "${SOURCE_REPOSITORY} already has custom domain \`${source_cname}\`; finish by hand from its Settings -> Pages"
  mirror_cname="$(pages_cname "${MIRROR_REPOSITORY}")"
  [ "${mirror_cname}" = "${DOMAIN}" ] || fail "${MIRROR_REPOSITORY} must hold custom domain ${DOMAIN}, found \`${mirror_cname}\`; check both repos' Settings -> Pages"
}

print_steps() {
  cat <<EOF
starting state is valid; apply will:
  1. disable workflow ${MIRROR_WORKFLOW} in ${MIRROR_REPOSITORY} and delete its Pages site
  2. set ${DOMAIN} as the Pages custom domain of ${SOURCE_REPOSITORY}
  3. wait up to ${CERTIFICATE_TIMEOUT_SECONDS} s for the certificate, then enforce HTTPS
  4. wait up to ${REDIRECT_TIMEOUT_SECONDS} s for ${OLD_URL} to redirect to ${NEW_URL}
  5. archive ${MIRROR_REPOSITORY}
EOF
}

wait_for_certificate() {
  local deadline=$((SECONDS + CERTIFICATE_TIMEOUT_SECONDS)) state=""
  while [ "${SECONDS}" -lt "${deadline}" ]; do
    state="$(gh api "repos/${SOURCE_REPOSITORY}/pages" --jq '.https_certificate.state // ""')"
    [ "${state}" = "approved" ] && return 0
    sleep "${POLL_INTERVAL_SECONDS}"
  done
  fail "certificate for ${DOMAIN} is \`${state}\` after ${CERTIFICATE_TIMEOUT_SECONDS} s; once it is issued, tick Enforce HTTPS in ${SOURCE_REPOSITORY} Settings -> Pages and run \`gh repo archive ${MIRROR_REPOSITORY}\`"
}

wait_for_redirect() {
  local deadline=$((SECONDS + REDIRECT_TIMEOUT_SECONDS)) result=""
  while [ "${SECONDS}" -lt "${deadline}" ]; do
    result="$(curl -s -o /dev/null --max-time 20 -w '%{http_code} %{redirect_url}' "${OLD_URL}" || true)"
    [ "${result}" = "301 ${NEW_URL}" ] && return 0
    sleep "${POLL_INTERVAL_SECONDS}"
  done
  fail "${OLD_URL} answers \`${result}\` after ${REDIRECT_TIMEOUT_SECONDS} s, expected \`301 ${NEW_URL}\`; check ${SOURCE_REPOSITORY} Settings -> Pages"
}

assert_new_url_serves() {
  local code
  code="$(curl -s -o /dev/null --max-time 20 -w '%{http_code}' "${NEW_URL}" || true)"
  [ "${code}" = "200" ] || fail "${NEW_URL} answers ${code}, expected 200; check the DNS records and ${SOURCE_REPOSITORY} Settings -> Pages"
}

apply_steps() {
  gh workflow disable "${MIRROR_WORKFLOW}" -R "${MIRROR_REPOSITORY}"
  gh api -X DELETE "repos/${MIRROR_REPOSITORY}/pages" --silent
  gh api -X PUT "repos/${SOURCE_REPOSITORY}/pages" -f cname="${DOMAIN}" --silent
  wait_for_certificate
  gh api -X PUT "repos/${SOURCE_REPOSITORY}/pages" -F https_enforced=true --silent
  wait_for_redirect
  assert_new_url_serves
  gh repo archive "${MIRROR_REPOSITORY}" --yes
  echo "restored: ${OLD_URL} redirects to ${NEW_URL}, HTTPS is enforced, ${MIRROR_REPOSITORY} is archived"
}

main() {
  [ "$#" -eq 1 ] || fail "expected one argument, check or apply; got $#"
  case "$1" in
    check)
      assert_starting_state
      print_steps
      ;;
    apply)
      if is_fully_restored; then
        echo "already restored: ${SOURCE_REPOSITORY} holds ${DOMAIN} and ${MIRROR_REPOSITORY} is archived"
        return 0
      fi
      assert_starting_state
      apply_steps
      ;;
    *)
      fail "unknown mode \`$1\`; use check or apply"
      ;;
  esac
}

main "$@"
