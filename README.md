# withsoza.com

Miguel Soza's realtor site, hosted on Vercel. The apex domain `withsoza.com` redirects to `www.withsoza.com`.

## Home search (`/homes`)

`/homes` is ready to show Miguel's MRED (Chicago-area MLS) listings, served by CloseAssist at `https://closeassist.app/homes/miguel-soza` and shown under the withsoza.com domain.

It stays off until both of these are true:

1. **MRED has approved** the IDX display of those listings.
2. Someone sets these Vercel environment variables (Production), then redeploys. Do not set them before that approval.

| Site | Env var | Value |
|---|---|---|
| CloseAssist (`closeassist.app`) | `IDX_PUBLIC_ENABLED` | `1` |
| withsoza.com | `IDX_SEARCH_ENABLED` | `1` |

Until `IDX_SEARCH_ENABLED` is on — and if CloseAssist still returns its feature-off 404 after it is on — visitors see a "Home search coming soon" page in this site's style. They never see a bare 404 from the listing app.

Leads from the search go into the CloseAssist CRM with source "Website IDX". Listing photos load from CloseAssist's own Blob copies; the MLS Grid / MRED attribution and disclaimers already rendered by the IDX page are kept as-is.

Local check: `npm test`, then `npm run dev` and open `/homes`. Pass `IDX_SEARCH_ENABLED=1` to exercise the proxy (CloseAssist will still 404 until `IDX_PUBLIC_ENABLED` is set there).
