export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type RecipeKind = 'recipe' | 'routine';
export type Season = 'spring' | 'summer' | 'fall' | 'winter';
export type SeasonalSortMode = 'off' | 'prefer' | 'only';
export type EffortLevel = 'quick' | 'moderate' | 'project';
export type StorageLocation = 'pantry' | 'freezer' | 'fridge';

export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type WeekStartDay = 'mon' | 'sun';
export type PlannerMealSlotType = 'breakfast' | 'lunch' | 'dinner';

export interface RecipeIngredient {
  name: string;
  quantity: number;
  unit: string;
  optional: boolean;
}

export type HouseholdRole = 'owner' | 'member';

export interface Household {
  id: string;
  ownerId: string;
  name: string;
  inviteCode: string;
  weekStartsOn?: WeekStartDay;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface HouseholdMember {
  id: string;
  uid: string;
  householdId: string;
  role: HouseholdRole;
  displayName: string;
  joinedInviteCode: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface HouseholdInvitePreview {
  inviteCode: string;
  householdId: string;
  householdName: string;
  active: boolean;
}

export interface Recipe {
  id: string;
  ownerId: string;
  householdId?: string;
  title: string;
  kind: RecipeKind;
  seasons?: Season[];
  mealTypes: MealType[];
  cuisine: string;
  prepMinutes: number;
  cookMinutes: number;
  servings: number;
  proteinType: string;
  effort: EffortLevel;
  tags: string[];
  ingredients: RecipeIngredient[];
  steps: string[];
  notes: string;
  imageUrl: string;
  timesEaten: number;
  isFavorite: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export type RecipeInput = Omit<
  Recipe,
  'id' | 'ownerId' | 'householdId' | 'createdAt' | 'updatedAt'
>;

export interface InventoryItem {
  id: string;
  ownerId: string;
  householdId?: string;
  name: string;
  normalizedName: string;
  location: StorageLocation;
  category: string;
  quantity: number;
  unit: string;
  expiresOn: string;
  lowStockThreshold: number;
  notes: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type InventoryItemInput = Omit<
  InventoryItem,
  'id' | 'ownerId' | 'householdId' | 'normalizedName' | 'createdAt' | 'updatedAt'
>;

export interface MealPlanSlot {
  recipeId: string;
  title: string;
  kind: RecipeKind | 'manual';
  proteinType: string;
  prepMinutes: number;
  locked: boolean;
  customNote: string;
  sides?: string;
}

export interface RandomizerCriteria {
  activeSlots: PlannerMealSlotType[];
  daySlots?: Partial<Record<DayKey, PlannerMealSlotType[]>>;
  maxWeeknightMinutes?: number; // deprecated optional legacy field
  pantryPriority: 'strict' | 'balanced' | 'any';
  seasonalMode?: SeasonalSortMode;
  routineMix?: 'mostly-recipes' | 'balanced' | 'mostly-routine'; // deprecated optional legacy field
  vegetarianDaysMin?: number; // deprecated optional legacy field
  avoidBackToBackProtein: boolean;
  prioritizeExpiring: boolean;
  avoidWeekRepeats: boolean;
}

export interface MealPlan {
  id: string;
  ownerId: string;
  householdId?: string;
  weekStart: string;
  slots: Record<string, MealPlanSlot>;
  criteria: RandomizerCriteria;
  weeklySides?: string[];
  createdAt: unknown;
  updatedAt: unknown;
}

export interface MatchedIngredient {
  ingredient: RecipeIngredient;
  inStock: boolean;
  inventoryItem?: InventoryItem;
  isExpiringSoon: boolean;
}

export interface PantryMatchResult {
  recipe: Recipe;
  totalRequired: number;
  matchedRequired: number;
  matchPercent: number;
  expiringMatches: number;
  matchedItems: MatchedIngredient[];
  missingIngredients: RecipeIngredient[];
}

export interface ShoppingListItem {
  normalizedName: string;
  name: string;
  quantity: number;
  unit: string;
  usedInRecipes: string[];
  inStockQuantity: number;
  inStockUnit: string;
}
