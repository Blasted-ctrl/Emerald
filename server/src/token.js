// Prints a new random access token for EMERALD_ACCESS_TOKEN.
// Usage: npm run token
import { randomBytes } from 'node:crypto';

console.log(randomBytes(32).toString('base64url'));
