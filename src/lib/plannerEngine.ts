import type {
  DayKey,
  InventoryItem,
  MatchedIngredient,
  MealPlanSlot,
  PantryMatchResult,
  PlannerMealSlotType,
  RandomizerCriteria,
  Recipe,
  Season,
  ShoppingListItem,
  WeekStartDay,
} from '../types/kitchen';

export const SEASON_OPTIONS: { value: Season; label: string; months: string }[] = [
  { value: 'spring', label: 'Spring', months: 'Mar–May' },
  { value: 'summer', label: 'Summer', months: 'Jun–Aug' },
  { value: 'fall', label: 'Fall', months: 'Sep–Nov' },
  { value: 'winter', label: 'Winter', months: 'Dec–Feb' },
];

export function getCurrentSeason(date: Date = new Date()): Season {
  const month = date.getMonth(); // 0 = Jan ... 11 = Dec
  if (month === 11 || month === 0 || month === 1) return 'winter';
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  return 'fall';
}

export function getSeasonLabel(season: Season): string {
  return SEASON_OPTIONS.find((s) => s.value === season)?.label || season;
}

export function getSeasonMonthsLabel(season: Season): string {
  return SEASON_OPTIONS.find((s) => s.value === season)?.months || '';
}

export function formatRecipeSeasons(seasons?: Season[]): string {
  if (!seasons || seasons.length === 0) return 'Year-round';
  const order: Season[] = ['spring', 'summer', 'fall', 'winter'];
  const normalized = order.filter((s) => seasons.includes(s));
  if (normalized.length === 0 || normalized.length === 4) return 'Year-round';
  return normalized.map(getSeasonLabel).join(', ');
}

const SEASONAL_KEYWORDS: Record<Season, RegExp> = {
  winter:
    /\b(chili|soup|soups|stew|stews|chowder|bisque|broth|ramen|pho|pot roast|pot pie|braised|braise|casserole|goulash|meatloaf|oatmeal|overnight oats|sweet potato|lentil|baked pasta|roast|roasted)\b/i,
  fall:
    /\b(pumpkin|butternut|squash|apple|cider|maple|cinnamon|sage|sweet potato|chili|soup|stew|cranberry|mushroom|turkey|roast|harvest)\b/i,
  spring:
    /\b(asparagus|pea|peas|artichoke|radish|spinach|arugula|lemon|dill|mint|herb|primavera|greens|snap pea|strawberry)\b/i,
  summer:
    /\b(salad|grill|grilled|bbq|barbecue|taco|lettuce wrap|ceviche|gazpacho|berry|blueberries|corn|zucchini|cucumber|watermelon|peach|mango|caprese|poke|skewers|burger|slaw)\b/i,
};

export function getRecipeSeasonMatch(
  recipe: Recipe,
  season: Season
): { matches: boolean; source: 'explicit' | 'inferred' | 'neutral' } {
  const explicit = Array.isArray(recipe.seasons) ? recipe.seasons : [];
  if (explicit.length > 0) {
    return {
      matches: explicit.includes(season),
      source: 'explicit',
    };
  }

  const hay = [
    recipe.title,
    recipe.cuisine,
    recipe.notes,
    ...(recipe.tags || []),
    ...recipe.ingredients.map((i) => i.name),
  ]
    .filter(Boolean)
    .join(' ');

  if (SEASONAL_KEYWORDS[season].test(hay)) {
    return { matches: true, source: 'inferred' };
  }

  return { matches: false, source: 'neutral' };
}

export type DayOrderEntry = {
  key: DayKey;
  label: string;
  short: string;
  isWeeknight: boolean;
};

export const DAY_ORDER: DayOrderEntry[] = [
  { key: 'mon', label: 'Monday', short: 'Mon', isWeeknight: true },
  { key: 'tue', label: 'Tuesday', short: 'Tue', isWeeknight: true },
  { key: 'wed', label: 'Wednesday', short: 'Wed', isWeeknight: true },
  { key: 'thu', label: 'Thursday', short: 'Thu', isWeeknight: true },
  { key: 'fri', label: 'Friday', short: 'Fri', isWeeknight: false },
  { key: 'sat', label: 'Saturday', short: 'Sat', isWeeknight: false },
  { key: 'sun', label: 'Sunday', short: 'Sun', isWeeknight: false },
];

export const DAY_ORDER_SUN_START: DayOrderEntry[] = [
  DAY_ORDER[6], // Sunday
  ...DAY_ORDER.slice(0, 6), // Mon..Sat
];

export function getOrderedDays(weekStartsOn: WeekStartDay = 'mon'): DayOrderEntry[] {
  return weekStartsOn === 'sun' ? DAY_ORDER_SUN_START : DAY_ORDER;
}

