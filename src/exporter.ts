import fs from 'fs/promises';
import path from 'path';
import { ScrapeResult } from './types';

export class ResultExporter {
  async exportToJSON(result: ScrapeResult, outputPath?: string): Promise<string> {
    const filename = outputPath || `social-audit-${Date.now()}.json`;
    const filepath = path.resolve(filename);
    
    await fs.writeFile(filepath, JSON.stringify(result, null, 2), 'utf-8');
    return filepath;
  }
  
  async exportToCSV(result: ScrapeResult, outputPath?: string): Promise<string> {
    const filename = outputPath || `social-audit-${Date.now()}.csv`;
    const filepath = path.resolve(filename);
    
    let csv = 'Platform,URL,Username,Followers,Following,Posts,Engagement Rate,Last Updated\n';
    
    for (const audit of result.audits) {
      const row = [
        audit.platform,
        audit.url,
        audit.username || '',
        audit.performance.followers || '',
        audit.performance.following || '',
        audit.performance.posts || '',
        audit.performance.engagementRate || '',
        audit.lastUpdated,
      ].map(val => `"${val}"`).join(',');
      
      csv += row + '\n';
    }
    
    await fs.writeFile(filepath, csv, 'utf-8');
    return filepath;
  }
  
  async exportToConsole(result: ScrapeResult): Promise<void> {
    console.log('\n=== SOCIAL MEDIA AUDIT RESULTS ===\n');
    console.log(`Website: ${result.website}`);
    console.log(`Timestamp: ${result.timestamp}\n`);
    
    // Show agent output if available (autonomous agent summary)
    if (result.agentOutput) {
      console.log('=== AGENT SUMMARY ===\n');
      console.log(result.agentOutput);
      console.log('\n');
    }
    
    // Show structured data if available
    if (result.socialLinks.length > 0 || result.audits.length > 0) {
      console.log(`Found ${result.socialLinks.length} social media profile(s):\n`);
      
      for (const audit of result.audits) {
        console.log(`\n--- ${audit.platform.toUpperCase()} ---`);
        console.log(`URL: ${audit.url}`);
        if (audit.username) console.log(`Username: ${audit.username}`);
        
        if (audit.performance.followers) {
          console.log(`Followers: ${this.formatNumber(audit.performance.followers)}`);
        }
        if (audit.performance.following) {
          console.log(`Following: ${this.formatNumber(audit.performance.following)}`);
        }
        if (audit.performance.posts) {
          console.log(`Posts: ${this.formatNumber(audit.performance.posts)}`);
        }
        if (audit.performance.engagementRate) {
          console.log(`Engagement Rate: ${audit.performance.engagementRate}%`);
        }
        
        console.log(`Last Updated: ${audit.lastUpdated}`);
      }
    }
    
    console.log('\n=== END OF RESULTS ===\n');
  }
  
  private formatNumber(num: number): string {
    if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
    return num.toString();
  }
}
