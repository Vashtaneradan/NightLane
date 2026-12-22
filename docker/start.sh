#!/bin/bash
# Starts nginx and the worker. If one of them ends, the container ends too.
# First the public address (PUBLIC_URL) goes into the link preview of index.html.
# An error there does not stop the start.
node /app/apps/client/scripts/link-preview.mjs /app/apps/client/dist/index.html || echo "Link preview: index.html not changed" >&2
nginx -g 'daemon off;' &
node_modules/.bin/wrangler dev --ip 127.0.0.1 --port 8787 --persist-to /data &
trap 'kill $(jobs -p) 2>/dev/null; wait; exit 0' TERM INT
wait -n
kill $(jobs -p) 2>/dev/null
exit 1
