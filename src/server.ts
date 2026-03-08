import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { SocialMediaAgent } from "./agent/socialAgent";
import { WebsiteScraper } from "./services/websiteScraper";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

// Health check
app.get("/health", (req, res) => {
  res.json({
    status: "healthy",
    featherless_configured: !!process.env.FEATHERLESS_API_KEY,
  });
});

/**
 * POST /scrape
 * Scrapes website content for marketing audit
 * This is what our backend needs for the initial audit
 */
app.post("/scrape", async (req, res) => {
  const { url } = req.body;

  if (!url) {
    return res.status(400).json({
      success: false,
      error: "URL is required",
    });
  }

  console.log(`[Server] Scraping website content: ${url}`);

  try {
    const scraper = new WebsiteScraper();
    const data = await scraper.scrapeWebsite(url);

    res.json({
      success: true,
      data,
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error(`[Server] Scrape error:`, errorMessage);
    res.status(500).json({
      success: false,
      error: errorMessage,
    });
  }
});

/**
 * POST /social-audit
 * Full social media audit using Kimi K2 agent
 * This is a longer-running operation
 */
app.post("/social-audit", async (req, res) => {
  const { url } = req.body;

  if (!url) {
    return res.status(400).json({
      success: false,
      error: "URL is required",
    });
  }

  if (!process.env.FEATHERLESS_API_KEY) {
    return res.status(500).json({
      success: false,
      error: "FEATHERLESS_API_KEY not configured",
    });
  }

  console.log(`[Server] Starting social media audit: ${url}`);

  try {
    const agent = new SocialMediaAgent(
      process.env.FEATHERLESS_API_KEY,
      process.env.FEATHERLESS_MODEL || "moonshotai/Kimi-K2-Thinking"
    );

    const result = await agent.runAudit(url);

    res.json({
      success: true,
      data: result,
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error(`[Server] Social audit error:`, errorMessage);
    res.status(500).json({
      success: false,
      error: errorMessage,
    });
  }
});

/**
 * POST /quick-scrape
 * Quick website + social links scrape without full AI audit
 * Faster alternative when you just need basic info
 */
app.post("/quick-scrape", async (req, res) => {
  const { url } = req.body;

  if (!url) {
    return res.status(400).json({
      success: false,
      error: "URL is required",
    });
  }

  console.log(`[Server] Quick scrape: ${url}`);

  try {
    const scraper = new WebsiteScraper();
    const [websiteData, socialLinks] = await Promise.all([
      scraper.scrapeWebsite(url),
      scraper.findSocialLinks(url),
    ]);

    res.json({
      success: true,
      data: {
        ...websiteData,
        socialLinks,
      },
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error(`[Server] Quick scrape error:`, errorMessage);
    res.status(500).json({
      success: false,
      error: errorMessage,
    });
  }
});

app.listen(PORT, () => {
  console.log(`
🚀 Scraper Server running on http://localhost:${PORT}

Endpoints:
  POST /scrape        - Scrape website content (for marketing audit)
  POST /social-audit  - Full social media audit with AI agent
  POST /quick-scrape  - Quick website + social links scrape
  GET  /health        - Health check

Environment:
  FEATHERLESS_API_KEY: ${process.env.FEATHERLESS_API_KEY ? "✓ Set" : "✗ Not set"}
  FEATHERLESS_MODEL: ${process.env.FEATHERLESS_MODEL || "moonshotai/Kimi-K2-Thinking"}
  `);
});
