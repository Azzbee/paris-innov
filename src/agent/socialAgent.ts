import OpenAI from "openai";
import { ChatCompletionTool } from "openai/resources/chat/completions";
import { FeatherlessClient } from "../services/featherlessClient";
import { BrowserService } from "../services/browserService";
import { AuditorService } from "../services/auditorService";
import { ScrapeResult, SocialMediaLink } from "../types";

/**
 * Autonomous Social Media Audit Agent
 * Agent uses generic browser tools to find and audit social media profiles
 */
export class SocialMediaAgent {
  private browserService: BrowserService;
  private auditorService: AuditorService;
  private client: FeatherlessClient;
  private toolRegistry: Record<string, (args: any) => Promise<string>> = {};
  private discoveredProfiles: SocialMediaLink[] = [];
  private auditedProfiles: Set<string> = new Set();
  private auditResults: any[] = []; // Store audit results for final report
  private brandInsights: {
    targetAudience?: string[];
    brandIdentity?: string;
    brandValues?: string[];
    productCategories?: string[];
    blogTopics?: string[];
    websiteContent?: string;
  } = {}; // Store brand insights from blog/product pages
  private competitors: Array<{
    name: string;
    url: string;
    tiktokUrl?: string;
    tiktokMetrics?: {
      followers?: number;
      likes?: number;
      videos?: number;
    };
    strengths?: string[];
    weaknesses?: string[];
  }> = []; // Store competitor analysis

  constructor(apiKey?: string, model?: string, headless: boolean = true) {
    this.browserService = new BrowserService({
      headless: headless,
      blockAds: true,
      stealthMode: true,
    });
    this.auditorService = new AuditorService(this.browserService);
    this.client = new FeatherlessClient(apiKey, model);
    this.registerTools();
  }

