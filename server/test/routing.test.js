// The pure routing rules: capability filters, manual override, preference
// order and the privacy guarantee that "local-only" never reaches the cloud.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { OUTPUT_RESERVE_TOKENS, estimateTokens, orderFor, route } from '../src/routing.js';

/** @param {string} id @param {Partial<import('../src/providers/shared.js').Capabilities>} caps @param {string[]} [extra] */
function provider(id, caps = {}, extra = []) {
  const tiers = { standard: `${id}-s`, fast: `${id}-f`, best: `${id}-b` };
  return {
    id,
    label: id,
    tiers,
    models: [tiers.fast, tiers.standard, tiers.best, ...extra],
    capabilities: {
      vision: true,
      structuredOutput: true,
      maxContext: 200_000,
      local: false,
      streaming: true,
      reasoningControl: true,
      cost: /** @type {const} */ ('paid'),
      ...caps,
    },
  };
}

const openai = provider('openai', {}, ['gpt-extra']);
const anthropic = provider('anthropic');
const gemini = provider('gemini', { reasoningControl: false, maxContext: 1_000_000 });
const ollama = provider('ollama', { local: true, vision: false, maxContext: 8192, reasoningControl: false, cost: 'free' });
const ollamaVision = provider('ollama', { local: true, vision: true, maxContext: 8192, cost: 'free' });

/** @param {Partial<import('../src/routing.js').Task>} overrides */
const task = (overrides = {}) => ({ needsVision: false, needsJson: false, approxTokens: 500, kind: /** @type {const} */ ('tutor'), tier: /** @type {const} */ ('standard'), ...overrides });
const any = { provider: 'auto', privacy: /** @type {const} */ ('any') };
const localOnly = { provider: 'auto', privacy: /** @type {const} */ ('local-only') };

describe('route: auto', () => {
  test('picks the first capable provider in preference order, with the tier model', () => {
    assert.deepEqual(route(task({ tier: 'fast' }), any, [anthropic, openai]), {
      ok: true, provider: 'anthropic', label: 'anthropic', model: 'anthropic-f', how: 'auto', reason: null,
    });
  });

  test('vision requests skip providers that cannot read images', () => {
    const r = route(task({ needsVision: true }), any, [ollama, openai]);
    assert.equal(r.ok && r.provider, 'openai');
  });

  test('large requests skip small context windows', () => {
    const r = route(task({ approxTokens: 300_000 }), any, [ollama, openai, gemini]);
    assert.equal(r.ok && r.provider, 'gemini');
  });

  test('JSON requests skip providers without structured output', () => {
    const noJson = provider('x', { structuredOutput: false });
    const r = route(task({ needsJson: true }), any, [noJson, anthropic]);
    assert.equal(r.ok && r.provider, 'anthropic');
  });

  test('nothing configured -> not_configured', () => {
    const r = route(task(), any, []);
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.code, 'not_configured');
  });

  test('no capable provider -> no_capable_provider naming what is missing', () => {
    const r = route(task({ needsVision: true }), any, [ollama]);
    assert.equal(!r.ok && r.code, 'no_capable_provider');
    assert.match(!r.ok ? r.message : '', /ollama cannot read images/);
  });

  test('auto with a model override prefers a capable provider offering it', () => {
    const r = route(task(), { ...any, model: 'gpt-extra' }, [anthropic, openai]);
    assert.deepEqual(r, { ok: true, provider: 'openai', label: 'openai', model: 'gpt-extra', how: 'auto', reason: null });
    const unknown = route(task(), { ...any, model: 'nope' }, [anthropic, openai]);
    assert.equal(unknown.ok && unknown.provider, 'anthropic');
    assert.match((unknown.ok && unknown.reason) || '', /no capable provider offers nope/);
  });
});

