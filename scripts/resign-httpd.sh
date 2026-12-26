#!/bin/bash
# Re-sign Homebrew httpd with a stable Developer ID so macOS Full Disk Access —
# granted once to this code identity — keeps applying after `brew upgrade httpd`.
#
# Why this exists: Homebrew ships httpd ad-hoc signed. TCC pins ad-hoc/unsigned
# binaries by path+cdhash, so every upgrade (new Cellar path, new hash) orphans
# the Full Disk Access grant and MovieDB's /Volumes/* scans start failing with
# `scandir(): (errno 1): Operation not permitted`. Signing with a real Developer
# ID makes TCC key the grant to the code requirement (identifier + Team ID),
# which survives path/hash changes as long as we re-sign each new binary with the
# SAME identity. Re-granting FDA is GUI-only and can't be scripted; re-signing can.
#
# Triggered automatically by ~/Library/LaunchAgents/com.moviedb.resign-httpd.plist
# (WatchPaths on the httpd version symlink), or run manually after an upgrade.
set -euo pipefail

CERT="Developer ID Application: Sean Mandable (7VP76365KX)"
IDENT="httpd"
# Homebrew renamed its launchd jobs from homebrew.mxcl.* to sh.brew.*; try both.
LABELS=("sh.brew.httpd" "homebrew.mxcl.httpd")
LINK="/opt/homebrew/opt/httpd/bin/httpd"

HTTPD="$(/usr/bin/readlink -f "$LINK" 2>/dev/null || echo "$LINK")"
[ -x "$HTTPD" ] || { echo "httpd not found at $HTTPD"; exit 0; }

# Already carrying our Team ID? Nothing to do (keeps WatchPaths idempotent).
# Read the signature into a variable first: piped straight into `grep -q`, grep
# exits on the match, codesign dies of SIGPIPE and `pipefail` fails the test, so
# a signed binary was re-signed (and httpd restarted) again and again.
SIGNATURE="$(/usr/bin/codesign -dv "$HTTPD" 2>&1 || true)"
if [[ "$SIGNATURE" == *"TeamIdentifier=7VP76365KX"* ]]; then
  echo "$(date '+%F %T') httpd already signed (7VP76365KX); no action"
  exit 0
fi

echo "$(date '+%F %T') re-signing $HTTPD with Developer ID"
/usr/bin/codesign -f -s "$CERT" --timestamp=none -i "$IDENT" "$HTTPD"
/usr/bin/codesign --verify --verbose=1 "$HTTPD"

# Restart the service so the freshly-signed binary is the one running. Without
# this the old process keeps serving from a binary brew has deleted, and macOS
# denies it the external drives (it can no longer check the code's identity).
RESTARTED=""
for LABEL in "${LABELS[@]}"; do
  if /bin/launchctl kickstart -k "gui/$(id -u)/$LABEL" 2>/dev/null; then
    RESTARTED="$LABEL"
    break
  fi
done
if [ -n "$RESTARTED" ]; then
  echo "$(date '+%F %T') done; httpd restarted ($RESTARTED)"
else
  echo "$(date '+%F %T') re-signed, but httpd was NOT restarted (no launchd job: ${LABELS[*]}); run: brew services restart httpd"
fi