export const DEFAULT_CRITERIA: RandomizerCriteria = {
  activeSlots: ['breakfast', 'lunch', 'dinner'],
  pantryPriority: 'balanced',
  seasonalMode: 'off',
  avoidBackToBackProtein: true,
  prioritizeExpiring: true,
  avoidWeekRepeats: true,
};

export function normalizeIngredientName(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function singularizeToken(token: string): string {
  if (token.endsWith('ies') && token.length > 4) return token.slice(0, -3) + 'y';
  if (token.endsWith('es') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('s') && token.length > 3 && !token.endsWith('ss')) return token.slice(0, -1);
  return token;
}

function tokenize(name: string): string[] {
  const stopWords = new Set(['fresh', 'dried', 'ground', 'chopped', 'diced', 'sliced', 'large', 'small', 'extra', 'virgin', 'boneless', 'skinless', 'canned', 'frozen', 'cooked', 'raw', 'organic']);
  return normalizeIngredientName(name)
    .split(' ')
    .filter((t) => t.length > 1 && !stopWords.has(t))
    .map(singularizeToken);
}

export function daysUntilDate(dateStr: string): number | null {
  if (!dateStr) return null;
  const parsed = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = parsed.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function isItemExpiringSoon(item: InventoryItem, withinDays = 7): boolean {
  const days = daysUntilDate(item.expiresOn);
  return days !== null && days >= 0 && days <= withinDays;
}

export function isItemExpired(item: InventoryItem): boolean {
  const days = daysUntilDate(item.expiresOn);
  return days !== null && days < 0;
}

export function findMatchingInventoryItem(
  ingredientName: string,
  inventory: InventoryItem[]
): InventoryItem | undefined {
  const normIng = normalizeIngredientName(ingredientName);
  if (!normIng) return undefined;
  const ingTokens = tokenize(ingredientName);

  const stocked = inventory.filter((item) => item.quantity > 0);

  // 1. Exact normalized match
  const exact = stocked.find((item) => item.normalizedName === normIng);
  if (exact) return exact;

  // 2. Substring match (either direction)
  const substr = stocked.find(
    (item) =>
      item.normalizedName.includes(normIng) || normIng.includes(item.normalizedName)
  );
  if (substr) return substr;

  // 3. Token overlap match (all core tokens of shorter phrase match)
  if (ingTokens.length === 0) return undefined;
  let bestMatch: InventoryItem | undefined;
  let bestScore = 0;

  for (const item of stocked) {
    const itemTokens = tokenize(item.name);
    if (itemTokens.length === 0) continue;
    const overlap = ingTokens.filter((t) => itemTokens.includes(t)).length;
    const minLen = Math.min(ingTokens.length, itemTokens.length);
    if (overlap > 0 && overlap >= minLen) {
      const score = overlap / Math.max(ingTokens.length, itemTokens.length);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = item;
      }
    }
  }

  return bestMatch;
}

export function computeRecipePantryMatch(
  recipe: Recipe,
  inventory: InventoryItem[]
): PantryMatchResult {
  const matchedItems: MatchedIngredient[] = [];
  const missingIngredients: Recipe['ingredients'] = [];

  let totalRequired = 0;
  let matchedRequired = 0;
  let expiringMatches = 0;

  for (const ing of recipe.ingredients) {
    const match = findMatchingInventoryItem(ing.name, inventory);
    const inStock = Boolean(match && match.quantity > 0);
    const expiring = Boolean(match && isItemExpiringSoon(match, 7));

    matchedItems.push({
      ingredient: ing,
      inStock,
      inventoryItem: match,
      isExpiringSoon: expiring,
    });

    if (!ing.optional) {
      totalRequired += 1;
      if (inStock) {
        matchedRequired += 1;
        if (expiring) expiringMatches += 1;
      } else {
        missingIngredients.push(ing);
      }
    } else if (inStock && expiring) {
      expiringMatches += 1;
    }
  }

  const matchPercent =
    totalRequired === 0 ? 100 : Math.round((matchedRequired / totalRequired) * 100);

  return {
    recipe,
    totalRequired,
    matchedRequired,
    matchPercent,
    expiringMatches,
    matchedItems,
    missingIngredients,
  };
}

export function getSlotKey(day: DayKey, meal: PlannerMealSlotType): string {
  return `${day}_${meal}`;
}

const ORDERED_SLOTS: PlannerMealSlotType[] = ['breakfast', 'lunch', 'dinner'];

export function getEffectiveSlotsForDay(
  criteria: RandomizerCriteria,
  day: DayKey
): PlannerMealSlotType[] {
  const raw = criteria.daySlots?.[day] ?? criteria.activeSlots ?? ORDERED_SLOTS;
  const set = new Set<PlannerMealSlotType>(raw);
  // Dinner is the anchor meal if a day would otherwise have zero slots
  if (set.size === 0) {
    set.add('dinner');
  }
  return ORDERED_SLOTS.filter((s) => set.has(s));
}

export function getWeekStartDate(
  date: Date,
  weekStartsOn: WeekStartDay = 'mon'
): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const diff = weekStartsOn === 'sun' ? -day : day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getMondayOfWeek(date: Date): string {
  return getWeekStartDate(date, 'mon');
}

export function shiftWeekStart(weekStart: string, deltaWeeks: number): string {
  const parsed = new Date(weekStart + 'T00:00:00');
  parsed.setDate(parsed.getDate() + deltaWeeks * 7);
  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatWeekRange(weekStart: string): string {
  const start = new Date(weekStart + 'T00:00:00');
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
  return `${fmt.format(start)} – ${fmt.format(end)}, ${end.getFullYear()}`;
}

export function formatDayDate(
  weekStart: string,
  dayKey: DayKey,
  weekStartsOn: WeekStartDay = 'mon'
): string {
  const ordered = getOrderedDays(weekStartsOn);
  const offset = ordered.findIndex((d) => d.key === dayKey);
  if (offset < 0) return '';
  const date = new Date(weekStart + 'T00:00:00');
  date.setDate(date.getDate() + offset);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date);
}

export function generateRandomizedMealPlan(
  recipes: Recipe[],
  inventory: InventoryItem[],
  currentSlots: Record<string, MealPlanSlot>,
  criteria: RandomizerCriteria,
  weekStartsOn: WeekStartDay = 'mon',
  targetDate: Date = new Date()
): Record<string, MealPlanSlot> {
  if (recipes.length === 0) return { ...currentSlots };

  const nextSlots: Record<string, MealPlanSlot> = {};
  for (const [k, v] of Object.entries(currentSlots)) {
    if (v && v.locked) {
      nextSlots[k] = v;
    }
  }

  const activeSeason = getCurrentSeason(targetDate);
  const seasonalMode = criteria.seasonalMode ?? 'off';

  // Precompute pantry match scores
  const matchMap = new Map<string, PantryMatchResult>();
  for (const r of recipes) {
    matchMap.set(r.id, computeRecipePantryMatch(r, inventory));
  }

  const usedRecipeCounts = new Map<string, number>();
  for (const slot of Object.values(nextSlots)) {
    usedRecipeCounts.set(slot.recipeId, (usedRecipeCounts.get(slot.recipeId) ?? 0) + 1);
  }

  let prevDinnerProtein: string | null = null;

  const orderedDays = getOrderedDays(weekStartsOn);
  for (const dayInfo of orderedDays) {
    const daySlots = getEffectiveSlotsForDay(criteria, dayInfo.key);
    for (const mealType of daySlots) {
      const slotKey = getSlotKey(dayInfo.key, mealType);
      const lockedSlot = nextSlots[slotKey];
      if (lockedSlot) {
        if (mealType === 'dinner') {
          prevDinnerProtein = lockedSlot.proteinType;
        }
        continue;
      }

      // Filter eligible recipes by mealType
      let pool = recipes.filter((r) => r.mealTypes.includes(mealType));
      if (pool.length === 0) {
        pool = [...recipes];
      }

      // Optional strict seasonal filter (only current season dishes, with graceful fallback)
      if (seasonalMode === 'only') {
        const seasonalOnly = pool.filter(
          (r) => getRecipeSeasonMatch(r, activeSeason).matches
        );
        if (seasonalOnly.length > 0) {
          pool = seasonalOnly;
        }
      }

      // Strict pantry constraint
      if (criteria.pantryPriority === 'strict') {
        const pantryReady = pool.filter((r) => (matchMap.get(r.id)?.matchPercent ?? 0) >= 60);
        if (pantryReady.length > 0) {
          pool = pantryReady;
        }
      }

      // Avoid back-to-back dinner protein
      if (
        mealType === 'dinner' &&
        criteria.avoidBackToBackProtein &&
        prevDinnerProtein
      ) {
        const diffProtein = pool.filter(
          (r) => r.proteinType.toLowerCase() !== prevDinnerProtein!.toLowerCase()
        );
        if (diffProtein.length > 0) {
          pool = diffProtein;
        }
      }

      // Avoid repeating recipes within the same week if possible
      if (criteria.avoidWeekRepeats) {
        const unused = pool.filter((r) => (usedRecipeCounts.get(r.id) ?? 0) === 0);
        if (unused.length > 0) {
          pool = unused;
        }
      }

      // Weighted random pick based on pantry match, expiring items, seasonal preference, and favorite status
      const scored = pool.map((r) => {
        const m = matchMap.get(r.id);
        let weight = 10;

        if (m) {
          if (criteria.pantryPriority === 'strict') {
            weight += (m.matchPercent / 100) * 35;
          } else if (criteria.pantryPriority === 'balanced') {
            weight += (m.matchPercent / 100) * 18;
          }
          if (criteria.prioritizeExpiring && m.expiringMatches > 0) {
            weight += m.expiringMatches * 15;
          }
        }

        if (seasonalMode === 'prefer') {
          const seasonMatch = getRecipeSeasonMatch(r, activeSeason);
          if (seasonMatch.matches) {
            weight += seasonMatch.source === 'explicit' ? 28 : 24;
          } else if (seasonMatch.source === 'explicit') {
            weight = Math.max(1, weight - 8);
          }
        } else if (seasonalMode === 'only') {
          const seasonMatch = getRecipeSeasonMatch(r, activeSeason);
          if (seasonMatch.matches && seasonMatch.source === 'explicit') {
            weight += 10;
          }
        }

        if (r.isFavorite) {
          weight += 6;
        }

        // Small jitter for true randomization across runs
        weight += Math.random() * 14;
        return { recipe: r, weight };
      });

      scored.sort((a, b) => b.weight - a.weight);
      const topSlice = scored.slice(0, Math.min(3, scored.length));
      const totalWeight = topSlice.reduce((sum, x) => sum + x.weight, 0);
      let roll = Math.random() * totalWeight;
      let chosen = topSlice[0].recipe;
      for (const candidate of topSlice) {
        roll -= candidate.weight;
        if (roll <= 0) {
          chosen = candidate.recipe;
          break;
        }
      }

      nextSlots[slotKey] = {
        recipeId: chosen.id,
        title: chosen.title,
        kind: chosen.kind,
        proteinType: chosen.proteinType,
        prepMinutes: chosen.prepMinutes + chosen.cookMinutes,
        locked: false,
        customNote: '',
      };

      usedRecipeCounts.set(chosen.id, (usedRecipeCounts.get(chosen.id) ?? 0) + 1);
      if (mealType === 'dinner') {
        prevDinnerProtein = chosen.proteinType;
      }
    }
  }

  return nextSlots;
}

export function buildShoppingListForPlan(
  slots: Record<string, MealPlanSlot>,
  recipes: Recipe[],
  inventory: InventoryItem[],
  options?: { ignorePantry?: boolean }
): ShoppingListItem[] {
  const ignorePantry = Boolean(options?.ignorePantry);
  const recipeMap = new Map(recipes.map((r) => [r.id, r]));
  const agg = new Map<
    string,
    {
      normalizedName: string;
      name: string;
      quantity: number;
      unit: string;
      usedInRecipes: Set<string>;
    }
  >();

  for (const slot of Object.values(slots)) {
    if (!slot || !slot.recipeId) continue;
    const recipe = recipeMap.get(slot.recipeId);
    if (!recipe) continue;

    for (const ing of recipe.ingredients) {
      if (ing.optional) continue;
      const norm = normalizeIngredientName(ing.name);
      if (!norm) continue;
      const unitLabel = (ing.unit || 'pcs').trim() || 'pcs';
      const key = `${norm}::${unitLabel.toLowerCase()}`;
      const existing = agg.get(key);
      if (existing) {
        existing.quantity = Number((existing.quantity + ing.quantity).toFixed(2));
        existing.usedInRecipes.add(recipe.title);
      } else {
        agg.set(key, {
          normalizedName: norm,
          name: ing.name,
          quantity: Number(ing.quantity.toFixed(2)),
          unit: unitLabel,
          usedInRecipes: new Set([recipe.title]),
        });
      }
    }
  }

  const list: ShoppingListItem[] = [];
  for (const entry of agg.values()) {
    const stockMatch = findMatchingInventoryItem(entry.name, inventory);
    const inStockQty = stockMatch ? stockMatch.quantity : 0;
    if (ignorePantry || inStockQty <= 0) {
      list.push({
        normalizedName: entry.normalizedName,
        name: entry.name,
        quantity: entry.quantity,
        unit: entry.unit,
        usedInRecipes: Array.from(entry.usedInRecipes),
        inStockQuantity: inStockQty,
        inStockUnit: stockMatch ? stockMatch.unit : '',
      });
    }
  }

  return list.sort((a, b) => a.name.localeCompare(b.name));
}
