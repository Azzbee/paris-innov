// Browser automation service using Playwright
// Generic browser capabilities - agent uses these to find and audit social media

import { chromium, Browser, BrowserContext, Page, Route } from "playwright";
import * as fs from 'fs';
import * as path from 'path';

export interface BrowserConfig {
  headless?: boolean;
  userDataDir?: string;
  blockAds?: boolean;
  stealthMode?: boolean;
}

export interface PageContent {
  url: string;
  title: string;
  text: string;
  html: string;
  headings: { level: string; text: string }[];
  links: Array<{ text: string; href: string }>;
  inputs: Array<{ name: string; type: string; placeholder?: string }>;
  buttons: Array<{ text: string; selector: string }>;
  images: Array<{ src: string; alt: string }>;
  meta: Record<string, string>;
}

export interface PostPerformance {
  id: string;
  platform: 'instagram' | 'tiktok' | 'youtube' | 'pinterest' | 'facebook';
  url: string;
  type: 'video' | 'image' | 'text' | 'carousel' | 'pin';
  publishDate: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  engagementRate: number;
  viralityScore: number;
  trendScore: number;
  caption: string;
  hashtags: string[];
  music?: string;
  author?: string;
}

interface CapturedNetworkRequest {
  url: string;
  payload: any;
  timestamp: number;
}

export class BrowserService {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private config: BrowserConfig;
  private capturedNetworkData: CapturedNetworkRequest[] = [];

  constructor(config: BrowserConfig = {}) {
    this.config = {
      headless: true,
      blockAds: true,
      stealthMode: true,
      userDataDir: './user_data',
      ...config,
    };
  }

