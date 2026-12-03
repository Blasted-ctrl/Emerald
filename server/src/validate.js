// Validation of the JSON bodies the Emerald app sends to /v1/chat and /v1/json.
// Every failure throws a ValidationError whose message is safe to return to the
// client (it never echoes prompt text or image data).

export const MODEL_KEYS = /** @type {const} */ (['standard', 'fast', 'best']);
export const REASONING_EFFORTS = /** @type {const} */ (['low', 'medium', 'high']);
export const ROUTE_PROVIDERS = /** @type {const} */ (['auto', 'openai', 'anthropic', 'gemini', 'openrouter', 'ollama']);
export const TASKS = /** @type {const} */ (['tutor', 'grading', 'generation', 'planning']);
export const PRIVACY = /** @type {const} */ (['any', 'local-only']);

export const LIMITS = Object.freeze({
  instructionsMaxChars: 20_000,
  minMessages: 1,
  maxMessages: 100,
  maxPartsPerMessage: 50,
  maxImages: 20,
  schemaNameMaxChars: 64,
  modelIdMaxChars: 200,
});

/**
 * @typedef {'standard' | 'fast' | 'best'} ModelKey
 * @typedef {'low' | 'medium' | 'high'} ReasoningEffort
 * @typedef {{ type: 'text', text: string } | { type: 'image', dataUrl: string }} ContentPart
 * @typedef {{ role: 'user' | 'assistant', content: ContentPart[] }} ChatMessage
 * @typedef {'tutor' | 'grading' | 'generation' | 'planning'} TaskKind
 * @typedef {{ provider: string, model?: string, privacy: 'any' | 'local-only' }} RoutePrefs
 * @typedef {{
 *   model: ModelKey,
 *   instructions: string | undefined,
 *   messages: ChatMessage[],
 *   reasoning: ReasoningEffort | undefined,
 *   route?: RoutePrefs,
 *   task?: TaskKind,
 * }} ChatRequest
 * @typedef {ChatRequest & { schema: { name: string, schema: Record<string, unknown> } }} JsonRequest
 */

export class ValidationError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const DATA_URL_PREFIX = /^data:image\/(png|jpeg|jpg|webp);base64,/i;
const BASE64_BODY = /^[A-Za-z0-9+/]+={0,2}$/;
const SCHEMA_NAME = /^[A-Za-z0-9_-]+$/;
const MODEL_ID = /^[A-Za-z0-9._:/@+-]+$/;

/**
 * Validates the optional routing preferences:
 * `{ provider?: 'auto' | id, model?: string, privacy?: 'any' | 'local-only' }`.
 * @param {unknown} value
 * @returns {RoutePrefs}
 */
function validateRoute(value) {
  if (!isPlainObject(value)) {
    throw new ValidationError('route must be an object like { "provider": "auto", "privacy": "any" }');
  }
  const { provider, model, privacy } = value;
  if (provider !== undefined && provider !== null) {
    if (typeof provider !== 'string' || !(/** @type {readonly string[]} */ (ROUTE_PROVIDERS)).includes(provider)) {
      throw new ValidationError(`route.provider must be one of: ${ROUTE_PROVIDERS.join(', ')}`);
    }
  }
  if (model !== undefined && model !== null && model !== '') {
    if (typeof model !== 'string' || model.length > LIMITS.modelIdMaxChars || !MODEL_ID.test(model)) {
      throw new ValidationError('route.model must be a model id (letters, digits and . _ : / @ + -)');
    }
  }
  if (privacy !== undefined && privacy !== null) {
    if (typeof privacy !== 'string' || !(/** @type {readonly string[]} */ (PRIVACY)).includes(privacy)) {
      throw new ValidationError(`route.privacy must be one of: ${PRIVACY.join(', ')}`);
    }
  }
  /** @type {RoutePrefs} */
  const clean = {
    provider: typeof provider === 'string' ? provider : 'auto',
    privacy: privacy === 'local-only' ? 'local-only' : 'any',
  };
  if (typeof model === 'string' && model !== '') clean.model = model;
  return clean;
}