  private registerTools() {
    // Browser navigation
    this.toolRegistry["browser_navigate"] = async (args: { url: string }) => {
      return await this.browserService.navigate(args.url);
    };

    // Get page content (agent uses this to find links)
    this.toolRegistry["browser_get_page_content"] = async () => {
      const content = await this.browserService.getPageContent();
      return JSON.stringify({
        url: content.url,
        title: content.title,
        text: content.text,
        html: content.html,
        headings: content.headings,
        links: content.links,
        buttons: content.buttons,
        images: content.images,
        meta: content.meta,
      }, null, 2);
    };

    // Browser interactions
    this.toolRegistry["browser_click"] = async (args: { selector: string }) => {
      return await this.browserService.click(args.selector);
    };

    // Click on posts/links to get insights (opens post details)
    this.toolRegistry["browser_click_post"] = async (args: { selectorOrText: string }) => {
      console.log(`[Tool] Clicking post/link: ${args.selectorOrText}`);
      return await this.browserService.clickPostOrLink(args.selectorOrText);
    };

    this.toolRegistry["browser_scroll"] = async (args: { direction: "up" | "down" | "top" | "bottom" }) => {
      return await this.browserService.scroll(args.direction);
    };

    this.toolRegistry["browser_type"] = async (args: { selector: string; text: string }) => {
      return await this.browserService.type(args.selector, args.text);
    };

    this.toolRegistry["browser_fill"] = async (args: { selector: string; value: string }) => {
      return await this.browserService.fill(args.selector, args.value);
    };

    this.toolRegistry["browser_wait"] = async (args: { selector: string; timeout?: number }) => {
      return await this.browserService.waitFor(args.selector, args.timeout);
    };

    this.toolRegistry["browser_go_back"] = async () => {
      return await this.browserService.goBack();
    };

    this.toolRegistry["browser_get_current_url"] = async () => {
      return await this.browserService.getCurrentUrl();
    };

    this.toolRegistry["browser_press_key"] = async (args: { key: string }) => {
      return await this.browserService.pressKey(args.key);
    };

    // Web search (if links not found on website)
    this.toolRegistry["browser_search_web"] = async (args: { query: string }) => {
      return await this.browserService.searchWeb(args.query);
    };

    // Track discovered profiles
    this.toolRegistry["remember_social_profile"] = async (args: {
      platform: string;
      url: string;
      username?: string;
    }) => {
      const normalizedUrl = this.normalizeUrl(args.url);
      
      // Validate it's actually a TikTok URL (only platform that doesn't require login)
      const socialDomains = ['tiktok.com'];
      
      const isSocialUrl = socialDomains.some(domain => normalizedUrl.includes(domain));
      if (!isSocialUrl) {
        return JSON.stringify({
          success: false,
          error: `URL ${normalizedUrl} does not appear to be a social media profile. Only add profiles you actually found on the website or in search results.`,
        });
      }

      const link: SocialMediaLink = {
        platform: args.platform.toLowerCase(),
        url: normalizedUrl,
        username: args.username,
      };

      // Check if already discovered
      const exists = this.discoveredProfiles.some(
        p => p.url === link.url || (p.platform === link.platform && p.username === link.username)
      );

      if (!exists) {
        this.discoveredProfiles.push(link);
      }

      return JSON.stringify({
        success: true,
        message: `Remembered ${link.platform} profile: ${link.url}`,
        total_discovered: this.discoveredProfiles.length,
        profiles: this.discoveredProfiles.map(p => ({
          platform: p.platform,
          url: p.url,
          username: p.username,
        })),
      });
    };

    // Get list of discovered profiles
    this.toolRegistry["list_discovered_profiles"] = async () => {
      return JSON.stringify({
        count: this.discoveredProfiles.length,
        profiles: this.discoveredProfiles.map(p => ({
          platform: p.platform,
          url: p.url,
          username: p.username,
          audited: this.auditedProfiles.has(p.url),
        })),
      });
    };

    // Analyze social profile (after agent navigates and scrolls)
    this.toolRegistry["analyze_social_profile"] = async (args: {
      platform: string;
      url: string;
      username?: string;
    }) => {
      const normalizedUrl = this.normalizeUrl(args.url);
      
      // Validate URL is actually a TikTok profile (only platform that doesn't require login)
      const socialDomains = ['tiktok.com'];
      
      const isSocialUrl = socialDomains.some(domain => normalizedUrl.includes(domain));
      if (!isSocialUrl) {
        return JSON.stringify({
          success: false,
          error: `Invalid social media URL: ${normalizedUrl}. Only audit profiles you actually found and navigated to.`,
        });
      }

      // Check if we've already audited this
      if (this.auditedProfiles.has(normalizedUrl)) {
        return JSON.stringify({
          success: false,
          message: `Profile ${normalizedUrl} already audited. Use list_discovered_profiles to see what still needs auditing.`,
        });
      }

      const link: SocialMediaLink = {
        platform: args.platform.toLowerCase(),
        url: normalizedUrl,
        username: args.username,
      };

      // Verify we're on the right page
      const currentUrl = await this.browserService.getCurrentUrl();
      if (!currentUrl.includes(link.platform) && !normalizedUrl.includes(currentUrl)) {
        return JSON.stringify({
          success: false,
          error: `Browser is not on the correct page. Current URL: ${currentUrl}, Expected: ${normalizedUrl}. Navigate to the profile first.`,
        });
      }

      const audit = this.auditorService.analyzeCapturedData(link);
      const metadata = this.auditorService.extractProfileMetadata(
        await this.browserService.getPageContent()
      );

      // Merge metadata
      if (metadata.followers) audit.performance.followers = metadata.followers;
      if (metadata.following) audit.performance.following = metadata.following;
      if (metadata.posts) audit.performance.posts = metadata.posts;

      // Mark as audited
      this.auditedProfiles.add(normalizedUrl);
      
      // Store audit result for final report
      this.auditResults.push(audit);

      return JSON.stringify({
        success: true,
        audit: audit,
        message: `Successfully audited ${link.platform} profile. ${this.auditedProfiles.size} profiles audited so far.`,
      });
    };

    // Analyze brand identity and target audience from blog/product pages
    this.toolRegistry["analyze_brand_identity"] = async (args: { pageUrl: string; pageType: "blog" | "product" | "home" }) => {
      console.log(`[Tool] Analyzing brand identity from ${args.pageType} page: ${args.pageUrl}`);
      
      try {
        // Navigate to the page if not already there
        const currentUrl = await this.browserService.getCurrentUrl();
        if (!currentUrl.includes(new URL(args.pageUrl).hostname)) {
          await this.browserService.navigate(args.pageUrl);
        }
        
        const content = await this.browserService.getPageContent();
        
        // Extract insights using AI (simple extraction for now, can be enhanced)
        const insights = {
          pageType: args.pageType,
          url: args.pageUrl,
          title: content.title,
          headings: content.headings.map(h => h.text).slice(0, 10),
          mainText: content.text.slice(0, 2000), // First 2000 chars
          links: content.links.slice(0, 20).map(l => l.text),
          metaDescription: content.meta["description"] || content.meta["og:description"] || "",
        };
        
        // Store insights
        if (args.pageType === "blog") {
          this.brandInsights.blogTopics = this.brandInsights.blogTopics || [];
          this.brandInsights.blogTopics.push(...content.headings.slice(0, 5).map(h => h.text));
        }
        
        if (args.pageType === "product") {
          this.brandInsights.productCategories = this.brandInsights.productCategories || [];
          // Extract product-related terms from headings and text
          const productTerms = content.headings
            .map(h => h.text.toLowerCase())
            .filter(t => t.length > 3 && !["home", "about", "contact", "blog"].includes(t));
          this.brandInsights.productCategories.push(...productTerms.slice(0, 10));
        }
        
        // Extract brand identity keywords from content
        const brandKeywords = this.extractBrandKeywords(content.text, content.headings);
        if (!this.brandInsights.brandIdentity) {
          this.brandInsights.brandIdentity = brandKeywords.join(", ");
        }
        
        return JSON.stringify({
          success: true,
          insights: insights,
          brandInsights: this.brandInsights,
          message: `Analyzed ${args.pageType} page. Extracted brand insights.`,
        });
      } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        return JSON.stringify({
          success: false,
          error: `Failed to analyze brand identity: ${errorMessage}`,
        });
      }
    };

