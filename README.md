# SleighList

No-spoilers gift lists. Make a list, share one link, and friends claim gifts
secretly so there are no duplicates and no surprises ruined.

- The list owner never sees who claimed what, only a total count.
- Claimers get a private link to view or release their claim.
- Zero dependencies: Node >= 22.5 (uses node:sqlite), nothing to install.

## Run

    node server.js        # http://localhost:3000

## Test

    npm test              # node --test test/api.test.js

## Deploy

Any Node host (Render, Railway, Fly.io, a VPS). Set PORT if the host provides
one. Data lives in sleighlist.db (SQLite) next to server.js, or at
SLEIGHLIST_DB.

Built for Merry Shipmas 2026 (Open build).
