import type { Category } from '../core/models';

// The server's system categories have fixed ids (supabase/migrations, seed
// section). The app still uses v1's category keys until the Insights phase adds
// the full v2 list; these maps translate between the two.

export const SYSTEM_CATEGORY_IDS = {
  food: '00000000-0000-4000-8000-000000000001',
  groceries: '00000000-0000-4000-8000-000000000002',
  fuel: '00000000-0000-4000-8000-000000000003',
  health: '00000000-0000-4000-8000-000000000004',
  shopping: '00000000-0000-4000-8000-000000000005',
  bills: '00000000-0000-4000-8000-000000000006',
  travel: '00000000-0000-4000-8000-000000000007',
  cash: '00000000-0000-4000-8000-000000000008',
  other: '00000000-0000-4000-8000-000000000009',
  fees: '00000000-0000-4000-8000-00000000000a',
} as const;

const LOCAL_TO_SLUG: Record<Category, keyof typeof SYSTEM_CATEGORY_IDS> = {
  food: 'food',
  fuel: 'fuel',
  pharmacy: 'health',
  fee: 'fees',
  other: 'other',
};

const ID_TO_LOCAL = new Map<string, Category>(
  (Object.entries(LOCAL_TO_SLUG) as [Category, keyof typeof SYSTEM_CATEGORY_IDS][]).map(([local, slug]) => [
    SYSTEM_CATEGORY_IDS[slug],
    local,
  ]),
);

export function categoryIdFor(category: string | null): string | null {
  if (category === null) {
    return null;
  }
  return SYSTEM_CATEGORY_IDS[LOCAL_TO_SLUG[category as Category] ?? 'other'];
}

/** v2 categories the app can't show yet (groceries, travel…) come in as Other. */
export function localCategoryFor(categoryId: string | null): Category | null {
  if (categoryId === null) {
    return null;
  }
  return ID_TO_LOCAL.get(categoryId) ?? 'other';
}
