/**
 * @jest-environment node
 */
import { createSseParser, createUtf8Decoder } from '@/services/ai/sse';

function collect(chunks: string[]): string[] {
  const out: string[] = [];
  const p = createSseParser((d) => out.push(d));
  for (const c of chunks) p.push(c);
  p.end();
  return out;
}

describe('SSE parser', () => {
  it('parses complete events', () => {
    expect(collect(['data: {"type":"delta","text":"a"}\n\ndata: {"type":"done"}\n\n'])).toEqual([
      '{"type":"delta","text":"a"}',
      '{"type":"done"}',
    ]);
  });

  it('handles events split at every possible point', () => {
    const stream = 'data: {"t":"hello"}\r\n\r\n: ping\n\ndata: second\n\n';
    for (let i = 1; i < stream.length; i++) {
      expect(collect([stream.slice(0, i), stream.slice(i)])).toEqual(['{"t":"hello"}', 'second']);
    }
  });

  it('ignores comments and other fields, joins multi-line data', () => {
    expect(collect([': ping\n\nevent: x\nid: 1\ndata: a\ndata: b\n\n'])).toEqual(['a\nb']);
  });

  it('flushes a final event without a trailing blank line', () => {
    expect(collect(['data: last'])).toEqual(['last']);
  });
});

describe('UTF-8 decoder', () => {
  it('keeps multi-byte characters split across chunks', () => {
    const bytes = new TextEncoder().encode('∫ e^{-st} — ok 😀');
    for (let i = 1; i < bytes.length; i++) {
      const d = createUtf8Decoder();
      expect(d.decode(bytes.slice(0, i)) + d.decode(bytes.slice(i)) + d.flush()).toBe('∫ e^{-st} — ok 😀');
    }
  });
});
