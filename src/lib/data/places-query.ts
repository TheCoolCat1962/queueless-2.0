import type { CategoryId } from "../types";

export interface BusinessSearch {
  query: string;
  category: CategoryId;
}

export const MIN_QUERY_LENGTH = 3;
export const MAX_QUERY_LENGTH = 120;

const categories: readonly CategoryId[] = ["all", "food", "shopping", "services", "attractions"];

/** An empty all-category search is a valid idle state, without search intent. */
export function normalizeSearch(input: unknown): BusinessSearch | null {
  if (typeof input !== "object" || input === null) return null;
  const value = input as Record<string, unknown>;
  if (typeof value["query"] !== "string" || !categories.includes(value["category"] as CategoryId)) {
    return null;
  }
  const query = value["query"].trim().replace(/\s+/g, " ");
  if (query.length > MAX_QUERY_LENGTH || (query.length > 0 && query.length < MIN_QUERY_LENGTH)) {
    return null;
  }
  return { query, category: value["category"] as CategoryId };
}

export function hasSearchIntent(input: BusinessSearch): boolean {
  const query = input.query.trim();
  return query.length >= MIN_QUERY_LENGTH || (query.length === 0 && input.category !== "all");
}
