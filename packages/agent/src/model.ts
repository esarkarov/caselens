import { createAnthropic } from '@ai-sdk/anthropic';
import type { LanguageModel } from 'ai';

export const AGENT_PROVIDERS = ['anthropic'] as const;
export type AgentProvider = (typeof AGENT_PROVIDERS)[number];
export type AgentLanguageModel = Exclude<LanguageModel, string>;

export interface LanguageModelConfig {
  readonly provider: AgentProvider;
  readonly model: string;
  readonly apiKey: string;
  readonly baseUrl?: string;
}

export interface ConfiguredModel {
  readonly model: AgentLanguageModel;
  readonly name: string;
}

const FACTORIES: Readonly<Record<AgentProvider, (config: LanguageModelConfig) => ConfiguredModel>> =
  {
    anthropic: (config) => {
      const provider = createAnthropic({
        apiKey: config.apiKey,
        ...(config.baseUrl === undefined ? {} : { baseURL: config.baseUrl }),
      });
      return { model: provider(config.model), name: `anthropic:${config.model}` };
    },
  };

export function createLanguageModel(config: LanguageModelConfig): ConfiguredModel {
  return FACTORIES[config.provider](config);
}
