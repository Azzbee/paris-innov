import { BrowserService, PostPerformance } from "./browserService";
import { SocialAudit, SocialMediaLink } from "../types";

/**
 * Auditor Service - Processes network data into audit reports
 * Agent orchestrates browser actions, this service analyzes the results
 */
export class AuditorService {
  private browserService: BrowserService;

  constructor(browserService: BrowserService) {
    this.browserService = browserService;
  }

  /**
   * Analyze captured network data and create audit report
   * Called by agent after it has navigated and scrolled to capture data
   */
  analyzeCapturedData(link: SocialMediaLink): SocialAudit {
    const audit: SocialAudit = {
      platform: link.platform,
      url: link.url,
      username: link.username,
      performance: {},
      trends: {},
      winners: {},
      lastUpdated: new Date().toISOString(),
    };

    const posts = this.browserService.getWinningContent();
    
    if (posts.length === 0) {
      return audit;
    }

    // Calculate totals
    const totals = posts.reduce(
      (acc, p) => ({
        likes: acc.likes + p.likes,
        comments: acc.comments + p.comments,
        shares: acc.shares + p.shares,
        views: acc.views + p.views,
        saves: acc.saves + p.saves,
      }),
      { likes: 0, comments: 0, shares: 0, views: 0, saves: 0 }
    );

    // Averages
    const avg = {
      likes: Math.round(totals.likes / posts.length),
      comments: Math.round(totals.comments / posts.length),
      shares: Math.round(totals.shares / posts.length),
      views: Math.round(totals.views / posts.length),
      saves: Math.round(totals.saves / posts.length),
    };

    // Populate audit
    audit.performance.posts = posts.length;
    audit.performance.totalLikes = totals.likes;
    audit.performance.totalComments = totals.comments;
    audit.performance.totalShares = totals.shares;
    audit.performance.totalViews = totals.views;
    audit.performance.averageLikes = avg.likes;
    audit.performance.averageComments = avg.comments;
    audit.performance.averageViews = avg.views;
    audit.performance.averageShares = avg.shares;

    if (totals.views > 0) {
      const totalInteractions = totals.likes + totals.comments + totals.shares + totals.saves;
      audit.performance.engagementRate = parseFloat(
        ((totalInteractions / totals.views) * 100).toFixed(2)
      );
    }

    // Top posts
    const ranked = [...posts].sort((a, b) => b.trendScore - a.trendScore);
    audit.winners.topPosts = ranked.slice(0, 5).map((p) => ({
      url: p.url,
      likes: p.likes,
      comments: p.comments,
      shares: p.shares,
      views: p.views,
      date: p.publishDate,
      content: p.caption.slice(0, 200),
    }));

    if (ranked[0]) {
      audit.winners.bestPerformingContent = `Type: ${ranked[0].type.toUpperCase()} | Virality: ${ranked[0].viralityScore} | "${ranked[0].caption.slice(0, 50)}..."`;
    }

    // Hashtags
    const tagFrequency: Record<string, number> = {};
    posts.forEach((p) => {
      p.hashtags.forEach((tag) => {
        const t = tag.toLowerCase();
        tagFrequency[t] = (tagFrequency[t] || 0) + 1;
      });
    });

    audit.trends.topHashtags = Object.entries(tagFrequency)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10)
      .map(([tag]) => tag);

    return audit;
  }

  /**
   * Extract profile metadata from page content
   */
  extractProfileMetadata(pageContent: any): { followers?: number; following?: number; posts?: number } {
    const result: { followers?: number; following?: number; posts?: number } = {};
    const text = pageContent.text || "";

    const followerPatterns = [
      /(\d+(?:,\d+)*(?:\.\d+)?[KMB]?)\s*(?:followers|subscribers)/i,
      /(\d+(?:,\d+)*(?:\.\d+)?[KMB]?)\s*Followers/i,
    ];

    for (const pattern of followerPatterns) {
      const match = text.match(pattern);
      if (match) {
        result.followers = this.parseCount(match[1]);
        break;
      }
    }

    const followingMatch = text.match(/(\d+(?:,\d+)*(?:\.\d+)?[KMB]?)\s*following/i);
    if (followingMatch) {
      result.following = this.parseCount(followingMatch[1]);
    }

    const postsMatch = text.match(/(\d+(?:,\d+)*(?:\.\d+)?[KMB]?)\s*(?:posts|videos|tweets)/i);
    if (postsMatch) {
      result.posts = this.parseCount(postsMatch[1]);
    }

    return result;
  }

  private parseCount(countStr: string): number {
    if (!countStr) return 0;
    const cleaned = countStr.replace(/,/g, "").toLowerCase();
    const num = parseFloat(cleaned);
    if (isNaN(num)) return 0;

    if (cleaned.includes("k")) return Math.round(num * 1000);
    if (cleaned.includes("m")) return Math.round(num * 1000000);
    if (cleaned.includes("b")) return Math.round(num * 1000000000);

    return Math.round(num);
  }
}