/**
 * Validates an image data URL and returns it with a normalised media type
 * (`image/jpg` is accepted and rewritten to `image/jpeg`).
 * @param {unknown} value
 * @param {string} where
 */
function validateDataUrl(value, where) {
  if (typeof value !== 'string') {
    throw new ValidationError(`${where}.dataUrl must be a string`);
  }
  const prefix = DATA_URL_PREFIX.exec(value);
  if (!prefix) {
    throw new ValidationError(
      `${where}.dataUrl must be a base64 data URL starting with data:image/png, data:image/jpeg or data:image/webp`,
    );
  }
  const data = value.slice(prefix[0].length);
  if (data.length === 0 || !BASE64_BODY.test(data)) {
    throw new ValidationError(`${where}.dataUrl does not contain valid base64 image data`);
  }
  const mediaType = prefix[1].toLowerCase() === 'jpg' ? 'jpeg' : prefix[1].toLowerCase();
  return `data:image/${mediaType};base64,${data}`;
}

/**
 * @param {unknown} body
 * @returns {ChatRequest}
 */
export function validateChatRequest(body) {
  if (!isPlainObject(body)) {
    throw new ValidationError('Request body must be a JSON object');
  }

  const { model, instructions, messages, reasoning, route, task } = body;

  if (typeof model !== 'string' || !MODEL_KEYS.includes(/** @type {ModelKey} */ (model))) {
    throw new ValidationError(`model must be one of: ${MODEL_KEYS.join(', ')}`);
  }

  if (instructions !== undefined && instructions !== null) {
    if (typeof instructions !== 'string') {
      throw new ValidationError('instructions must be a string');
    }
    if (instructions.length > LIMITS.instructionsMaxChars) {
      throw new ValidationError(
        `instructions must be at most ${LIMITS.instructionsMaxChars} characters (got ${instructions.length})`,
      );
    }
  }

  if (reasoning !== undefined && reasoning !== null) {
    if (typeof reasoning !== 'string' || !REASONING_EFFORTS.includes(/** @type {ReasoningEffort} */ (reasoning))) {
      throw new ValidationError(`reasoning must be one of: ${REASONING_EFFORTS.join(', ')}`);
    }
  }

  if (!Array.isArray(messages)) {
    throw new ValidationError('messages must be an array');
  }
  if (messages.length < LIMITS.minMessages || messages.length > LIMITS.maxMessages) {
    throw new ValidationError(
      `messages must contain between ${LIMITS.minMessages} and ${LIMITS.maxMessages} items (got ${messages.length})`,
    );
  }

  let imageCount = 0;
  /** @type {ChatMessage[]} */
  const cleanMessages = messages.map((message, i) => {
    const where = `messages[${i}]`;
    if (!isPlainObject(message)) {
      throw new ValidationError(`${where} must be an object`);
    }
    const { role, content } = message;
    if (role !== 'user' && role !== 'assistant') {
      throw new ValidationError(`${where}.role must be "user" or "assistant"`);
    }
    if (!Array.isArray(content) || content.length === 0) {
      throw new ValidationError(`${where}.content must be a non-empty array`);
    }
    if (content.length > LIMITS.maxPartsPerMessage) {
      throw new ValidationError(`${where}.content must have at most ${LIMITS.maxPartsPerMessage} parts`);
    }

    /** @type {ContentPart[]} */
    const parts = content.map((part, j) => {
      const partWhere = `${where}.content[${j}]`;
      if (!isPlainObject(part)) {
        throw new ValidationError(`${partWhere} must be an object`);
      }
      if (part.type === 'text') {
        if (typeof part.text !== 'string' || part.text.length === 0) {
          throw new ValidationError(`${partWhere}.text must be a non-empty string`);
        }
        return { type: 'text', text: part.text };
      }
      if (part.type === 'image') {
        if (role !== 'user') {
          throw new ValidationError(`${partWhere}: images are only allowed in user messages`);
        }
        imageCount += 1;
        if (imageCount > LIMITS.maxImages) {
          throw new ValidationError(`At most ${LIMITS.maxImages} images are allowed per request`);
        }
        return { type: 'image', dataUrl: validateDataUrl(part.dataUrl, partWhere) };
      }
      throw new ValidationError(`${partWhere}.type must be "text" or "image"`);
    });

    return { role, content: parts };
  });

  if (cleanMessages[cleanMessages.length - 1].role !== 'user') {
    throw new ValidationError('The last message must have role "user"');
  }

  if (task !== undefined && task !== null) {
    if (typeof task !== 'string' || !(/** @type {readonly string[]} */ (TASKS)).includes(task)) {
      throw new ValidationError(`task must be one of: ${TASKS.join(', ')}`);
    }
  }

  /** @type {ChatRequest} */
  const result = {
    model: /** @type {ModelKey} */ (model),
    instructions: typeof instructions === 'string' && instructions.length > 0 ? instructions : undefined,
    messages: cleanMessages,
    reasoning: typeof reasoning === 'string' ? /** @type {ReasoningEffort} */ (reasoning) : undefined,
  };
  // Optional fields are only present when sent, so older clients see no change.
  if (route !== undefined && route !== null) result.route = validateRoute(route);
  if (typeof task === 'string') result.task = /** @type {TaskKind} */ (task);
  return result;
}

