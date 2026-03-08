export interface SocialMediaLink {
  platform: string;
  url: string;
  username?: string;
}

export interface SocialAudit {
  platform: string;
  url: string;
  username?: string;
  performance: {
    followers?: number;
    following?: number;
    posts?: number;
    engagementRate?: number;
    averageLikes?: number;
    averageComments?: number;
    averageViews?: number;
    averageSaves?: number;
    averageShares?: number;
    reach?: number;
    impressions?: number;
    totalLikes?: number;
    totalComments?: number;
    totalViews?: number;
    totalShares?: number;
  };
  trends: {
    topHashtags?: string[];
    trendingTopics?: string[];
    growthRate?: number;
    peakActivity?: string;
    recentActivity?: string;
    postingFrequency?: string;
  };
  winners: {
    topPosts?: Array<{
      url?: string;
      likes?: number;
      comments?: number;
      shares?: number;
      views?: number;
      saves?: number;
      date?: string;
      caption?: string;
    }>;
    bestPerformingContent?: string;
    mostEngagedPost?: {
      url?: string;
      engagement?: number;
      likes?: number;
      comments?: number;
      shares?: number;
    };
  };
  lastUpdated: string;
}

export interface BrandInsights {
  targetAudience?: string[];
  brandIdentity?: string;
  brandValues?: string[];
  productCategories?: string[];
  blogTopics?: string[];
  websiteContent?: string;
}

export interface Competitor {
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
}

export interface ScrapeResult {
  website: string;
  socialLinks: SocialMediaLink[];
  audits: SocialAudit[];
  competitors?: Competitor[];
  timestamp: string;
  agentOutput?: string;
  brandInsights?: BrandInsights;
}
