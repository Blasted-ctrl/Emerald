// The provider registry: which adapters exist, how their settings are read
// from the environment and how they are instantiated.

import * as anthropic from './anthropic.js';
import * as gemini from './gemini.js';
import * as ollama from './ollama.js';
import * as openai from './openai.js';
import * as openrouter from './openrouter.js';

/** @typedef {import('./shared.js').Provider} Provider */

/** Every provider id, in the default preference order. */
export const PROVIDER_IDS = /** @type {const} */ (['openai', 'anthropic', 'gemini', 'openrouter', 'ollama']);

/** @typedef {(typeof PROVIDER_IDS)[number]} ProviderId */

/**
 * Settings for the providers other than OpenAI (whose settings stay in the
 * top-level config for compatibility).
 * @typedef {{
 *   openai?: { extra?: string[], maxContext?: number, embeddingModel?: string },
 *   anthropic?: import('./anthropic.js').AnthropicSettings,
 *   gemini?: import('./gemini.js').GeminiSettings,
 *   openrouter?: import('./openrouter.js').OpenRouterSettings,
 *   ollama?: import('./ollama.js').OllamaSettings,
 * }} ProviderSettings
 */

/**
 * Reads every provider's settings from the environment (keys stay in memory
 * only and are never returned by any endpoint).
 * @param {Record<string, string | undefined>} env
 * @returns {ProviderSettings}
 */
export function readProviderSettings(env) {
  const o = openai.readSettings(env);
  return {
    openai: { extra: o.extra, maxContext: o.maxContext, embeddingModel: o.embeddingModel },
    anthropic: anthropic.readSettings(env),
    gemini: gemini.readSettings(env),
    openrouter: openrouter.readSettings(env),
    ollama: ollama.readSettings(env),
  };
}

/**
 * Parses a comma-separated provider order such as "anthropic,openai". Unknown
 * ids are an error; providers left out keep their default relative order at
 * the end.
 * @param {string} text
 * @param {string} name the env variable, for the error message
 * @returns {ProviderId[] | undefined}
 */
export function parseOrder(text, name) {
  const ids = text
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (ids.length === 0) return undefined;
  for (const id of ids) {
    if (!(/** @type {readonly string[]} */ (PROVIDER_IDS)).includes(id)) {
      throw new Error(`${name} contains "${id}"; use any of: ${PROVIDER_IDS.join(', ')}`);
    }
  }
  const listed = /** @type {ProviderId[]} */ ([...new Set(ids)]);
  return [...listed, ...PROVIDER_IDS.filter((id) => !listed.includes(id))];
}

/**
 * Instantiates every provider (configured or not) in `order`.
 * @param {{
 *   openai: import('./openai.js').OpenAISettings,
 *   settings: ProviderSettings,
 *   order: readonly string[],
 *   fetch?: typeof fetch,
 * }} options
 * @returns {Provider[]}
 */
export function createProviders({ openai: openaiSettings, settings, order, fetch: fetchImpl }) {
  const deps = { fetch: fetchImpl };
  const empty = { standard: '', fast: '', best: '' };
  /** @type {Record<string, Provider>} */
  const all = {
    openai: openai.createOpenAIProvider({ ...openaiSettings, ...settings.openai }, deps),
    anthropic: anthropic.createAnthropicProvider(settings.anthropic ?? { apiKey: '', baseUrl: '', tiers: anthropic.DEFAULT_MODELS }, deps),
    gemini: gemini.createGeminiProvider(settings.gemini ?? { apiKey: '', baseUrl: '', tiers: gemini.DEFAULT_MODELS }, deps),
    openrouter: openrouter.createOpenRouterProvider(
      settings.openrouter ?? { apiKey: '', baseUrl: '', tiers: openrouter.DEFAULT_MODELS },
      deps,
    ),
    ollama: ollama.createOllamaProvider(settings.ollama ?? { baseUrl: '', tiers: empty }, deps),
  };
  const ids = [...new Set([...order, ...PROVIDER_IDS])];
  return ids.map((id) => all[id]).filter(Boolean);
}
