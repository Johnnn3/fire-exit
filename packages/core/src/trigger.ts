// Every reason to leave is a trigger: a small object that looks at some data and says
// "fire" or "stay". Writing them all with the same shape keeps the watcher short and testable.
export type TriggerResult =
  | { fire: false }
  | { fire: true; reason: string; evidence: Record<string, unknown> };

export interface Trigger {
  name: string;
  /** true once the trigger has enough history to judge (price triggers need warm-up). */
  readonly warm: boolean;
  /** called every tick; returns whether to fire exits for this pool */
  check(now: Date): Promise<TriggerResult>;
}
