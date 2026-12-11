export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/** Suppresses isolated octave jumps and smooths accepted frequency samples by median. */
export class PitchStabilizer {
  private readonly samples: number[] = [];
  private stableMidi: number | null = null;
  private pendingMidi: number | null = null;
  private pendingCount = 0;

  push(frequency: number): number | null {
    if (!Number.isFinite(frequency) || frequency <= 0) return null;
    const midi = 69 + 12 * Math.log2(frequency / 440);
    const rounded = Math.round(midi);
    if (this.stableMidi !== null && Math.abs(rounded - this.stableMidi) >= 11) {
      if (this.pendingMidi === rounded) this.pendingCount += 1;
      else {
        this.pendingMidi = rounded;
        this.pendingCount = 1;
      }
      if (this.pendingCount < 3) return null;
      this.stableMidi = rounded;
      this.pendingMidi = null;
      this.pendingCount = 0;
      this.samples.length = 0;
    } else {
      this.stableMidi = rounded;
      this.pendingMidi = null;
      this.pendingCount = 0;
    }
    this.samples.push(frequency);
    if (this.samples.length > 5) this.samples.shift();
    return median(this.samples);
  }

  reset(): void {
    this.samples.length = 0;
    this.stableMidi = null;
    this.pendingMidi = null;
    this.pendingCount = 0;
  }
}

export class ChordStabilityVoter<T> {
  private readonly votes: T[] = [];

  push(value: T): T | null {
    this.votes.push(value);
    if (this.votes.length > 7) this.votes.shift();
    const counts = new Map<T, number>();
    for (const vote of this.votes) counts.set(vote, (counts.get(vote) ?? 0) + 1);
    const winner = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    return winner && winner[1] >= 3 ? winner[0] : null;
  }

  reset(): void {
    this.votes.length = 0;
  }
}
