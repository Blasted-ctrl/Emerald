// Choosing a provider and model for one request. `route()` is a pure
// function of the task, the user's preferences and the configured providers,
// so the rules can be tested without any network.
//
// Rules, in order (also documented in AI_PROVIDER_GUIDE.md):
//
// 1. Privacy first. With privacy "local-only" only local providers (Ollama)
//    are candidates. If none is configured the request fails with
//    `local_only_unavailable`; it never falls back to a cloud provider.
// 2. Hard capabilities. A provider is capable when it can read images (if
//    the request has any), supports structured output (for /v1/json) and its
//    context window holds the estimated request plus an output reserve.
// 3. Manual override. If the user picked a provider and it is a configured,
//    allowed (by privacy) and capable candidate, it is used. A model override
//    is used when that provider offers it; otherwise the provider's model for
//    the requested tier is used and the reason is reported.
// 4. Otherwise (Auto, or the picked provider is unavailable or incapable) the
//    first capable candidate in the preference order is used, and the reason
//    for not using the manual choice is reported. With a model override and
//    Auto, a capable provider offering that model is preferred.
// 5. If no candidate is capable the request fails with `no_capable_provider`
//    and a message naming what is missing.
//
// The preference order is EMERALD_PROVIDER_ORDER (default openai, anthropic,
// gemini, openrouter, ollama), optionally per task kind (EMERALD_ROUTE_TUTOR,
// _GRADING, _GENERATION, _PLANNING). Without a per-kind order, grading and
// planning move providers that accept a reasoning-effort setting to the front
// (stable, so the configured order decides among them).

/**
 * @typedef {'tutor' | 'grading' | 'generation' | 'planning'} TaskKind
 * @typedef {'standard' | 'fast' | 'best'} Tier
 * @typedef {'any' | 'local-only'} Privacy
 * @typedef {{
 *   needsVision: boolean,
 *   needsJson: boolean,
 *   approxTokens: number,
 *   kind: TaskKind,
 *   tier: Tier,
 * }} Task
 * @typedef {{ provider?: string, model?: string, privacy: Privacy }} Prefs
 * @typedef {{
 *   id: string,
 *   label: string,
 *   tiers: Record<Tier, string>,
 *   models: string[],
 *   capabilities: import('./providers/shared.js').Capabilities,
 * }} ProviderInfo
 * @typedef {'local_only_unavailable' | 'no_capable_provider' | 'not_configured'} RouteErrorCode
 * @typedef {{ ok: true, provider: string, label: string, model: string, how: 'manual' | 'auto' | 'fallback', reason: string | null }
 *   | { ok: false, code: RouteErrorCode, message: string }} RouteResult
 */

export const TASK_KINDS = /** @type {const} */ (['tutor', 'grading', 'generation', 'planning']);
export const PRIVACY_MODES = /** @type {const} */ (['any', 'local-only']);

/** Tokens kept free in the context window for the answer. */
export const OUTPUT_RESERVE_TOKENS = 4096;
/** Rough cost of one image in tokens (a high-detail page scan). */
export const IMAGE_TOKENS = 1600;

/**
 * Estimates the request size in tokens (about four characters per token,
 * plus a flat amount per image). Deliberately rough: it only has to keep
 * clearly oversized requests away from small context windows.
 * @param {{ instructions?: string, messages: import('./validate.js').ChatMessage[] }} req
 */
export function estimateTokens(req) {
  let chars = req.instructions?.length ?? 0;
  let images = 0;
  for (const message of req.messages) {
    for (const part of message.content) {
      if (part.type === 'text') chars += part.text.length;
      else images += 1;
    }
  }
  return Math.ceil(chars / 4) + images * IMAGE_TOKENS;
}

/**
 * Why `provider` cannot serve `task`, or null when it can.
 * @param {ProviderInfo} provider
 * @param {Task} task
 */
export function capabilityGap(provider, task) {
  const caps = provider.capabilities;
  if (task.needsVision && !caps.vision) return `${provider.label} cannot read images`;
  if (task.needsJson && !caps.structuredOutput) return `${provider.label} has no structured output`;
  const needed = task.approxTokens + OUTPUT_RESERVE_TOKENS;
  if (needed > caps.maxContext) {
    return `${provider.label}'s context window (${caps.maxContext} tokens) is too small for this request (about ${needed})`;
  }
  return null;
}

/**
 * Orders providers for one task kind (see the rules at the top).
 * @template {ProviderInfo} P
 * @param {TaskKind} kind
 * @param {P[]} providers already in the global preference order
 * @param {Partial<Record<TaskKind, readonly string[]>>} [kindOrders]
 * @returns {P[]}
 */
export function orderFor(kind, providers, kindOrders = {}) {
  const explicit = kindOrders[kind];
  if (explicit) {
    const rank = (/** @type {P} */ p) => {
      const i = explicit.indexOf(p.id);
      return i === -1 ? explicit.length : i;
    };
    return [...providers].sort((a, b) => rank(a) - rank(b));
  }
  if (kind === 'grading' || kind === 'planning') {
    return [...providers].sort((a, b) => Number(b.capabilities.reasoningControl) - Number(a.capabilities.reasoningControl));
  }
  return providers;
}

