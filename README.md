# SleighList

No-spoilers gift lists. Make a list, share one link, and friends claim gifts
secretly so there are no duplicates and no surprises ruined.

- The owner page shows only a total. People who open the guest link can see which items are taken, but not who claimed them.
- Claimers get a private link to view or release their claim.
- Zero dependencies: Node >= 22.5 (uses node:sqlite), nothing to install.

## Run

    node server.js        # http://localhost:3000

## Test

    npm test              # node --test test/api.test.js

## Deploy

Any Node host (Render, Railway, Fly.io, a VPS). Set PORT if the host provides
one. For demo-only hosting with temporary storage, use sample names and gifts. Real use requires durable storage. On a Node host with a persistent volume, set SLEIGHLIST_DB to a path on that volume. Data lives in sleighlist.db (SQLite) next to server.js, or at
SLEIGHLIST_DB.

Built for Merry Shipmas 2026 (Open build).

## AI gift ideas (Nebius Token Factory)

The owner page can suggest gifts matched to interests and a budget cap.
Suggestions come from Nebius Token Factory (`api.tokenfactory.nebius.com`,
OpenAI-compatible chat completions) when `NEBIUS_API_KEY` is set on the
server; see `suggest.js`. Without a key the server answers from a curated
library and labels the source honestly. Tests cover both paths
(`npm test`).

[![Built with Nebius Token Factory](https://img.shields.io/badge/Built%20with-Nebius%20Token%20Factory-5b3df5)](https://docs.tokenfactory.nebius.com/)
