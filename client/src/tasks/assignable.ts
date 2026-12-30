/**
 * Who can be picked as responsible, sorted. Normally that is the members, but the current one is kept even if
 * they have just left, so a picker never shows the wrong person.
 */
export function assignableNames(members: string[] | null, current: string | null): string[] {
  const names = new Set(members ?? []);
  if (current) names.add(current);
  return [...names].sort();
}
