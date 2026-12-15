/** Queue priority, from least to most urgent. The database enum uses the same order. */
export const PRIORITIES = ['normal', 'medium', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** Higher means more urgent. */
export function priorityRank(p: string): number {
  return PRIORITIES.indexOf(p as Priority);
}

export function isPriority(v: unknown): v is Priority {
  return typeof v === 'string' && (PRIORITIES as readonly string[]).includes(v);
}
