// Kept for compatibility: the OpenAI adapter now lives in providers/openai.js
// and the shared stream helpers in providers/shared.js.

export {
  buildResponsesBody,
  extractOutputText,
  normalizeUsage,
  parseResponsesStream,
  postResponses,
  toResponsesInput,
} from './providers/openai.js';
export { parseSSE, readUpstreamError } from './providers/shared.js';
