import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { runScan } from "./scanner.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use(express.static(path.join(__dirname, "public")));

// Simple in-memory rate limiter: max 5 scans per IP per hour.
// Swap for a real store (Redis) before real traffic.
const rateLimitMap = new Map();
const RATE_LIMIT = 5;
const WINDOW_MS = 60 * 60 * 1000;

function isRateLimited(ip) {
  const now = Date.now();
  const entry = rateLimitMap.get(ip) || { count: 0, windowStart: now };
  if (now - entry.windowStart > WINDOW_MS) {
    entry.count = 0;
    entry.windowStart = now;
  }
  entry.count += 1;
  rateLimitMap.set(ip, entry);
  return entry.count > RATE_LIMIT;
}

app.get("/api/scan", async (req, res) => {
  const target = req.query.url;
  if (!target) {
    return res.status(400).json({ error: "Missing url query parameter" });
  }

  const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
  if (isRateLimited(ip)) {
    return res.status(429).json({ error: "Rate limit reached. Try again in an hour." });
  }

  try {
    const result = await runScan(target);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Scan failed", detail: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`GMC compliance checker running on port ${PORT}`);
});