/**
 * Chooses the provider and model for a task.
 * @param {Task} task
 * @param {Prefs} prefs
 * @param {ProviderInfo[]} available configured providers, in preference order
 * @returns {RouteResult}
 */
export function route(task, prefs, available) {
  if (available.length === 0) {
    return {
      ok: false,
      code: 'not_configured',
      message: 'The server has no AI provider configured. Set OPENAI_API_KEY (or another provider) in server/.env.',
    };
  }

  const localOnly = prefs.privacy === 'local-only';
  const pool = localOnly ? available.filter((p) => p.capabilities.local) : available;
  if (pool.length === 0) {
    return {
      ok: false,
      code: 'local_only_unavailable',
      message:
        'Local only is on, but the server has no local model configured (set OLLAMA_BASE_URL). Nothing was sent to a cloud provider.',
    };
  }

  const wanted = prefs.provider && prefs.provider !== 'auto' ? prefs.provider : null;
  /** @type {string | null} */
  let reason = null;

  if (wanted) {
    const picked = available.find((p) => p.id === wanted);
    if (!picked) {
      reason = `${wanted} is not configured on the server`;
    } else if (!pool.includes(picked)) {
      reason = `Local only is on, so ${picked.label} (cloud) was not used`;
    } else {
      const gap = capabilityGap(picked, task);
      if (!gap) {
        if (prefs.model && picked.models.includes(prefs.model)) {
          return { ok: true, provider: picked.id, label: picked.label, model: prefs.model, how: 'manual', reason: null };
        }
        return {
          ok: true,
          provider: picked.id,
          label: picked.label,
          model: picked.tiers[task.tier],
          how: 'manual',
          reason: prefs.model ? `${picked.label} does not offer ${prefs.model}` : null,
        };
      }
      reason = gap;
    }
  }

  const capable = pool.filter((p) => capabilityGap(p, task) === null);
  if (capable.length === 0) {
    const gaps = pool.map((p) => capabilityGap(p, task)).filter(Boolean);
    const prefix = localOnly ? 'Local only is on and no local model can handle this request' : 'No configured provider can handle this request';
    return { ok: false, code: 'no_capable_provider', message: `${prefix}: ${gaps.join('; ')}.` };
  }

  // Auto with a model override: prefer a capable provider that offers it.
  if (!wanted && prefs.model) {
    const offering = capable.find((p) => p.models.includes(/** @type {string} */ (prefs.model)));
    if (offering) {
      return { ok: true, provider: offering.id, label: offering.label, model: /** @type {string} */ (prefs.model), how: 'auto', reason: null };
    }
    reason = `no capable provider offers ${prefs.model}`;
  }

  const chosen = capable[0];
  return {
    ok: true,
    provider: chosen.id,
    label: chosen.label,
    model: chosen.tiers[task.tier],
    how: wanted ? 'fallback' : 'auto',
    reason,
  };
}

/**
 * Chooses the provider for an embedding request (source search). Same
 * privacy rule as route(): with "local-only" only local providers are
 * candidates and there is never a cloud fallback. A provider qualifies when
 * it has an embedding model configured. A manual provider choice is used when
 * it qualifies; otherwise the first qualifying provider in preference order.
 * The app sends the provider that made its stored vectors, so queries are
 * embedded by the same model whenever that provider is still available.
 * @param {Prefs} prefs
 * @param {(ProviderInfo & { embeddingModel?: string | null })[]} available configured providers, in preference order
 * @returns {{ ok: true, provider: string, label: string, model: string, how: 'manual' | 'auto' | 'fallback', reason: string | null }
 *   | { ok: false, code: RouteErrorCode, message: string }}
 */
export function routeEmbedding(prefs, available) {
  if (available.length === 0) {
    return { ok: false, code: 'not_configured', message: 'The server has no AI provider configured.' };
  }
  const localOnly = prefs.privacy === 'local-only';
  const pool = localOnly ? available.filter((p) => p.capabilities.local) : available;
  const capable = pool.filter((p) => p.capabilities.embeddings && p.embeddingModel);
  if (capable.length === 0) {
    if (localOnly) {
      return {
        ok: false,
        code: 'local_only_unavailable',
        message:
          'Local only is on, but no local embedding model is configured (set OLLAMA_EMBEDDING_MODEL). Nothing was sent to a cloud provider.',
      };
    }
    return {
      ok: false,
      code: 'no_capable_provider',
      message: 'No configured provider offers embeddings (OpenAI, Gemini, or Ollama with OLLAMA_EMBEDDING_MODEL).',
    };
  }
  const wanted = prefs.provider && prefs.provider !== 'auto' ? prefs.provider : null;
  const picked = wanted ? capable.find((p) => p.id === wanted) : undefined;
  if (picked) {
    return { ok: true, provider: picked.id, label: picked.label, model: /** @type {string} */ (picked.embeddingModel), how: 'manual', reason: null };
  }
  const chosen = capable[0];
  return {
    ok: true,
    provider: chosen.id,
    label: chosen.label,
    model: /** @type {string} */ (chosen.embeddingModel),
    how: wanted ? 'fallback' : 'auto',
    reason: wanted ? `${wanted} cannot make embeddings here` : null,
  };
}