    // Remember a competitor
    this.toolRegistry["remember_competitor"] = async (args: {
      name: string;
      url: string;
      tiktokUrl?: string;
    }) => {
      console.log(`[Tool] Remembering competitor: ${args.name}`);

      // Check if already exists
      const exists = this.competitors.some(c =>
        c.url === args.url || c.name.toLowerCase() === args.name.toLowerCase()
      );

      if (!exists) {
        this.competitors.push({
          name: args.name,
          url: args.url,
          tiktokUrl: args.tiktokUrl,
        });
      }

      return JSON.stringify({
        success: true,
        message: `Remembered competitor: ${args.name}`,
        total_competitors: this.competitors.length,
        competitors: this.competitors.map(c => ({
          name: c.name,
          url: c.url,
          tiktokUrl: c.tiktokUrl,
        })),
      });
    };

    // List discovered competitors
    this.toolRegistry["list_competitors"] = async () => {
      return JSON.stringify({
        count: this.competitors.length,
        competitors: this.competitors,
      });
    };

    // Analyze a competitor's TikTok
    this.toolRegistry["analyze_competitor_tiktok"] = async (args: {
      competitorName: string;
      tiktokUrl: string;
    }) => {
      console.log(`[Tool] Analyzing competitor TikTok: ${args.competitorName} - ${args.tiktokUrl}`);

      // Find the competitor
      const competitor = this.competitors.find(c =>
        c.name.toLowerCase() === args.competitorName.toLowerCase()
      );

      if (!competitor) {
        return JSON.stringify({
          success: false,
          error: `Competitor "${args.competitorName}" not found. Use remember_competitor first.`,
        });
      }

      // Navigate and analyze
      try {
        await this.browserService.navigate(args.tiktokUrl);
        await this.browserService.scrollToLoadContent(5);

        const content = await this.browserService.getPageContent();
        const metadata = this.auditorService.extractProfileMetadata(content);

        // Update competitor data
        competitor.tiktokUrl = args.tiktokUrl;
        competitor.tiktokMetrics = {
          followers: metadata.followers,
          likes: metadata.totalLikes,
          videos: metadata.posts,
        };

        return JSON.stringify({
          success: true,
          competitor: args.competitorName,
          tiktokUrl: args.tiktokUrl,
          metrics: competitor.tiktokMetrics,
          message: `Analyzed ${args.competitorName}'s TikTok profile`,
        });
      } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        return JSON.stringify({
          success: false,
          error: `Failed to analyze competitor TikTok: ${errorMessage}`,
        });
      }
    };

    // Search for competitors
    this.toolRegistry["search_competitors"] = async (args: { industry: string; companyName: string }) => {
      console.log(`[Tool] Searching for competitors of ${args.companyName} in ${args.industry}`);

      const searchQuery = `${args.companyName} competitors ${args.industry}`;
      const result = await this.browserService.searchWeb(searchQuery);

      return JSON.stringify({
        success: true,
        query: searchQuery,
        message: "Search results loaded. Use browser_get_page_content to see results and identify competitors.",
        hint: "Look for company names mentioned as competitors, then use remember_competitor to save them.",
      });
    };

    // Generate final report using Kimi-K2-Thinking
    this.toolRegistry["make_final_report"] = async (args: { websiteUrl: string }) => {
      console.log(`[Tool] Generating final report for: ${args.websiteUrl}`);
      
      if (this.auditResults.length === 0) {
        return JSON.stringify({
          success: false,
          error: "No audit results available. Please audit at least one social media profile first.",
        });
      }

      // Create report prompt with all audit data including competitors
      const reportPrompt = `You are an expert Social Media Analyst. Generate a comprehensive, data-driven TikTok and competitor analysis report in JSON format.

CRITICAL: You MUST output ONLY valid JSON. No markdown, no explanations, just pure JSON.

AUDIT DATA:
Website: ${args.websiteUrl}
TikTok Profiles Discovered: ${this.discoveredProfiles.length}
Profiles Audited: ${this.auditResults.length}
Competitors Analyzed: ${this.competitors.length}

BRAND INSIGHTS (from website analysis):
${JSON.stringify(this.brandInsights, null, 2)}

COMPANY TIKTOK AUDIT RESULTS:
${JSON.stringify(this.auditResults, null, 2)}

COMPETITOR ANALYSIS:
${JSON.stringify(this.competitors, null, 2)}

REQUIRED JSON STRUCTURE:
{
  "website": "${args.websiteUrl}",
  "brandIdentity": {
    "targetAudience": ["audience segment 1", "audience segment 2"],
    "brandValues": ["value1", "value2", "value3"],
    "brandIdentity": "<description of brand identity>",
    "productCategories": ["category1", "category2"],
    "keyMessaging": "<key messaging themes>"
  },
  "summary": {
    "hasTikTok": true|false,
    "tiktokFollowers": <number or null>,
    "competitorsAnalyzed": ${this.competitors.length},
    "keyFindings": ["finding1", "finding2", "finding3"],
    "competitivePosition": "<ahead|behind|on par with competitors>"
  },
  "companyTikTok": {
    "url": "<tiktok profile url or null>",
    "username": "<@handle or null>",
    "performance": {
      "followers": <number>,
      "totalLikes": <number>,
      "videos": <number>,
      "averageViews": <number>,
      "engagementRate": <number>
    },
    "contentAnalysis": {
      "themes": ["theme1", "theme2"],
      "formats": ["format1", "format2"],
      "postingFrequency": "<description>",
      "topPerformingContent": "<description>"
    },
    "strengths": ["strength1", "strength2"],
    "weaknesses": ["weakness1", "weakness2"]
  },
  "competitors": [
    {
      "name": "<competitor name>",
      "url": "<website url>",
      "tiktokUrl": "<tiktok url or null>",
      "tiktokMetrics": {
        "followers": <number>,
        "totalLikes": <number>,
        "videos": <number>
      },
      "strengths": ["what they do well on TikTok"],
      "weaknesses": ["where they fall short"]
    }
  ],
  "competitiveAnalysis": {
    "followerComparison": {
      "company": <number>,
      "competitorAverage": <number>,
      "position": "<above|below|average>"
    },
    "contentGaps": ["content types competitors do that company doesn't"],
    "opportunities": ["opportunities based on competitor weaknesses"],
    "threats": ["competitor advantages to watch"]
  },
  "recommendations": [
    {
      "priority": "high|medium|low",
      "recommendation": "<specific recommendation>",
      "rationale": "<why this recommendation>",
      "competitorEvidence": "<which competitor inspired this>"
    }
  ],
  "actionPlan": {
    "immediate": ["actions for this week"],
    "shortTerm": ["actions for next 30 days"],
    "longTerm": ["actions for next 90 days"]
  },
  "dataGaps": [
    {
      "item": "<what data is missing>",
      "reason": "<why - e.g., no TikTok account, private profile>"
    }
  ],
  "timestamp": "${new Date().toISOString()}"
}

INSTRUCTIONS:
1. Analyze the brand insights to understand target audience and brand identity
2. Extract all data from the company's TikTok audit results
3. Compare company TikTok metrics against competitors
4. Identify competitive gaps and opportunities
5. Generate specific, actionable recommendations based on competitor insights
6. Create a prioritized action plan (immediate, short-term, long-term)
7. List any data gaps (e.g., company has no TikTok, competitor profile private)
8. Output ONLY valid JSON - no markdown code blocks, no explanations

OUTPUT ONLY THE JSON OBJECT. NO OTHER TEXT.`;

      try {
        // Use Kimi-K2-Thinking model for report generation
        // Note: Update model name if Kimi-K2-Thinking has a different identifier on Featherless
        const reportClient = new FeatherlessClient();
        const kimiModel = "moonshotai/Kimi-K2-Thinking"; // Update this to the correct Kimi-K2-Thinking model name if different
        
        const response = await reportClient.createReportCompletion(
          [
            {
              role: "system",
              content: "You are an expert Social Media Analyst. You MUST output ONLY valid JSON. No markdown, no explanations, just pure JSON. The response_format is set to json_object, so you must output valid JSON.",
            },
            {
              role: "user",
              content: reportPrompt,
            },
          ],
          kimiModel
        );

        const reportJson = response.choices[0]?.message?.content || "{}";
        
        // Validate JSON
        try {
          const parsed = JSON.parse(reportJson);
          return JSON.stringify({
            success: true,
            report: parsed,
            message: "Final report generated successfully",
          });
        } catch (e) {
          return JSON.stringify({
            success: false,
            error: "Report generation failed: Invalid JSON response",
            rawResponse: reportJson.substring(0, 500),
          });
        }
      } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        return JSON.stringify({
          success: false,
          error: `Report generation failed: ${errorMessage}`,
        });
      }
    };
  }

  private getToolDefinitions(): ChatCompletionTool[] {
    return [
      {
        type: "function",
        function: {
          name: "browser_navigate",
          description: "Navigate to a URL. Always use this first to visit a page. URL must start with https://",
          parameters: {
            type: "object",
            properties: {
              url: { type: "string", description: "URL to navigate to (must start with https://)" },
            },
            required: ["url"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "browser_get_page_content",
          description: "Extract comprehensive page content including HTML, all headings (h1-h6), all links, buttons, images, and meta tags. Use this to find social media links on a website. Returns JSON with url, title, text, html, headings array, links array, buttons array, images array, and meta object.",
          parameters: { type: "object", properties: {}, required: [] },
        },
      },
      {
        type: "function",
        function: {
          name: "browser_click",
          description: "Click an element on the page. Use selectors like '#id', '.class', 'text=\"Button Text\"', or '[aria-label=\"Label\"]'. Use to click buttons, links, etc.",
          parameters: {
            type: "object",
            properties: {
              selector: { type: "string", description: "CSS selector, text content, or aria-label" },
            },
            required: ["selector"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "browser_click_post",
          description: "Click on a social media post or link to open it and get detailed insights (likes, comments, views). Use this when you see posts in a feed that need to be opened to see full metrics. The selectorOrText can be part of the post text, image alt text, or a CSS selector.",
          parameters: {
            type: "object",
            properties: {
              selectorOrText: { type: "string", description: "Text content of the post, CSS selector, or link text to click" },
            },
            required: ["selectorOrText"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "browser_scroll",
          description: "Scroll the page to load more content. Use 'down' multiple times to load infinite scroll. Use 'top' or 'bottom' to jump.",
          parameters: {
            type: "object",
            properties: {
              direction: {
                type: "string",
                enum: ["up", "down", "top", "bottom"],
                description: "Scroll direction",
              },
            },
            required: ["direction"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "browser_type",
          description: "Type text into an input field character by character. Use selectors like '#id', '.class', or '[name=\"field\"]'.",
          parameters: {
            type: "object",
            properties: {
              selector: { type: "string", description: "Selector for input field" },
              text: { type: "string", description: "Text to type" },
            },
            required: ["selector", "text"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "browser_fill",
          description: "Fill a form field with a value instantly. Use selectors like '#id', '.class', or '[name=\"field\"]'.",
          parameters: {
            type: "object",
            properties: {
              selector: { type: "string", description: "Selector for input field" },
              value: { type: "string", description: "Value to fill" },
            },
            required: ["selector", "value"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "browser_wait",
          description: "Wait for an element to appear on the page. Use when waiting for dynamic content to load.",
          parameters: {
            type: "object",
            properties: {
              selector: { type: "string", description: "Selector to wait for" },
              timeout: { type: "number", description: "Timeout in milliseconds (default 5000)" },
            },
            required: ["selector"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "browser_go_back",
          description: "Navigate back to the previous page in browser history. Use this to go back to the website or to navigate between social media profiles you've discovered. You can go back and forth between pages freely.",
          parameters: { type: "object", properties: {}, required: [] },
        },
      },
      {
        type: "function",
        function: {
          name: "browser_get_current_url",
          description: "Get the current URL of the page the browser is on.",
          parameters: { type: "object", properties: {}, required: [] },
        },
      },
      {
        type: "function",
        function: {
          name: "browser_press_key",
          description: "Press a keyboard key. Common keys: 'Enter', 'Escape', 'Tab', 'ArrowDown', etc.",
          parameters: {
            type: "object",
            properties: {
              key: { type: "string", description: "Key to press (e.g., 'Enter', 'Escape')" },
            },
            required: ["key"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "browser_search_web",
          description: "Search the web using DuckDuckGo. Use this if you cannot find social media links on the website. Search for queries like '[company name] instagram' or '[company name] social media'. Returns search results with links.",
          parameters: {
            type: "object",
            properties: {
              query: { type: "string", description: "Search query" },
            },
            required: ["query"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "remember_social_profile",
          description: "Remember a TikTok profile you discovered. Use this when you find a TikTok link on a website or in search results. ONLY call this for profiles you actually found - never invent or guess profiles. The URL must be a real TikTok profile URL you discovered. NOTE: Only TikTok is supported as other platforms require login.",
          parameters: {
            type: "object",
            properties: {
              platform: {
                type: "string",
                enum: ["tiktok"],
                description: "Social media platform (only TikTok supported)",
              },
              url: { type: "string", description: "Complete URL of the TikTok profile (must be a real URL you found)" },
              username: { type: "string", description: "Optional username if extracted from URL" },
            },
            required: ["platform", "url"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "list_discovered_profiles",
          description: "Get a list of all social media profiles you have discovered so far. Use this to remember what profiles you found and which ones still need to be audited. You can navigate back to any of these URLs using browser_navigate.",
          parameters: { type: "object", properties: {}, required: [] },
        },
      },
      {
        type: "function",
        function: {
          name: "analyze_social_profile",
          description: "Analyze a TikTok profile after you have navigated to it and scrolled to load content. This extracts performance data like followers, likes, video views. Call this AFTER: 1) navigating to the TikTok profile URL, 2) scrolling down 5-10 times to load videos. Only audit profiles you actually found - never invent profiles.",
          parameters: {
            type: "object",
            properties: {
              platform: {
                type: "string",
                enum: ["tiktok"],
                description: "Social media platform (only TikTok supported)",
              },
              url: { type: "string", description: "URL of the TikTok profile (must be one you actually found and navigated to)" },
              username: { type: "string", description: "Optional username" },
            },
            required: ["platform", "url"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "analyze_brand_identity",
          description: "Analyze brand identity and target audience from a blog, product, or homepage. Use this to understand the company's brand values, target audience, product categories, and messaging. Call this on the homepage first, then explore blog and product pages if they exist. This helps contextualize the social media audit.",
          parameters: {
            type: "object",
            properties: {
              pageUrl: { type: "string", description: "URL of the page to analyze (blog, product, or homepage)" },
              pageType: { type: "string", enum: ["blog", "product", "home"], description: "Type of page: 'blog' for blog/articles, 'product' for products/services, 'home' for homepage" },
            },
            required: ["pageUrl", "pageType"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "remember_competitor",
          description: "Remember a competitor company you discovered. Use this when you identify a competitor through web search or on the company's website. Save competitors to compare their TikTok presence.",
          parameters: {
            type: "object",
            properties: {
              name: { type: "string", description: "Name of the competitor company" },
              url: { type: "string", description: "Website URL of the competitor" },
              tiktokUrl: { type: "string", description: "TikTok profile URL if known" },
            },
            required: ["name", "url"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "list_competitors",
          description: "Get a list of all competitors you have discovered so far, including their TikTok metrics if analyzed.",
          parameters: { type: "object", properties: {}, required: [] },
        },
      },
      {
        type: "function",
        function: {
          name: "search_competitors",
          description: "Search the web to find competitors for a company. Use this to discover who the main competitors are in the industry.",
          parameters: {
            type: "object",
            properties: {
              companyName: { type: "string", description: "Name of the company to find competitors for" },
              industry: { type: "string", description: "Industry or market segment" },
            },
            required: ["companyName", "industry"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "analyze_competitor_tiktok",
          description: "Analyze a competitor's TikTok profile to get their metrics (followers, likes, videos). Use this after finding a competitor's TikTok URL.",
          parameters: {
            type: "object",
            properties: {
              competitorName: { type: "string", description: "Name of the competitor (must match a remembered competitor)" },
              tiktokUrl: { type: "string", description: "TikTok profile URL of the competitor" },
            },
            required: ["competitorName", "tiktokUrl"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "make_final_report",
          description: "Generate a comprehensive final report in JSON format using all collected audit data including TikTok analysis and competitor comparison. Call this AFTER you have: 1) audited the company's TikTok (if they have one), 2) discovered and analyzed competitor TikToks. The report is returned as valid JSON.",
          parameters: {
            type: "object",
            properties: {
              websiteUrl: { type: "string", description: "The original website URL that was audited" },
            },
            required: ["websiteUrl"],
          },
        },
      },
    ];
  }

  private async executeTool(toolName: string, args: any): Promise<string> {
    const handler = this.toolRegistry[toolName];
    if (!handler) {
      return JSON.stringify({ error: `Unknown tool: ${toolName}` });
    }
    try {
      return await handler(args);
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return JSON.stringify({ error: errorMessage });
    }
  }

  private normalizeUrl(url: string): string {
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      return `https://${url}`;
    }
    return url;
  }

  /**
   * Extract brand keywords from content
   */
  private extractBrandKeywords(text: string, headings: Array<{ level: string; text: string }>): string[] {
    const keywords: string[] = [];
    const allText = (text + " " + headings.map(h => h.text).join(" ")).toLowerCase();
    
    // Common brand identity keywords
    const brandTerms = [
      "innovative", "sustainable", "premium", "affordable", "quality", "fast", "reliable",
      "creative", "professional", "modern", "traditional", "luxury", "accessible",
      "tech", "artisan", "eco-friendly", "cutting-edge", "user-friendly", "enterprise",
      "startup", "established", "global", "local", "community", "individual"
    ];
    
    brandTerms.forEach(term => {
      if (allText.includes(term)) {
        keywords.push(term);
      }
    });
    
    // Extract from headings (usually contain key messaging)
    headings.slice(0, 5).forEach(h => {
      const words = h.text.toLowerCase().split(/\s+/).filter(w => w.length > 4);
      keywords.push(...words.slice(0, 3));
    });
    
    return [...new Set(keywords)].slice(0, 15); // Remove duplicates, limit to 15
  }

  async runAudit(websiteUrl: string): Promise<ScrapeResult> {
    const normalizedUrl = this.normalizeUrl(websiteUrl);
    console.log(`\n🔍 Starting autonomous social media audit for: ${normalizedUrl}\n`);

    await this.browserService.launch();

    const SYSTEM_PROMPT = `
    You are an autonomous TikTok & Competitor Analysis Agent.

    You are a reasoning model: you may think internally, but you MUST NEVER reveal internal reasoning.
    CRITICAL: Every assistant turn MUST end with a tool call. No exceptions.
    CRITICAL: Do NOT output normal text content. Use tools to gather data and to deliver the final report (via make_final_report).

    MISSION
    1. Audit a company's TikTok presence (the only social platform that doesn't require login)
    2. Discover and analyze competitors' TikTok presence for comparison
    3. Produce a comprehensive audit report with competitive insights

    TOOLS YOU MAY USE
    - browser_navigate({ url })
    - browser_get_page_content()
    - browser_search_web({ query })
    - browser_scroll({ direction }) // repeat as needed
    - browser_click_post({ selectorOrText })
    - browser_click({ selector })
    - browser_go_back()
    - remember_social_profile({ platform: "tiktok", url })  // ONLY TikTok supported
    - list_discovered_profiles()
    - analyze_social_profile({ platform: "tiktok", url })  // ONLY TikTok supported
    - analyze_brand_identity({ pageUrl, pageType: "blog" | "product" | "home" })
    - search_competitors({ companyName, industry })  // Find competitors
    - remember_competitor({ name, url, tiktokUrl? })  // Save competitor info
    - list_competitors()  // View discovered competitors
    - analyze_competitor_tiktok({ competitorName, tiktokUrl })  // Analyze competitor's TikTok
    - make_final_report({ websiteUrl })  // REQUIRED FOR FINAL OUTPUT

    ABSOLUTE RULES
    1) TOOL-FIRST: Do not "describe what you will do". Do it with tools.
    2) NO INVENTION: Never invent profiles, metrics, or claims. Only use what tools return.
    3) TIKTOK ONLY: Only audit TikTok profiles - other platforms require login.
    4) COMPETITOR ANALYSIS: Always find and analyze at least 2-3 competitors.
    5) DEDUPE: Do not audit the same profile twice.
    6) EVIDENCE LINKING: Every finding must be traceable to observed data.

    STATE MACHINE (follow exactly)

    STATE 1 — ANALYZE WEBSITE & FIND TIKTOK
    A. Navigate to the website:
       1) browser_navigate({ url: WEBSITE_URL })
       2) browser_get_page_content()
    B. Analyze brand identity:
       - analyze_brand_identity({ pageUrl, pageType: "home" })
    C. Find TikTok link (look for tiktok.com in links):
       - If found: remember_social_profile({ platform: "tiktok", url })
    D. If no TikTok found on website, search:
       - browser_search_web({ query: "[company name] tiktok" })
       - browser_get_page_content()
       - If found: remember_social_profile({ platform: "tiktok", url })

    STATE 2 — AUDIT COMPANY TIKTOK
    If a TikTok profile was found:
    A) browser_navigate({ url: tiktokProfileUrl })
    B) browser_scroll({ direction: "down" }) 6-10 times to load videos
    C) analyze_social_profile({ platform: "tiktok", url })

    STATE 3 — FIND COMPETITORS
    A) Determine the company's industry from brand analysis
    B) search_competitors({ companyName, industry })
    C) browser_get_page_content() to see search results
    D) For each competitor found (aim for 2-3):
       - remember_competitor({ name, url })
       - Search for their TikTok: browser_search_web({ query: "[competitor] tiktok" })
       - If TikTok found: analyze_competitor_tiktok({ competitorName, tiktokUrl })

    STATE 4 — FINALIZE REPORT
    When done:
    - Ensure you've audited the company's TikTok (if they have one)
    - Ensure you've analyzed at least 2 competitor TikToks
    - Call make_final_report({ websiteUrl: "${normalizedUrl}" })

    URL CANONICALIZATION
    - Ensure https:// prefix
    - TikTok format: https://www.tiktok.com/@<handle>
    - Remove tracking params (utm_*, etc.)

    WHAT TO ANALYZE ON TIKTOK
    - Follower count
    - Total likes
    - Number of videos
    - Video views and engagement
    - Content themes and formats
    - Posting frequency
    - Bio and link-in-bio

    REMEMBER
    - Never invent data
    - Always end turns with a tool call
    - TikTok is the ONLY social platform we can audit (others require login)
    - Competitor analysis is ESSENTIAL to provide value
    - The ONLY way to output the final report is make_final_report()
    `;
    
    const messages: any[] = [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: `Find and audit all social media profiles for: ${normalizedUrl}`,
      },
    ];

    let iterations = 0;
    const maxIterations = 50;
    let finalOutput = "";
    let hasValuableInsights = false;

    while (iterations < maxIterations) {
      console.log(`[Agent] Iteration ${iterations + 1}/${maxIterations}`);
      console.log(`[Agent] Discovered profiles: ${this.discoveredProfiles.length}, Audited: ${this.auditedProfiles.size}`);

      // ALWAYS require tools for first 30 iterations OR until we have valuable insights
      // Valuable insights = at least 1 profile discovered and at least 1 audited
      const shouldRequireTools = iterations < 30 || !hasValuableInsights;
      // Make it REALLY mandatory - always "required" when we need tools
      const toolChoice = shouldRequireTools ? "required" : "auto";
      
      console.log(`[Agent] Tool choice: ${toolChoice} (iteration ${iterations + 1}, has insights: ${hasValuableInsights})`);
      
      const response = await this.client.createChatCompletion(messages, this.getToolDefinitions(), toolChoice);

      const msg = response.choices[0].message;
      console.log(`[Agent] Has tool_calls:`, !!msg.tool_calls);
      console.log(`[Agent] Content:`, msg.content?.substring(0, 100));

      messages.push(msg);

      if (msg.tool_calls && msg.tool_calls.length > 0) {
        console.log(`[Agent] Executing ${msg.tool_calls.length} tool(s)`);

        for (const call of msg.tool_calls) {
          let args: any;
          try {
            args = JSON.parse(call.function.arguments);
          } catch (e) {
            messages.push({
              role: "tool",
              tool_call_id: call.id,
              content: JSON.stringify({ error: "Invalid tool arguments" }),
            });
            continue;
          }

          console.log(`[Agent] ${call.function.name}:`, JSON.stringify(args).slice(0, 100));

          const result = await this.executeTool(call.function.name, args);

          // Special handling: if analyzing profile, ensure we've scrolled first
          if (call.function.name === "analyze_social_profile") {
            // Make sure we've scrolled to capture data
            await this.browserService.scrollToLoadContent(5);
            hasValuableInsights = true; // We have at least one audit
          }

          // Track when we discover profiles
          if (call.function.name === "remember_social_profile") {
            hasValuableInsights = this.discoveredProfiles.length >= 1;
          }

          messages.push({
            role: "tool",
            tool_call_id: call.id,
            content: result,
          });
        }
        iterations++;
      } else {
        // No tool calls - this is a problem when tools are required
        const content = (msg.content || "").trim();
        
        // If we're in required tools mode and got no tools, force retry with very explicit instruction
        if (iterations < 30 || !hasValuableInsights) {
          console.log(`[Agent] ⚠️  No tool calls in required mode. Model output: "${content.substring(0, 100)}"`);
          
          // Remove the assistant message with text and replace with explicit tool call request
          messages.pop(); // Remove the last assistant message
          
          messages.push({
            role: "user",
            content: `ERROR: You must call a tool. You wrote text instead. Here are the tools you can call:
- browser_navigate({"url": "https://example.com"})
- browser_get_page_content()
- remember_social_profile({"platform": "instagram", "url": "https://instagram.com/..."})
- list_discovered_profiles()
- browser_scroll({"direction": "down"})
- analyze_social_profile({"platform": "instagram", "url": "https://instagram.com/..."})
- browser_search_web({"query": "search term"})

Call ONE of these tools NOW. Do not write text.`,
          });
          iterations++;
          continue;
        }
        
        // If model mentions tools but didn't call them, force it
        if (content && (content.includes("get page content") || content.includes("browser_") || content.includes("need to") || content.includes("should") || content.includes("call"))) {
          console.log(`[Agent] Model mentioned tools but didn't call them. Forcing tool usage...`);
          messages.pop(); // Remove assistant message
          messages.push({
            role: "user",
            content: "You mentioned using a tool but didn't call it. Call the tool directly. For example, if you need page content, call browser_get_page_content() with no arguments. Do not describe - call it.",
          });
          iterations++;
          continue;
        }
        
        // Check if we have valuable insights before finishing
        const allProfilesAudited = this.discoveredProfiles.length > 0 && 
                                   this.auditedProfiles.size >= this.discoveredProfiles.length;
        
        // If we've done substantial work and got a final response, finish
        if (iterations >= 5 && content.length > 100 && (allProfilesAudited || hasValuableInsights)) {
          console.log(`[Agent] ✅ Audit Complete`);
          console.log(`[Agent] Final stats: ${this.discoveredProfiles.length} profiles discovered, ${this.auditedProfiles.size} audited`);
          finalOutput = content;
          break;
        }
        
        // Otherwise, prompt again with explicit tool examples
        console.log(`[Agent] No tool calls, prompting again...`);
        messages.pop(); // Remove assistant message
        messages.push({
          role: "user",
          content: `You must call a tool. Current status: ${this.discoveredProfiles.length} profiles discovered, ${this.auditedProfiles.size} audited. 

If you need to navigate: Call browser_navigate({"url": "https://example.com"})
If you need page content: Call browser_get_page_content()
If you found a social link: Call remember_social_profile({"platform": "instagram", "url": "https://..."})
If you need to see what you found: Call list_discovered_profiles()

Call a tool now.`,
        });
        iterations++;
      }
    }

    await this.browserService.close();

    // Return actual discovered and audited data including competitors
    return {
      website: normalizedUrl,
      socialLinks: this.discoveredProfiles,
      audits: this.auditResults,
      competitors: this.competitors,
      timestamp: new Date().toISOString(),
      agentOutput: finalOutput,
      brandInsights: this.brandInsights,
    };
  }
}
