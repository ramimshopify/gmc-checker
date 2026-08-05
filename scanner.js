import fetch from "node-fetch";
import * as cheerio from "cheerio";

const UA = "Mozilla/5.0 (compatible; GMCComplianceBot/1.0; +https://example.com/bot)";
const FETCH_TIMEOUT_MS = 8000;

// Shopify-standard policy/page URL fragments we look for
const POLICY_PATTERNS = {
  privacy: [/\/policies\/privacy-policy/i, /\/pages\/privacy/i],
  refund: [/\/policies\/refund-policy/i, /\/pages\/refund/i, /\/pages\/return/i],
  shipping: [/\/policies\/shipping-policy/i, /\/pages\/shipping/i],
  terms: [/\/policies\/terms-of-service/i, /\/pages\/terms/i],
  about: [/\/pages\/about/i],
  contact: [/\/pages\/contact/i]
};

const PLACEHOLDER_PATTERNS = [
  /lorem ipsum/i,
  /sample text/i,
  /add your (content|text) here/i,
  /coming soon/i,
  /dummy (content|text)/i
];

const URGENCY_PATTERNS = [
  /only \d+ left/i,
  /hurry,? (sale|offer) ends/i,
  /\d+ people (are )?viewing this/i
];

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const US_PHONE_REGEX = /(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g;

async function fetchPage(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA },
      signal: controller.signal,
      redirect: "follow"
    });
    clearTimeout(timeout);
    if (!res.ok) return { ok: false, status: res.status, html: null, finalUrl: res.url };
    const html = await res.text();
    return { ok: true, status: res.status, html, finalUrl: res.url };
  } catch (err) {
    clearTimeout(timeout);
    return { ok: false, status: null, html: null, error: err.message };
  }
}

function normalizeBaseUrl(input) {
  let url = input.trim();
  if (!/^https?:\/\//i.test(url)) url = "https://" + url;
  return url;
}

function findPolicyLinks($, baseUrl) {
  const links = [];
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href");
    if (!href) return;
    try {
      const abs = new URL(href, baseUrl).href;
      links.push(abs);
    } catch {
      // ignore malformed hrefs
    }
  });
  const found = {};
  for (const [key, patterns] of Object.entries(POLICY_PATTERNS)) {
    const match = links.find((l) => patterns.some((p) => p.test(l)));
    found[key] = match || null;
  }
  return found;
}

function extractContactSignals(html) {
  const emails = [...new Set((html.match(EMAIL_REGEX) || []).map((e) => e.toLowerCase()))]
    .filter((e) => !e.includes("example.com") && !e.includes("sentry"));
  const phones = [...new Set(html.match(US_PHONE_REGEX) || [])];
  return { emails, phones };
}

function hasPlaceholderText(html) {
  return PLACEHOLDER_PATTERNS.some((p) => p.test(html));
}

function hasUrgencyTactics(html) {
  return URGENCY_PATTERNS.some((p) => p.test(html));
}

async function getDomainAgeDays(domain) {
  try {
    const res = await fetch(`https://rdap.org/domain/${domain}`, {
      headers: { "User-Agent": UA },
      timeout: FETCH_TIMEOUT_MS
    });
    if (!res.ok) return null;
    const data = await res.json();
    const registration = (data.events || []).find((e) => e.eventAction === "registration");
    if (!registration) return null;
    const createdDate = new Date(registration.eventDate);
    const days = Math.floor((Date.now() - createdDate.getTime()) / 86400000);
    return days;
  } catch {
    return null;
  }
}

