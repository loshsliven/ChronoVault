import type { TagInfo } from '@chronovault/contracts';

export function levenshtein(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (s === t) return 0;
  if (s.length === 0) return t.length;
  if (t.length === 0) return s.length;

  const dp: number[] = Array.from({ length: t.length + 1 }, (_, i) => i);
  for (let i = 1; i <= s.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const temp = dp[j];
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[t.length];
}

export interface TagSuggestionResult {
  matches: TagInfo[];
  exactExists: boolean;
  typoSuggestion: TagInfo | null;
}

export function getTagSuggestions(
  query: string,
  allTags: TagInfo[],
  excludeLower: Set<string> = new Set(),
): TagSuggestionResult {
  const q = query.trim().toLowerCase();
  const exactExists = q.length > 0 && allTags.some((t) => t.name.toLowerCase() === q);

  const candidates = allTags.filter((t) => !excludeLower.has(t.name.toLowerCase()));

  if (!q) {
    const top = [...candidates].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 6);
    return { matches: top, exactExists: false, typoSuggestion: null };
  }

  const prefix: TagInfo[] = [];
  const substr: TagInfo[] = [];
  for (const t of candidates) {
    const lower = t.name.toLowerCase();
    if (lower.startsWith(q)) prefix.push(t);
    else if (lower.includes(q)) substr.push(t);
  }
  prefix.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  substr.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const matches = [...prefix, ...substr].slice(0, 6);

  // Detect likely typo of an existing tag when user types 3+ chars and no exact match exists
  let typoSuggestion: TagInfo | null = null;
  if (!exactExists && q.length >= 3) {
    const maxDist = q.length <= 4 ? 1 : 2;
    let bestDist = maxDist + 1;
    let bestTag: TagInfo | null = null;
    for (const t of allTags) {
      const lower = t.name.toLowerCase();
      if (lower.startsWith(q)) continue; // already cleanly offered as prefix autocomplete
      const d = levenshtein(q, lower);
      if (d > 0 && d <= maxDist && (d < bestDist || (d === bestDist && t.count > (bestTag?.count ?? 0)))) {
        bestDist = d;
        bestTag = t;
      }
    }
    typoSuggestion = bestTag;
  }

  return { matches, exactExists, typoSuggestion };
}
