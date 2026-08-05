# GMC Compliance Checker

A live tool: paste a Shopify store URL, it fetches the site server-side and
runs real Google Merchant Center compliance checks (policy pages, contact
info consistency, placeholder text, fake urgency tactics, HTTPS, domain age).

## What it actually checks

- Privacy / Refund / Shipping / Terms policy pages exist
- About and Contact pages exist
- Email and phone number present on the homepage
- Email address consistent across policy pages
- No leftover placeholder / "lorem ipsum" text
- No fake countdown / scarcity tactics in the HTML
- HTTPS is active
- Domain age (via the free RDAP registry lookup, no API key needed)

This is not exhaustive (it can't detect mismatched pricing between an ad and
checkout, it can't judge whether a delivery-time claim is realistic, and it
can't do a full manual-reviewer-style read of your copy). Treat the score as
a first-pass filter, not a guarantee of GMC approval.

## Run locally

```bash
npm install
npm start
```

Open http://localhost:3000

## Deploy for free (so anyone can use it with a public link)

**Option A: Render.com (recommended, free tier, easiest)**
1. Push this folder to a GitHub repo.
2. Go to render.com -> New -> Web Service -> connect the repo.
3. Build command: `npm install`
4. Start command: `npm start`
5. Render gives you a public URL like `https://your-app.onrender.com`.
   Free tier sleeps after 15 min of inactivity (first request after that
   takes ~30s to wake up) — fine for early traffic, upgrade later if needed.

**Option B: Railway.app**
Same flow as Render — connect repo, it auto-detects Node and deploys.
Free tier gives a limited number of hours per month.

**Option C: Your own VPS (DigitalOcean, Hetzner, etc.)**
Install Node 18+, `npm install`, run with `pm2 start server.js` so it
survives reboots, put Nginx in front for a custom domain + SSL via
Let's Encrypt/Certbot.

## Before you take this live to real users

1. **Get your own domain and branding.** Don't reuse GMC Scout's name, logo,
   or copy — build your own identity even if the feature set is similar.
2. **Rate limiting is in-memory right now** (5 scans/IP/hour) — fine for a
   soft launch, but it resets if the server restarts and doesn't work across
   multiple server instances. Move to Redis if you scale past one server.
3. **Respect target sites.** The scanner identifies itself with a custom
   User-Agent and fetches a handful of pages per scan (home + up to 5 policy
   pages). Don't remove the timeout or fetch limits — hammering other
   people's Shopify stores at scale can get your server's IP blocked or
   worse, invite abuse complaints.
4. **Add a ToS/Privacy page of your own** before charging money for this,
   same logic as the compliance checks it performs.
5. **The domain-age lookup uses rdap.org**, a free public RDAP client. It's
   reliable but has no uptime SLA — if it goes down that one check silently
   skips rather than breaking the whole scan (already handled in the code).

## Extending it

Realistic next checks worth adding, roughly in order of effort vs value:
- Broken link (404) sampling across the nav and footer
- Detecting price mismatches between structured data (`og:price`,
  JSON-LD `Product` schema) and the visible checkout price
- Screenshot capture (via Puppeteer/Playwright) so users can visually
  confirm what was scanned — this is what makes paid tiers feel worth it
- PDF report export for appeals, matching what GMC Scout offers as a paid
  feature