describe('route: manual override', () => {
  test('wins when configured and capable', () => {
    const r = route(task({ tier: 'best' }), { ...any, provider: 'gemini' }, [openai, anthropic, gemini]);
    assert.deepEqual(r, { ok: true, provider: 'gemini', label: 'gemini', model: 'gemini-b', how: 'manual', reason: null });
  });

  test('uses the model override when the provider offers it, else the tier model with a note', () => {
    const r = route(task(), { ...any, provider: 'openai', model: 'gpt-extra' }, [anthropic, openai]);
    assert.equal(r.ok && r.model, 'gpt-extra');
    const other = route(task(), { ...any, provider: 'openai', model: 'claude-x' }, [anthropic, openai]);
    assert.equal(other.ok && other.model, 'openai-s');
    assert.match((other.ok && other.reason) || '', /does not offer claude-x/);
  });

  test('falls back (with a reason) when the pick cannot handle the task', () => {
    const r = route(task({ needsVision: true }), { ...any, provider: 'ollama' }, [ollama, anthropic]);
    assert.equal(r.ok && r.provider, 'anthropic');
    assert.equal(r.ok && r.how, 'fallback');
    assert.match((r.ok && r.reason) || '', /cannot read images/);
  });

  test('falls back when the pick is not configured', () => {
    const r = route(task(), { ...any, provider: 'openrouter' }, [openai]);
    assert.equal(r.ok && r.provider, 'openai');
    assert.match((r.ok && r.reason) || '', /openrouter is not configured/);
  });
});

describe('route: local-only privacy', () => {
  test('uses the local provider even when cloud providers come first', () => {
    const r = route(task(), localOnly, [openai, anthropic, ollama]);
    assert.equal(r.ok && r.provider, 'ollama');
  });

  test('never falls back to a cloud provider when no local provider exists', () => {
    const r = route(task(), localOnly, [openai, anthropic, gemini]);
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.code, 'local_only_unavailable');
    assert.match(!r.ok ? r.message : '', /Nothing was sent to a cloud provider/);
  });

  test('never falls back to the cloud when the local model is incapable', () => {
    for (const t of [task({ needsVision: true }), task({ approxTokens: 50_000 })]) {
      const r = route(t, localOnly, [openai, ollama]);
      assert.equal(r.ok, false);
      assert.equal(!r.ok && r.code, 'no_capable_provider');
      assert.match(!r.ok ? r.message : '', /Local only is on/);
    }
  });

  test('a manual cloud pick is not used under local-only', () => {
    const r = route(task(), { provider: 'openai', privacy: 'local-only' }, [openai, ollama]);
    assert.equal(r.ok && r.provider, 'ollama');
    assert.match((r.ok && r.reason) || '', /Local only is on, so openai \(cloud\) was not used/);
    const none = route(task(), { provider: 'openai', privacy: 'local-only' }, [openai]);
    assert.equal(none.ok, false);
  });

  test('a manual cloud pick with a cloud-only model override still stays local', () => {
    const r = route(task(), { provider: 'openai', model: 'gpt-extra', privacy: 'local-only' }, [openai, ollamaVision]);
    assert.equal(r.ok && r.provider, 'ollama');
    assert.notEqual(r.ok && r.model, 'gpt-extra');
  });

  test('exhaustively: no combination of task and prefs routes local-only to the cloud', () => {
    const pools = [[openai], [openai, ollama], [ollama, gemini], [anthropic, ollamaVision, openai]];
    const picks = ['auto', 'openai', 'anthropic', 'gemini', 'ollama', 'openrouter'];
    for (const pool of pools) {
      for (const pick of picks) {
        for (const needsVision of [false, true]) {
          for (const approxTokens of [10, 50_000]) {
            for (const model of [undefined, 'gpt-extra', 'ollama-s']) {
              const r = route(task({ needsVision, approxTokens }), { provider: pick, privacy: 'local-only', model }, pool);
              if (r.ok) assert.equal(r.provider, 'ollama', JSON.stringify({ pick, needsVision, approxTokens, model }));
            }
          }
        }
      }
    }
  });
});

describe('orderFor', () => {
  test('per-kind order wins; grading/planning prefer reasoning control otherwise', () => {
    const pool = [gemini, ollama, openai];
    assert.deepEqual(orderFor('tutor', pool).map((p) => p.id), ['gemini', 'ollama', 'openai']);
    assert.deepEqual(orderFor('grading', pool).map((p) => p.id), ['openai', 'gemini', 'ollama']);
    assert.deepEqual(orderFor('grading', pool, { grading: ['gemini', 'openai'] }).map((p) => p.id), ['gemini', 'openai', 'ollama']);
  });
});

describe('estimateTokens', () => {
  test('about four characters per token plus a flat amount per image', () => {
    const n = estimateTokens({
      instructions: 'x'.repeat(400),
      messages: [{ role: 'user', content: [{ type: 'text', text: 'y'.repeat(400) }, { type: 'image', dataUrl: 'data:image/png;base64,AA' }] }],
    });
    assert.equal(n, 200 + 1600);
    assert.ok(OUTPUT_RESERVE_TOKENS > 0);
  });
});
