/**
 * Website Content Scraper
 * Extracts content from websites for marketing audit analysis
 */

import { chromium, Browser, Page } from "playwright";

export interface WebsiteContent {
  url: string;
  title: string;
  metaDescription: string;
  headings: {
    h1: string[];
    h2: string[];
    h3: string[];
  };
  paragraphs: string[];
  ctaButtons: string[];
  socialLinks: {
    instagram?: string;
    linkedin?: string;
    twitter?: string;
    facebook?: string;
    youtube?: string;
    tiktok?: string;
  };
  images: Array<{ src: string; alt: string }>;
  links: Array<{ text: string; href: string }>;
}

export class WebsiteScraper {
  private browser: Browser | null = null;

  async scrapeWebsite(url: string): Promise<WebsiteContent> {
    console.log(`[WebsiteScraper] Scraping: ${url}`);

    // Ensure URL has protocol
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      url = `https://${url}`;
    }

    try {
      this.browser = await chromium.launch({
        headless: true,
        args: [
          "--disable-blink-features=AutomationControlled",
          "--no-sandbox",
          "--disable-dev-shm-usage",
        ],
      });

      const context = await this.browser.newContext({
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
        viewport: { width: 1440, height: 900 },
      });

      const page = await context.newPage();

      // Navigate with timeout
      await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });

      // Wait for content to load
      await page.waitForTimeout(2000);

      // Extract content
      const content = await this.extractContent(page, url);

      await this.browser.close();
      this.browser = null;

      console.log(`[WebsiteScraper] Scraped successfully: ${url}`);
      return content;
    } catch (error) {
      if (this.browser) {
        await this.browser.close();
        this.browser = null;
      }
      throw error;
    }
  }

  private async extractContent(page: Page, url: string): Promise<WebsiteContent> {
    const content = await page.evaluate(() => {
      // Helper to get text content safely
      const getText = (el: Element | null): string => {
        return el?.textContent?.trim() || "";
      };

      // Get title
      const title = document.title || "";

      // Get meta description
      const metaDesc =
        document.querySelector('meta[name="description"]')?.getAttribute("content") ||
        document.querySelector('meta[property="og:description"]')?.getAttribute("content") ||
        "";

      // Get headings
      const h1s = Array.from(document.querySelectorAll("h1")).map((el) => getText(el)).filter(Boolean);
      const h2s = Array.from(document.querySelectorAll("h2")).map((el) => getText(el)).filter(Boolean);
      const h3s = Array.from(document.querySelectorAll("h3")).map((el) => getText(el)).filter(Boolean);

      // Get paragraphs (first 20, non-empty, reasonable length)
      const paragraphs = Array.from(document.querySelectorAll("p"))
        .map((el) => getText(el))
        .filter((text) => text.length > 20 && text.length < 1000)
        .slice(0, 20);

      // Get CTA buttons
      const ctaButtons: string[] = [];
      const buttonSelectors = [
        "button",
        'a[class*="btn"]',
        'a[class*="button"]',
        'a[class*="cta"]',
        '[role="button"]',
        'a[href*="signup"]',
        'a[href*="register"]',
        'a[href*="trial"]',
        'a[href*="demo"]',
        'a[href*="contact"]',
        'a[href*="get-started"]',
      ];

      buttonSelectors.forEach((selector) => {
        document.querySelectorAll(selector).forEach((el) => {
          const text = getText(el);
          if (text && text.length < 50 && !ctaButtons.includes(text)) {
            ctaButtons.push(text);
          }
        });
      });

      // Get social links
      const socialLinks: Record<string, string> = {};
      const socialPatterns: Record<string, RegExp> = {
        instagram: /instagram\.com\/([^\/\?]+)/i,
        linkedin: /linkedin\.com\/(company|in)\/([^\/\?]+)/i,
        twitter: /(twitter\.com|x\.com)\/([^\/\?]+)/i,
        facebook: /facebook\.com\/([^\/\?]+)/i,
        youtube: /youtube\.com\/(channel|c|@|user)\/([^\/\?]+)/i,
        tiktok: /tiktok\.com\/@([^\/\?]+)/i,
      };

      document.querySelectorAll("a[href]").forEach((el) => {
        const href = el.getAttribute("href") || "";
        for (const [platform, pattern] of Object.entries(socialPatterns)) {
          if (pattern.test(href) && !socialLinks[platform]) {
            socialLinks[platform] = href;
          }
        }
      });

      // Get images (first 10 with alt text)
      const images = Array.from(document.querySelectorAll("img[src]"))
        .map((el) => ({
          src: el.getAttribute("src") || "",
          alt: el.getAttribute("alt") || "",
        }))
        .filter((img) => img.src && !img.src.includes("data:"))
        .slice(0, 10);

      // Get all links
      const links = Array.from(document.querySelectorAll("a[href]"))
        .map((el) => ({
          text: getText(el),
          href: el.getAttribute("href") || "",
        }))
        .filter((link) => link.text && link.href && !link.href.startsWith("#"))
        .slice(0, 50);

      return {
        title,
        metaDescription: metaDesc,
        headings: { h1: h1s, h2: h2s, h3: h3s },
        paragraphs,
        ctaButtons: ctaButtons.slice(0, 15),
        socialLinks,
        images,
        links,
      };
    });

    return {
      url,
      ...content,
    };
  }

  /**
   * Find social media links from a website
   * Returns just the social links without full content scrape
   */
  async findSocialLinks(url: string): Promise<Record<string, string>> {
    console.log(`[WebsiteScraper] Finding social links: ${url}`);

    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      url = `https://${url}`;
    }

    try {
      this.browser = await chromium.launch({
        headless: true,
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
      });

      const context = await this.browser.newContext({
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
      });

      const page = await context.newPage();
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });

      const socialLinks = await page.evaluate(() => {
        const links: Record<string, string> = {};
        const patterns: Record<string, RegExp> = {
          instagram: /instagram\.com\/([^\/\?]+)/i,
          linkedin: /linkedin\.com\/(company|in)\/([^\/\?]+)/i,
          twitter: /(twitter\.com|x\.com)\/([^\/\?]+)/i,
          facebook: /facebook\.com\/([^\/\?]+)/i,
          youtube: /youtube\.com\/(channel|c|@|user)\/([^\/\?]+)/i,
          tiktok: /tiktok\.com\/@([^\/\?]+)/i,
        };

        document.querySelectorAll("a[href]").forEach((el) => {
          const href = el.getAttribute("href") || "";
          for (const [platform, pattern] of Object.entries(patterns)) {
            if (pattern.test(href) && !links[platform]) {
              links[platform] = href;
            }
          }
        });

        return links;
      });

      await this.browser.close();
      this.browser = null;

      return socialLinks;
    } catch (error) {
      if (this.browser) {
        await this.browser.close();
        this.browser = null;
      }
      throw error;
    }
  }
}
