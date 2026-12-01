/**
 * Incremental parser for the server's `text/event-stream` responses. Chunks
 * can split anywhere (inside a line, between CR and LF); only `data:` lines
 * are used, comments (`: ping`) and other fields are ignored.
 */
export function createSseParser(onData: (data: string) => void) {
  let buffer = '';
  let dataLines: string[] = [];

  const dispatch = () => {
    if (dataLines.length) onData(dataLines.join('\n'));
    dataLines = [];
  };

  const line = (raw: string) => {
    if (raw === '') {
      dispatch();
      return;
    }
    if (raw.startsWith(':')) return;
    const colon = raw.indexOf(':');
    const field = colon === -1 ? raw : raw.slice(0, colon);
    let value = colon === -1 ? '' : raw.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') dataLines.push(value);
  };

  return {
    push(text: string) {
      buffer += text;
      let start = 0;
      for (let i = 0; i < buffer.length; i++) {
        const ch = buffer[i];
        if (ch === '\n' || ch === '\r') {
          // A CR at the very end may be followed by an LF in the next chunk.
          if (ch === '\r' && i === buffer.length - 1) break;
          line(buffer.slice(start, i));
          if (ch === '\r' && buffer[i + 1] === '\n') i++;
          start = i + 1;
        }
      }
      buffer = buffer.slice(start);
    },
    end() {
      if (buffer) line(buffer.replace(/\r$/, ''));
      buffer = '';
      dispatch();
    },
  };
}

/** UTF-8 decoding that keeps multi-byte characters split across chunks intact. */
export function createUtf8Decoder() {
  if (typeof TextDecoder !== 'undefined') {
    const decoder = new TextDecoder('utf-8');
    return {
      decode: (bytes: Uint8Array) => decoder.decode(bytes, { stream: true }),
      flush: () => decoder.decode(),
    };
  }
  // Minimal fallback for runtimes without TextDecoder.
  let pending: number[] = [];
  const decode = (bytes: Uint8Array) => {
    const all = pending.concat(Array.from(bytes));
    let end = all.length;
    // Hold back an incomplete trailing sequence.
    for (let back = 1; back <= 3 && back <= all.length; back++) {
      const b = all[all.length - back]!;
      if ((b & 0xc0) === 0x80) continue;
      const need = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
      if (need > back) end = all.length - back;
      break;
    }
    pending = all.slice(end);
    let out = '';
    for (let i = 0; i < end; ) {
      const b = all[i]!;
      let cp: number;
      if (b < 0x80) {
        cp = b;
        i += 1;
      } else if (b < 0xe0) {
        cp = ((b & 0x1f) << 6) | (all[i + 1]! & 0x3f);
        i += 2;
      } else if (b < 0xf0) {
        cp = ((b & 0x0f) << 12) | ((all[i + 1]! & 0x3f) << 6) | (all[i + 2]! & 0x3f);
        i += 3;
      } else {
        cp = ((b & 0x07) << 18) | ((all[i + 1]! & 0x3f) << 12) | ((all[i + 2]! & 0x3f) << 6) | (all[i + 3]! & 0x3f);
        i += 4;
      }
      out += String.fromCodePoint(cp);
    }
    return out;
  };
  return { decode, flush: () => '' };
}
