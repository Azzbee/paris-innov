# Social Media Scraper & Auditor

A TypeScript Node.js tool powered by **LangChain** and **Featherless.ai** that scrapes websites for social media links, uses AI to find profiles when needed, and performs deep audits of social media performance.

## Features

- 🔍 **Web Scraping**: Extracts social media links from any website using Playwright
- 🤖 **AI Lookup**: Uses Featherless.ai (LangChain agent) to find social profiles when not found on website
- 📊 **Deep Audits**: Analyzes performance metrics, trends, and top content for each platform
- 🚀 **LangChain Agent**: Intelligent orchestration using Featherless.ai's serverless inference
- 📤 **Multiple Export Formats**: JSON, CSV, or console output

## Supported Platforms

- Facebook
- Twitter/X
- Instagram
- LinkedIn
- YouTube
- TikTok
- Pinterest
- Snapchat

## Architecture

Built with:
- **LangChain**: Agent framework for tool orchestration
- **Featherless.ai**: Serverless LLM inference (4300+ models available)
- **Playwright**: Browser automation (inspired by assistant codebase)
- **TypeScript**: Full type safety

## Installation

```bash
npm install
```

## Configuration

1. Copy `.env.example` to `.env`
2. Add your Featherless.ai API key:
   ```
   FEATHERLESS_API_KEY=your_key_here
   ```
3. (Optional) Specify a different model:
   ```
   FEATHERLESS_MODEL=meta-llama/Meta-Llama-3.1-8B-Instruct
   ```

Get your API key from: https://featherless.ai

## Usage

### Basic usage:
```bash
npm run dev https://example.com
```

### With company name (helps AI lookup):
```bash
npm run dev https://example.com "Example Company"
```

### Export to JSON:
```bash
npm run dev https://example.com "Example Company" json
```

### Export to CSV:
```bash
npm run dev https://example.com "Example Company" csv
```

## Build

```bash
npm run build
npm start
```

## How It Works

1. **Scraping**: Uses Playwright to extract social media links from the website
2. **AI Fallback**: If no links found, LangChain agent uses Featherless.ai to search for social profiles
3. **Auditing**: For each platform found, scrapes performance metrics:
   - Follower/Subscriber counts
   - Post counts
   - Engagement metrics
   - Trends and top content
4. **Export**: Results can be exported in multiple formats

## Project Structure

```
src/
  agent/
    socialAgent.ts      # LangChain agent orchestrator
  services/
    browserService.ts    # Playwright browser automation
    auditorService.ts    # Social media auditing logic
    featherlessClient.ts # Featherless.ai client wrapper
  tools/
    scrapeTool.ts        # LangChain tool for scraping
    aiLookupTool.ts     # LangChain tool for AI lookup
    auditTool.ts        # LangChain tool for auditing
  types.ts              # TypeScript type definitions
  exporter.ts           # Result export functionality
  index.ts              # CLI entry point
```

## Notes

- Some platforms (Facebook, LinkedIn) have strict anti-scraping measures and may require authentication
- Instagram and Twitter may have rate limits
- For production use, consider using official APIs where available
- Featherless.ai provides access to 4300+ open-source models via serverless inference

## License

ISC