import OpenAI from "openai";
import { ChatCompletionTool } from "openai/resources/chat/completions";

/**
 * Featherless.ai client using OpenAI-compatible API
 * Featherless.ai provides serverless inference for 4300+ models
 */
export class FeatherlessClient {
  private client: OpenAI;
  private model: string;


  constructor(apiKey?: string, model: string = "Qwen/Qwen2.5-72B-Instruct") {
    const key = apiKey || process.env.FEATHERLESS_API_KEY;
    if (!key) {
      throw new Error("FEATHERLESS_API_KEY not set. Get your key from https://featherless.ai");
    }

    this.model = model
    
    this.client = new OpenAI({
      apiKey: key,
      baseURL: "https://api.featherless.ai/v1",
    });
  }

  /**
   * Get OpenAI client for direct use
   */
  getClient(): OpenAI {
    return this.client;
  }

  /**
   * Get model name
   */
  getModel(): string {
    return this.model;
  }

  /**
   * Sanitize messages to remove special tokens that break some models
   */
  private sanitizeMessages(messages: any[]): any[] {
    return messages.map(msg => {
      if (msg.content && typeof msg.content === 'string') {
        // Remove special tokens that some models output
        let sanitized = msg.content
          .replace(/<\|end\|>/g, '')
          .replace(/<\|start\|>/g, '')
          .replace(/<\|channel\|>/g, '')
          .replace(/<\|assistant\|>/g, '')
          .replace(/<\|user\|>/g, '')
          .replace(/<\|system\|>/g, '')
          .replace(/analysis/g, '')
          .replace(/commentary/g, '')
          .trim();
        
        // If content is empty after sanitization, remove it
        if (!sanitized) {
          return { ...msg, content: null };
        }
        
        return { ...msg, content: sanitized };
      }
      return msg;
    }).filter(msg => {
      // Remove messages with empty or null content (unless they have tool_calls)
      if (msg.role === 'assistant' && !msg.content && !msg.tool_calls) {
        return false;
      }
      return true;
    });
  }

  /**
   * Create chat completion with function calling
   */
  async createChatCompletion(
    messages: any[],
    tools?: ChatCompletionTool[],
    toolChoice: "auto" | "none" | "required" = "auto"
  ) {
    // Sanitize messages to remove special tokens
    const sanitizedMessages = this.sanitizeMessages(messages);
    
    const request: any = {
      model: this.model,
      messages: sanitizedMessages,
      temperature: 0.1,        // Lower temperature for more reliable tool use
      top_p: 0.9,
      frequency_penalty: 0.0,
      presence_penalty: 0.0,
      max_tokens: 2000,
    };

    if (tools && tools.length > 0) {
      request.tools = tools;
      request.tool_choice = toolChoice;
    }

    console.log(`[Featherless] Request: model=${this.model}, tools=${tools?.length || 0}, tool_choice=${toolChoice}`);
    
    try {
      const response = await this.client.chat.completions.create(request);
      console.log(`[Featherless] Response: tool_calls=${response.choices[0]?.message?.tool_calls?.length || 0}`);
      
      // Sanitize response content too
      if (response.choices[0]?.message?.content) {
        response.choices[0].message.content = this.sanitizeMessages([response.choices[0].message])[0].content;
      }
      
      return response;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`[Featherless] Error:`, errorMessage);
      
      // If the model doesn't support function calling well, suggest switching
      if (errorMessage.includes('unexpected tokens') || errorMessage.includes('tool')) {
        console.error(`[Featherless] ⚠️  Model ${this.model} may not support function calling well. Consider using Qwen/Qwen2.5-72B-Instruct instead.`);
      }
      
      throw error;
    }
  }

  /**
   * Create chat completion with a specific model (for report generation)
   * Uses Kimi-K2-Thinking for final report generation with JSON output
   */
  async createReportCompletion(
    messages: any[],
    model: string = "moonshotai/Kimi-K2-Thinking" 
  ) {
    // Use the same client instance
    const apiKey = process.env.FEATHERLESS_API_KEY;
    if (!apiKey) {
      throw new Error("FEATHERLESS_API_KEY not set");
    }

    // Sanitize messages
    const sanitizedMessages = this.sanitizeMessages(messages);
    
    const request: any = {
      model: model,
      messages: sanitizedMessages,
      temperature: 0.3,
      top_p: 0.9,
      max_tokens: 4000,
      response_format: { type: "json_object" }, // Enforce JSON output at model level
    };

    console.log(`[Featherless] Report Request: model=${model}, response_format=json_object`);
    
    try {
      const response = await this.client.chat.completions.create(request);
      console.log(`[Featherless] Report Response received`);
      
      // Parse and validate JSON
      const content = response.choices[0]?.message?.content || "{}";
      try {
        JSON.parse(content); // Validate it's valid JSON
        return response;
      } catch (e) {
        console.error(`[Featherless] ⚠️  Response is not valid JSON, attempting to extract JSON...`);
        // Try to extract JSON from markdown code blocks
        const jsonMatch = content.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/);
        if (jsonMatch) {
          response.choices[0].message.content = jsonMatch[1];
          return response;
        }
        throw new Error("Response is not valid JSON");
      }
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`[Featherless] Report Error:`, errorMessage);
      throw error;
    }
  }
}