  async launch(): Promise<void> {
    if (this.browser) return;

    const args = [
      "--disable-blink-features=AutomationControlled",
      "--no-sandbox",
      "--disable-infobars",
      "--window-size=1920,1080",
      "--disable-dev-shm-usage",
    ];

    this.browser = await chromium.launch({
      headless: this.config.headless,
      args,
    });

    const contextOptions: any = {
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
      viewport: { width: 1440, height: 900 },
      locale: "en-US",
    };

    this.context = await this.browser.newContext(contextOptions);

    // Load saved session
    if (this.config.userDataDir) {
      const cookiePath = path.join(this.config.userDataDir, 'session.json');
      if (fs.existsSync(cookiePath)) {
        try {
          const cookies = JSON.parse(fs.readFileSync(cookiePath, 'utf-8'));
          await this.context.addCookies(cookies);
        } catch (e) {
          console.warn("Failed to load session cookies");
        }
      }
    }

    // Block ads
    if (this.config.blockAds) {
      await this.context.route("**/*", (route) => this.handleRoute(route));
    }

    // Stealth mode
    if (this.config.stealthMode) {
      await this.context.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
      });
    }

    this.page = await this.context.newPage();

    // Setup cookie banner dismissal on page load
    this.page.on('load', async () => {
      await this.dismissCookieBanners();
    });

    // Capture network data for social media APIs
    this.page.on('response', async (res) => {
      const url = res.url();
      const contentType = res.headers()['content-type'] || '';
      
      const isSocialApi = (
        url.includes('/api/graphql') || url.includes('/graphql/query') ||
        url.includes('/item_list') || url.includes('/feed') ||
        url.includes('/resource/PinResource') || url.includes('/resource/UserHomefeedResource')
      ) && (contentType.includes('application/json') || url.includes('json'));
      
      if (isSocialApi && res.ok()) {
        try {
          const json = await res.json();
          this.capturedNetworkData.push({ url, payload: json, timestamp: Date.now() });
        } catch {}
      }
    });

    // Cookie banners will be dismissed after each navigation via dismissCookieBanners()
  }

  /**
   * Dismiss cookie banners (called after navigation)
   */
  private async dismissCookieBanners(): Promise<void> {
    if (!this.page) return;
    
    try {
      // Wait a bit for banners to appear
      await this.page.waitForTimeout(1500);
      
      // Strategy 1: Common cookie button selectors
      const cookieSelectors = [
        'button[id*="accept"]',
        'button[id*="cookie"]',
        'button[class*="accept"]',
        'button[class*="cookie"]',
        'button:has-text("Accept")',
        'button:has-text("Accept All")',
        'button:has-text("I agree")',
        'button:has-text("Agree")',
        '[id*="cookie"] button',
        '[class*="cookie"] button',
        '[data-testid*="cookie"] button',
        'button[aria-label*="accept" i]',
        'button[aria-label*="cookie" i]',
      ];

      for (const selector of cookieSelectors) {
        try {
          const btn = this.page.locator(selector).first();
          if (await btn.isVisible({ timeout: 1000 })) {
            await btn.click({ timeout: 2000 });
            console.log(`[Browser] ✅ Dismissed cookie banner`);
            await this.page.waitForTimeout(500);
            return;
          }
        } catch {}
      }

      // Strategy 2: Role-based buttons
      const roleButtons = await this.page.getByRole('button', { 
        name: /accept|agree|allow|ok|got it|continue|dismiss|close|not now|reject all/i 
      }).all();
      for (const btn of roleButtons) {
        try {
          if (await btn.isVisible({ timeout: 1000 })) {
            await btn.click({ timeout: 2000 });
            console.log(`[Browser] ✅ Dismissed cookie banner via role button`);
            await this.page.waitForTimeout(500);
            return;
          }
        } catch {}
      }
    } catch (e) {
      // Silently fail - not all pages have cookie banners
    }
  }

  private async handleRoute(route: Route) {
    const url = route.request().url();
    const blockList = [
      "googlesyndication.com", "doubleclick.net", "facebook.com/tr",
      "google-analytics.com", "cdn.connect.facebook.net", "ads.twitter.com"
    ];
    if (blockList.some(d => url.includes(d))) return route.abort();
    return route.continue();
  }

  private async ensurePage(): Promise<Page> {
    if (!this.page) await this.launch();
    return this.page!;
  }

  async close(): Promise<void> {
    if (this.context && this.config.userDataDir) {
      const cookies = await this.context.cookies();
      if (!fs.existsSync(this.config.userDataDir)) {
        fs.mkdirSync(this.config.userDataDir, { recursive: true });
      }
      fs.writeFileSync(
        path.join(this.config.userDataDir, 'session.json'),
        JSON.stringify(cookies, null, 2)
      );
    }
    if (this.browser) await this.browser.close();
    this.browser = null;
    this.context = null;
    this.page = null;
  }

  // --- Generic Browser Functions (Agent uses these) ---

  async navigate(url: string): Promise<string> {
    const page = await this.ensurePage();
    this.capturedNetworkData = [];
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForTimeout(1000);
      
      // Aggressively dismiss cookie banners after navigation
      await this.dismissCookieBanners();
      return `Navigated to ${url}. Title: ${await page.title()}`;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return `Navigation failed: ${errorMessage}`;
    }
  }

  async getPageContent(): Promise<PageContent> {
    const page = await this.ensurePage();

    const content = await page.evaluate(() => {
      // Extract headings
      const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6")).map(
        (el) => ({
          level: el.tagName.toLowerCase(),
          text: el.textContent?.trim() || "",
        })
      );

      // Extract text
      const clone = document.body.cloneNode(true) as HTMLElement;
      clone
        .querySelectorAll("script, style, nav, header, footer, aside, [hidden]")
        .forEach((el) => el.remove());

      const text = clone.innerText
        .replace(/\s+/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
        .slice(0, 10000);

      // Extract links
      const links = Array.from(document.querySelectorAll("a[href]"))
        .slice(0, 200)
        .map((a) => ({
          text: (a as HTMLAnchorElement).innerText.trim().slice(0, 200),
          href: (a as HTMLAnchorElement).href,
        }))
        .filter((l) => l.text && l.href.startsWith("http"));

      // Extract inputs
      const inputs = Array.from(document.querySelectorAll("input, textarea, select"))
        .slice(0, 50)
        .map((el) => ({
          name:
            (el as HTMLInputElement).name ||
            (el as HTMLInputElement).id ||
            (el as HTMLInputElement).placeholder ||
            "",
          type: (el as HTMLInputElement).type || el.tagName.toLowerCase(),
          placeholder: (el as HTMLInputElement).placeholder,
        }))
        .filter((i) => i.name);

      // Extract buttons
      const buttons = Array.from(
        document.querySelectorAll('button, input[type="submit"], [role="button"]')
      )
        .slice(0, 50)
        .map((el, idx) => ({
          text:
            (el as HTMLElement).innerText?.trim().slice(0, 100) ||
            (el as HTMLInputElement).value ||
            `Button ${idx + 1}`,
          selector: el.id
            ? `#${el.id}`
            : el.className
            ? `.${el.className.split(" ")[0]}`
            : `button:nth-of-type(${idx + 1})`,
        }));

      // Extract images
      const images = Array.from(document.querySelectorAll("img"))
        .slice(0, 50)
        .map((img) => ({
          src: img.src,
          alt: img.alt || "",
        }))
        .filter((img) => img.src);

      // Extract meta tags
      const meta: Record<string, string> = {};
      document.querySelectorAll("meta").forEach((metaEl) => {
        const property = metaEl.getAttribute("property") || metaEl.getAttribute("name");
        const content = metaEl.getAttribute("content");
        if (property && content) {
          meta[property] = content;
        }
      });

      const html = document.documentElement.outerHTML.slice(0, 50000);

      return {
        url: window.location.href,
        title: document.title,
        text,
        html,
        headings,
        links,
        inputs,
        buttons,
        images,
        meta,
      };
    });

    return content;
  }

  /**
   * Click on a post or link to get detailed insights
   * Useful for social media posts that need to be opened to see metrics
   */
  async clickPostOrLink(selectorOrText: string): Promise<string> {
    const page = await this.ensurePage();
    try {
      // Try as selector first
      try {
        const element = page.locator(selectorOrText).first();
        if (await element.isVisible({ timeout: 2000 })) {
          await element.click({ timeout: 3000 });
          await page.waitForTimeout(2000); // Wait for content to load
          await this.dismissCookieBanners(); // Dismiss any new banners
          return `Clicked on element: ${selectorOrText}. Waiting for content to load...`;
        }
      } catch {}

      // Try as text content
      const byText = page.getByText(selectorOrText, { exact: false }).first();
      if (await byText.isVisible({ timeout: 2000 })) {
        await byText.click({ timeout: 3000 });
        await page.waitForTimeout(2000);
        await this.dismissCookieBanners();
        return `Clicked on text: ${selectorOrText}. Waiting for content to load...`;
      }

      // Try as link
      const byLink = page.locator(`a:has-text("${selectorOrText}")`).first();
      if (await byLink.isVisible({ timeout: 2000 })) {
        await byLink.click({ timeout: 3000 });
        await page.waitForTimeout(2000);
        await this.dismissCookieBanners();
        return `Clicked on link: ${selectorOrText}. Waiting for content to load...`;
      }

      return `Could not find element to click: ${selectorOrText}`;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return `Click failed: ${errorMessage}`;
    }
  }

  async click(selector: string): Promise<string> {
    const page = await this.ensurePage();
    try {
      const selectors = [
        selector,
        `text="${selector}"`,
        `[aria-label="${selector}"]`,
        `button:has-text("${selector}")`,
        `a:has-text("${selector}")`,
      ];

      for (const sel of selectors) {
        try {
          const element = await page.$(sel);
          if (element) {
            await element.click();
            await page.waitForTimeout(1000);
            return `Clicked: ${selector}`;
          }
        } catch {
          continue;
        }
      }
      return `Could not find element: ${selector}`;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return `Click failed: ${errorMessage}`;
    }
  }

  async fill(selector: string, value: string): Promise<string> {
    const page = await this.ensurePage();
    try {
      const selectors = [
        selector,
        `[name="${selector}"]`,
        `[id="${selector}"]`,
        `[placeholder*="${selector}" i]`,
        `input[aria-label*="${selector}" i]`,
      ];

      for (const sel of selectors) {
        try {
          const element = await page.$(sel);
          if (element) {
            await element.fill(value);
            return `Filled "${selector}" with "${value}"`;
          }
        } catch {
          continue;
        }
      }
      return `Could not find field: ${selector}`;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return `Fill failed: ${errorMessage}`;
    }
  }

  async type(selector: string, text: string): Promise<string> {
    const page = await this.ensurePage();
    try {
      await page.locator(selector).first().type(text, { delay: 50 });
      return `Typed "${text}" into ${selector}`;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return `Type failed: ${errorMessage}`;
    }
  }

  async scroll(direction: "up" | "down" | "top" | "bottom"): Promise<string> {
    const page = await this.ensurePage();
    try {
      switch (direction) {
        case "down":
          await page.evaluate(() => window.scrollBy(0, 500));
          break;
        case "up":
          await page.evaluate(() => window.scrollBy(0, -500));
          break;
        case "top":
          await page.evaluate(() => window.scrollTo(0, 0));
          break;
        case "bottom":
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
          break;
      }
      await page.waitForTimeout(500);
      return `Scrolled ${direction}`;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return `Scroll failed: ${errorMessage}`;
    }
  }

  async waitFor(selector: string, timeout = 5000): Promise<string> {
    const page = await this.ensurePage();
    try {
      await page.waitForSelector(selector, { timeout });
      return `Element found: ${selector}`;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return `Wait timeout: ${selector} not found - ${errorMessage}`;
    }
  }

  async goBack(): Promise<string> {
    const page = await this.ensurePage();
    try {
      await page.goBack();
      await page.waitForTimeout(1000);
      return `Navigated back to: ${page.url()}`;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return `Go back failed: ${errorMessage}`;
    }
  }

  async getCurrentUrl(): Promise<string> {
    const page = await this.ensurePage();
    return page.url();
  }

  async pressKey(key: string): Promise<string> {
    const page = await this.ensurePage();
    try {
      await page.keyboard.press(key);
      return `Pressed key: ${key}`;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return `Key press failed: ${errorMessage}`;
    }
  }

  async searchWeb(query: string): Promise<string> {
    const page = await this.ensurePage();
    const searchUrl = `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
    
    try {
      await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForTimeout(2000);
      
      const content = await this.getPageContent();
      return JSON.stringify({
        url: content.url,
        title: content.title,
        results: content.links.slice(0, 20).map(link => ({
          text: link.text,
          url: link.href
        })),
        text: content.text.slice(0, 3000)
      }, null, 2);
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return `Search failed: ${errorMessage}`;
    }
  }

  // --- Network Data Extraction (for social media performance) ---

  async scrollToLoadContent(scrolls = 5): Promise<string> {
    const page = await this.ensurePage();
    for (let i = 0; i < scrolls; i++) {
      await page.evaluate(() => window.scrollBy(0, window.innerHeight * 0.8));
      await page.waitForTimeout(1500 + Math.random() * 1000);
    }
    return `Scrolled ${scrolls} times. Captured ${this.capturedNetworkData.length} network responses.`;
  }

  getWinningContent(): PostPerformance[] {
    const posts: PostPerformance[] = [];
    const seenIds = new Set<string>();

    this.capturedNetworkData.forEach(req => {
      // Instagram
      if (req.url.includes('graphql/query') || req.url.includes('/api/v1/feed')) {
        const edges = this.findKeyRecursive(req.payload, 'edges') || [];
        if (Array.isArray(edges)) {
          edges.forEach((edge: any) => {
            const node = edge.node;
            if (!node || !node.shortcode || seenIds.has(node.id)) return;
            
            const likes = node.edge_media_preview_like?.count || node.like_count || 0;
            const views = node.video_view_count || node.play_count || (likes * 1.5);
            
            posts.push(this.normalizePost({
              id: node.id,
              platform: 'instagram',
              url: `https://instagram.com/p/${node.shortcode}`,
              type: node.is_video ? 'video' : 'image',
              publishDate: new Date(node.taken_at_timestamp * 1000).toISOString(),
              views, likes,
              comments: node.edge_media_to_comment?.count || node.comment_count || 0,
              shares: 0,
              saves: node.edge_saved_count?.count || 0,
              caption: node.edge_media_to_caption?.edges[0]?.node?.text || node.caption?.text || "",
              music: node.audio_reattribution_info?.should_mute_audio ? "Muted" : "Original",
              author: node.owner?.username
            }));
            seenIds.add(node.id);
          });
        }
      }

      // TikTok
      if (req.url.includes('item_list') || req.url.includes('feed')) {
        const items = req.payload.itemList || [];
        items.forEach((item: any) => {
          if (seenIds.has(item.id)) return;
          const stats = item.stats || {};
          posts.push(this.normalizePost({
            id: item.id,
            platform: 'tiktok',
            url: `https://tiktok.com/@${item.author.uniqueId}/video/${item.id}`,
            type: 'video',
            publishDate: new Date(item.createTime * 1000).toISOString(),
            views: stats.playCount || 0,
            likes: stats.diggCount || 0,
            comments: stats.commentCount || 0,
            shares: stats.shareCount || 0,
            saves: stats.collectCount || 0,
            caption: item.desc || "",
            music: item.music?.title || "Original",
            author: item.author.uniqueId
          }));
          seenIds.add(item.id);
        });
      }

    });

    return posts.sort((a, b) => b.trendScore - a.trendScore).slice(0, 30);
  }

  private normalizePost(raw: any): PostPerformance {
    const weightedEngagement = (raw.shares * 5) + (raw.saves * 4) + (raw.comments * 2) + (raw.likes * 1);
    const reachFactor = Math.max(raw.views, 1000);
    let viralityScore = (weightedEngagement / Math.pow(reachFactor, 0.7)) * 100;

    const date = new Date(raw.publishDate).getTime();
    const now = Date.now();
    const daysOld = Math.max((now - date) / (1000 * 60 * 60 * 24), 0);
    
    let recencyMultiplier = 1;
    if (daysOld < 2) recencyMultiplier = 1.5;
    else if (daysOld < 7) recencyMultiplier = 1.2;
    else if (daysOld > 30) recencyMultiplier = 0.5;

    const hashtags = raw.caption.match(/#[a-z0-9_]+/gi) || [];

    return {
      ...raw,
      hashtags,
      engagementRate: parseFloat(((weightedEngagement / reachFactor) * 100).toFixed(2)),
      viralityScore: parseFloat(viralityScore.toFixed(2)),
      trendScore: parseFloat((viralityScore * recencyMultiplier).toFixed(2))
    };
  }

  private findKeyRecursive(obj: any, key: string): any {
    if (typeof obj !== 'object' || obj === null) return null;
    if (obj.hasOwnProperty(key)) return obj[key];
    for (const k of Object.keys(obj)) {
      const found = this.findKeyRecursive(obj[k], key);
      if (found) return found;
    }
    return null;
  }

}