export async function runScan(inputUrl) {
  const baseUrl = normalizeBaseUrl(inputUrl);
  const results = {
    scannedUrl: baseUrl,
    timestamp: new Date().toISOString(),
    checks: [],
    errors: []
  };

  const home = await fetchPage(baseUrl);
  if (!home.ok || !home.html) {
    results.errors.push("Could not fetch the homepage. Check the URL and that the site is publicly reachable.");
    return results;
  }

  const $ = cheerio.load(home.html);
  const isHttps = home.finalUrl.startsWith("https://");
  results.checks.push({
    id: "ssl",
    category: "Technical",
    label: "Site uses HTTPS",
    pass: isHttps,
    weight: 1
  });

  const policyLinks = findPolicyLinks($, home.finalUrl);
  for (const key of ["privacy", "refund", "shipping", "terms"]) {
    results.checks.push({
      id: `policy_${key}`,
      category: "Policy pages",
      label: `${key[0].toUpperCase() + key.slice(1)} policy page found`,
      pass: !!policyLinks[key],
      detail: policyLinks[key] || "Not found on homepage or footer",
      weight: 2
    });
  }
  results.checks.push({
    id: "policy_about",
    category: "Policy pages",
    label: "About page found",
    pass: !!policyLinks.about,
    detail: policyLinks.about || "Not found",
    weight: 1
  });
  results.checks.push({
    id: "policy_contact",
    category: "Policy pages",
    label: "Contact page found",
    pass: !!policyLinks.contact,
    detail: policyLinks.contact || "Not found",
    weight: 1
  });

  const homeContact = extractContactSignals(home.html);
  results.checks.push({
    id: "contact_email",
    category: "Contact info",
    label: "Email address found on homepage",
    pass: homeContact.emails.length > 0,
    detail: homeContact.emails.join(", ") || "None found",
    weight: 2
  });
  results.checks.push({
    id: "contact_phone",
    category: "Contact info",
    label: "Phone number found on homepage",
    pass: homeContact.phones.length > 0,
    detail: homeContact.phones.join(", ") || "None found",
    weight: 1
  });

  results.checks.push({
    id: "placeholder_home",
    category: "Content integrity",
    label: "No placeholder or lorem ipsum text on homepage",
    pass: !hasPlaceholderText(home.html),
    weight: 1
  });
  results.checks.push({
    id: "urgency_home",
    category: "Content integrity",
    label: "No fake countdown/scarcity tactics detected on homepage",
    pass: !hasUrgencyTactics(home.html),
    weight: 2
  });

  const pagesToCheck = ["privacy", "refund", "shipping", "terms", "contact"];
  const contactAcrossPages = { emails: new Set(homeContact.emails), phones: new Set(homeContact.phones) };
  let placeholderFoundElsewhere = false;

  for (const key of pagesToCheck) {
    const link = policyLinks[key];
    if (!link) continue;
    const page = await fetchPage(link);
    if (!page.ok || !page.html) continue;
    const c = extractContactSignals(page.html);
    c.emails.forEach((e) => contactAcrossPages.emails.add(e));
    c.phones.forEach((p) => contactAcrossPages.phones.add(p));
    if (hasPlaceholderText(page.html)) placeholderFoundElsewhere = true;
  }

  results.checks.push({
    id: "contact_consistency",
    category: "Contact info",
    label: "Consistent email address across policy pages",
    pass: contactAcrossPages.emails.size <= 1,
    detail:
      contactAcrossPages.emails.size > 1
        ? `Multiple different emails found: ${[...contactAcrossPages.emails].join(", ")}`
        : "Consistent",
    weight: 2
  });
  results.checks.push({
    id: "placeholder_pages",
    category: "Content integrity",
    label: "No placeholder text on policy pages",
    pass: !placeholderFoundElsewhere,
    weight: 1
  });

  try {
    const domain = new URL(home.finalUrl).hostname.replace(/^www\./, "");
    const ageDays = await getDomainAgeDays(domain);
    if (ageDays !== null) {
      results.checks.push({
        id: "domain_age",
        category: "Technical",
        label: "Domain older than 60 days",
        pass: ageDays > 60,
        detail: `${ageDays} days old`,
        weight: 1
      });
    }
  } catch {
    // domain age lookup is best-effort, skip silently on failure
  }

  const totalWeight = results.checks.reduce((s, c) => s + c.weight, 0);
  const passedWeight = results.checks.reduce((s, c) => s + (c.pass ? c.weight : 0), 0);
  results.score = Math.round((passedWeight / totalWeight) * 100);
  results.riskLevel = results.score >= 80 ? "low" : results.score >= 55 ? "medium" : "high";

  return results;
}
