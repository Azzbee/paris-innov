import dotenv from "dotenv";
import { SocialMediaAgent } from "./agent/socialAgent";
import { ResultExporter } from "./exporter";

dotenv.config();

// Debug logging helper
function debugLog(step: string, data?: unknown): void {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] [DEBUG] ${step}`);
  if (data !== undefined) {
    console.log(`[${timestamp}] [DEBUG] Data:`, typeof data === "object" ? JSON.stringify(data, null, 2) : data);
  }
}

// CLI interface
async function main() {
  debugLog("=== MAIN FUNCTION START ===");
  debugLog("Process args", process.argv);
  
  const args = process.argv.slice(2);
  debugLog("Parsed args", args);

  if (args.length === 0) {
    console.log(`
Usage: npm run dev <website-url> [export-format]

Examples:
  npm run dev https://example.com
  npm run dev https://example.com json
  npm run dev https://example.com csv

Export formats: console (default), json, csv

Note: Set FEATHERLESS_API_KEY in .env file
Get your API key from: https://featherless.ai

The agent will autonomously:
- Identify the company/brand
- Find all social media profiles
- Audit each profile for performance, trends, and insights
    `);
    process.exit(1);
  }

  const websiteUrl = args[0];
  const exportFormat = (args[1] as "json" | "csv" | "console") || "console";
  
  debugLog("Website URL", websiteUrl);
  debugLog("Export format", exportFormat);
  debugLog("FEATHERLESS_API_KEY exists", !!process.env.FEATHERLESS_API_KEY);
  debugLog("FEATHERLESS_MODEL", process.env.FEATHERLESS_MODEL);

  try {
    debugLog("Step 1: Creating SocialMediaAgent instance...");
    // Initialize agent with Featherless.ai
    const agent = new SocialMediaAgent(
      process.env.FEATHERLESS_API_KEY,
      process.env.FEATHERLESS_MODEL
    );
    debugLog("Step 1: Agent instance created successfully");

    debugLog("Step 2: Calling agent.runAudit()...");
    // Run autonomous audit - agent decides everything
    const result = await agent.runAudit(websiteUrl);
    debugLog("Step 2: agent.runAudit() completed", { 
      website: result.website, 
      socialLinksCount: result.socialLinks.length,
      auditsCount: result.audits.length 
    });

    debugLog("Step 3: Creating ResultExporter...");
    // Export results
    const exporter = new ResultExporter();
    debugLog("Step 3: ResultExporter created");
    
    debugLog("Step 4: Exporting results...");
    switch (exportFormat) {
      case "json":
        debugLog("Exporting to JSON...");
        const jsonPath = await exporter.exportToJSON(result);
        console.log(`\n✅ Results exported to: ${jsonPath}`);
        break;
      case "csv":
        debugLog("Exporting to CSV...");
        const csvPath = await exporter.exportToCSV(result);
        console.log(`\n✅ Results exported to: ${csvPath}`);
        break;
      case "console":
      default:
        debugLog("Exporting to console...");
        await exporter.exportToConsole(result);
        break;
    }
    debugLog("Step 4: Export completed");
    
    debugLog("=== MAIN FUNCTION COMPLETE ===");
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const errorStack = error instanceof Error ? error.stack : undefined;
    debugLog("=== ERROR OCCURRED ===");
    console.error("\n❌ Error:", errorMessage);
    if (errorStack) {
      console.error("Stack trace:", errorStack);
    }
    if (errorMessage.includes("FEATHERLESS_API_KEY")) {
      console.error(
        "\nPlease set FEATHERLESS_API_KEY in your .env file.\nGet your key from: https://featherless.ai"
      );
    }
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch(console.error);
}
