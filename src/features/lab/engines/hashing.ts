/**
 * Hash table with h(k) = k mod m and three collision schemes: separate
 * chaining, linear probing and quadratic probing. Open addressing deletes
 * with tombstones. Every probe is recorded as a frame, so a player can show
 * the probe sequence one slot at a time.
 */

export type HashSchemeKind = 'chaining' | 'linear' | 'quadratic';
export type HashOpKind = 'insert' | 'search' | 'delete';
export type HashOp = { op: HashOpKind; key: number };

export type Slot = { state: 'empty' } | { state: 'key'; key: number } | { state: 'tombstone' };

/** Open addressing uses `slots`; chaining uses `chains` (one list per slot). */
export type HashSnapshot = { slots: readonly Slot[]; chains: readonly (readonly number[])[] };

export type HashOutcome = 'inserted' | 'duplicate' | 'full' | 'found' | 'not-found' | 'deleted';

export type HashOpResult = {
  op: HashOpKind;
  key: number;
  /** k mod m. */
  home: number;
  /** Slots examined in order (chaining: the home slot once per list entry compared). */
  probes: number[];
  /** Insert only: the home slot already held a key (or a non-empty list). */
  collision: boolean;
  outcome: HashOutcome;
  /** Slot where the key was put, found or deleted. */
  slot: number | null;
  note: string;
};

export type HashFrame = {
  snapshot: HashSnapshot;
  /** Operation this frame belongs to; -1 for the empty table. */
  opIndex: number;
  /** Slots probed so far in this operation, in order. */
  probes: number[];
  /** Chaining: index in the home list being compared, or -1. */
  entry: number;
  /** Slot the operation settled on, shown when the operation completes. */
  result: number | null;
  /** True on the frame that completes the operation. */
  done: boolean;
  note: string;
};

export type HashTrace = {
  results: HashOpResult[];
  frames: HashFrame[];
  final: HashSnapshot;
  /** Insertions whose home slot was taken. */
  collisions: number;
  totalProbes: number;
  /** Live keys / m at the end. */
  loadFactor: number;
};

export const SCHEME_LABELS: Record<HashSchemeKind, string> = {
  chaining: 'Chaining',
  linear: 'Linear probing',
  quadratic: 'Quadratic probing',
};

export const hashOf = (key: number, size: number) => ((key % size) + size) % size;

/** i-th slot tried for a key with home slot h. */
export function probeSlot(scheme: Exclude<HashSchemeKind, 'chaining'>, h: number, i: number, size: number): number {
  return (h + (scheme === 'linear' ? i : i * i)) % size;
}

export function runHash(size: number, scheme: HashSchemeKind, ops: readonly HashOp[]): HashTrace {
  if (!Number.isInteger(size) || size < 1) throw new Error('Size must be a positive integer');
  let slots: Slot[] = Array.from({ length: size }, () => ({ state: 'empty' }) as Slot);
  let chains: number[][] = Array.from({ length: size }, () => []);
  const frames: HashFrame[] = [];
  const results: HashOpResult[] = [];
  const snapshot = (): HashSnapshot => ({ slots, chains });
  frames.push({ snapshot: snapshot(), opIndex: -1, probes: [], entry: -1, result: null, done: false, note: `Empty table with ${size} slots` });

  ops.forEach(({ op, key }, opIndex) => {
    const home = hashOf(key, size);
    const probes: number[] = [];
    const frame = (note: string, entry = -1, result: number | null = null, done = false) =>
      frames.push({ snapshot: snapshot(), opIndex, probes: probes.slice(), entry, result, done, note });
    let collision = false;
    let outcome: HashOutcome;
    let slot: number | null = null;
    let note: string;

    if (scheme === 'chaining') {
      const list = chains[home]!;
      collision = op === 'insert' && list.length > 0;
      let at = -1;
      for (let j = 0; j < list.length; j++) {
        probes.push(home);
        frame(`Compare ${key} with ${list[j]} in list ${home}`, j);
        if (list[j] === key) {
          at = j;
          break;
        }
      }
      if (op === 'insert') {
        if (at >= 0) {
          outcome = 'duplicate';
          slot = home;
          note = `${key} is already in list ${home}: nothing to insert`;
        } else {
          chains = chains.map((c, i) => (i === home ? [...c, key] : c));
          outcome = 'inserted';
          slot = home;
          note = `${key} mod ${size} = ${home}: append to list ${home}${collision ? ' (a collision)' : ''}`;
        }
      } else if (at < 0) {
        outcome = 'not-found';
        note = `${key} is not in list ${home}`;
      } else if (op === 'search') {
        outcome = 'found';
        slot = home;
        note = `Found ${key} in list ${home}`;
      } else {
        chains = chains.map((c, i) => (i === home ? c.filter((_, j) => j !== at) : c));
        outcome = 'deleted';
        slot = home;
        note = `Removed ${key} from list ${home}`;
      }
      frame(note, -1, slot, true);
    } else {
      collision = op === 'insert' && slots[home]!.state === 'key';
      let tomb: number | null = null;
      let foundAt: number | null = null;
      let emptyAt: number | null = null;
      for (let i = 0; i < size; i++) {
        const s = probeSlot(scheme, home, i, size);
        probes.push(s);
        const cell = slots[s]!;
        if (cell.state === 'key' && cell.key === key) {
          foundAt = s;
          frame(`Slot ${s} holds ${key}`);
          break;
        }
        if (cell.state === 'empty') {
          emptyAt = s;
          frame(`Slot ${s} is empty`);
          break;
        }
        if (cell.state === 'tombstone') {
          if (tomb == null) tomb = s;
          frame(`Slot ${s} is a tombstone: keep looking`);
        } else frame(`Slot ${s} holds ${cell.key}: keep looking`);
      }
      const set = (i: number, v: Slot) => {
        slots = slots.map((c, j) => (j === i ? v : c));
      };
      if (op === 'insert') {
        if (foundAt != null) {
          outcome = 'duplicate';
          slot = foundAt;
          note = `${key} is already in slot ${foundAt}: nothing to insert`;
        } else {
          const target = tomb ?? emptyAt;
          if (target == null) {
            outcome = 'full';
            note = `No free slot found for ${key}${scheme === 'quadratic' ? ' along its quadratic probe sequence' : ': the table is full'}`;
          } else {
            set(target, { state: 'key', key });
            outcome = 'inserted';
            slot = target;
            note = `Insert ${key} in slot ${target}${target === tomb ? ' (reusing a tombstone)' : ''}`;
          }
        }
      } else if (foundAt == null) {
        outcome = 'not-found';
        note = `${key} is not in the table`;
      } else if (op === 'search') {
        outcome = 'found';
        slot = foundAt;
        note = `Found ${key} in slot ${foundAt} after ${probes.length} probe${probes.length === 1 ? '' : 's'}`;
      } else {
        set(foundAt, { state: 'tombstone' });
        outcome = 'deleted';
        slot = foundAt;
        note = `Delete ${key}: slot ${foundAt} becomes a tombstone so later searches keep probing past it`;
      }
      frame(note, -1, slot, true);
    }
    // A key already present is not inserted, so it does not count as a collision.
    if (outcome === 'duplicate') collision = false;
    results.push({ op, key, home, probes, collision, outcome, slot, note });
  });

  const live = scheme === 'chaining' ? chains.reduce((n, c) => n + c.length, 0) : slots.filter((s) => s.state === 'key').length;
  return {
    results,
    frames,
    final: snapshot(),
    collisions: results.filter((r) => r.collision).length,
    totalProbes: results.reduce((n, r) => n + r.probes.length, 0),
    loadFactor: live / size,
  };
}
