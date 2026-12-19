import { config } from '../config/app.config.js';

/** OpenAI compatible chat API: works with Groq, OpenRouter, Together, OpenAI and Ollama. */
export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ToolDefinition {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; content: string; tool_call_id: string };

export interface ChatResult {
  content: string;
  toolCalls: ToolCall[];
}

export interface ChatOptions {
  tools?: ToolDefinition[];
  temperature?: number;
  maxTokens?: number;
}

export interface LLMClient {
  readonly model: string;
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<ChatResult>;
}

export interface LLMSettings {
  provider: string;
  apiKey: string;
  baseUrl: string;
  model: string;
  timeout: number;
  mockMode?: boolean;
}

/** A model is usable when mock mode is off and it has a key, or runs locally. */
export function isModelConfigured(settings: LLMSettings = config.llm): boolean {
  if (settings.mockMode) return false;
  return settings.provider === 'ollama' || settings.apiKey.length > 0;
}

export function createLLMClient(settings: LLMSettings = config.llm): LLMClient {
  return {
    model: settings.model,
    async chat(messages, options = {}) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (settings.apiKey) headers['Authorization'] = `Bearer ${settings.apiKey}`;
      if (settings.provider === 'openrouter') {
        headers['HTTP-Referer'] = 'https://github.com/kshyatisekhar-panda/sport-feed-ai';
        headers['X-Title'] = 'SportsFeed AI';
      }

      const body: Record<string, unknown> = {
        model: settings.model,
        messages,
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxTokens ?? 1024,
      };
      if (options.tools?.length) {
        body.tools = options.tools;
        body.tool_choice = 'auto';
      }

      const response = await fetch(`${settings.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(settings.timeout),
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`LLM API error (${settings.provider}): ${response.status} ${text.slice(0, 300)}`);
      }

      const data = (await response.json()) as {
        choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[];
      };
      const message = data.choices?.[0]?.message;
      return { content: message?.content ?? '', toolCalls: message?.tool_calls ?? [] };
    },
  };
}