/**
 * @param {unknown} body
 * @returns {JsonRequest}
 */
export function validateJsonRequest(body) {
  const chat = validateChatRequest(body);
  const schema = /** @type {Record<string, unknown>} */ (body).schema;

  if (!isPlainObject(schema)) {
    throw new ValidationError('schema must be an object like { "name": "...", "schema": { ... } }');
  }
  const { name, schema: jsonSchema } = schema;
  if (typeof name !== 'string' || name.length === 0 || name.length > LIMITS.schemaNameMaxChars || !SCHEMA_NAME.test(name)) {
    throw new ValidationError(
      `schema.name must be 1-${LIMITS.schemaNameMaxChars} characters of letters, digits, underscores or dashes`,
    );
  }
  if (!isPlainObject(jsonSchema)) {
    throw new ValidationError('schema.schema must be a JSON Schema object');
  }

  return { ...chat, schema: { name, schema: jsonSchema } };
}

export const EMBED_LIMITS = Object.freeze({
  maxTexts: 96,
  maxTextChars: 8_000,
  maxTotalChars: 400_000,
});

/**
 * Validates POST /v1/embed: `{ texts: string[], route?: {...} }`.
 * @param {unknown} body
 * @returns {{ texts: string[], route?: RoutePrefs }}
 */
export function validateEmbedRequest(body) {
  if (!isPlainObject(body)) throw new ValidationError('Request body must be a JSON object');
  const { texts, route } = body;
  if (!Array.isArray(texts) || texts.length === 0) throw new ValidationError('texts must be a non-empty array of strings');
  if (texts.length > EMBED_LIMITS.maxTexts) throw new ValidationError(`texts may contain at most ${EMBED_LIMITS.maxTexts} items`);
  let total = 0;
  texts.forEach((t, i) => {
    if (typeof t !== 'string' || t.trim().length === 0) throw new ValidationError(`texts[${i}] must be a non-empty string`);
    if (t.length > EMBED_LIMITS.maxTextChars) throw new ValidationError(`texts[${i}] is longer than ${EMBED_LIMITS.maxTextChars} characters`);
    total += t.length;
  });
  if (total > EMBED_LIMITS.maxTotalChars) throw new ValidationError(`texts are longer than ${EMBED_LIMITS.maxTotalChars} characters in total`);
  /** @type {{ texts: string[], route?: RoutePrefs }} */
  const result = { texts: /** @type {string[]} */ (texts) };
  if (route !== undefined && route !== null) result.route = validateRoute(route);
  return result;
}
