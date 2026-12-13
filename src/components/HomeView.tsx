import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  FolderOpen,
  Package,
  Plus,
  ShoppingBag,
  Shuffle,
  Sparkles,
  Users,
  Utensils,
} from 'lucide-react';
import { useKitchen } from '../context/KitchenContext';
import {
  buildShoppingListForPlan,
  computeRecipePantryMatch,
  DAY_ORDER,
  daysUntilDate,
  DEFAULT_CRITERIA,
  formatRecipeSeasons,
  formatWeekRange,
  generateRandomizedMealPlan,
  getEffectiveSlotsForDay,
  getSlotKey,
  getWeekStartDate,
  isItemExpired,
  isItemExpiringSoon,
} from '../lib/plannerEngine';
import type {
  DayKey,
  MealPlanSlot,
  PlannerMealSlotType,
  RandomizerCriteria,
  Recipe,
} from '../types/kitchen';
import { RecipeDetailModal } from './RecipeDetailModal';
import { RecipeModal } from './RecipeModal';

type WorkspaceDestination = 'home' | 'planner' | 'suggestions' | 'recipes' | 'inventory' | 'drive';

interface HomeViewProps {
  onNavigate: (tab: WorkspaceDestination) => void;
  onOpenHousehold?: () => void;
}

const SLOT_LABELS: Record<PlannerMealSlotType, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
};

function getGreeting(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function HomeView({ onNavigate, onOpenHousehold }: HomeViewProps) {
  const {
    user,
    household,
    householdMembers,
    recipes,
    inventory,
    mealPlans,
    addRecipe,
    updateRecipe,
    logRecipeEaten,
    adjustInventoryQuantity,
    saveMealPlan,
    weekStartsOn,
    loadStarterKitchen,
  } = useKitchen();

  const now = new Date();
  const jsDay = now.getDay();
  const todayInfo = DAY_ORDER[jsDay === 0 ? 6 : jsDay - 1];
  const weekStart = getWeekStartDate(now, weekStartsOn);
  const formattedToday = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(now);

  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);
  const [recipeModalOpen, setRecipeModalOpen] = useState(false);
  const [recipeModalImportOpen, setRecipeModalImportOpen] = useState(false);

  const [pickingSlot, setPickingSlot] = useState<PlannerMealSlotType | null>(null);
  const [pickerMode, setPickerMode] = useState<'recipe' | 'manual'>('recipe');
  const [manualTitle, setManualTitle] = useState('');
  const [loggedSlot, setLoggedSlot] = useState<string | null>(null);
  const [loggingSlot, setLoggingSlot] = useState<string | null>(null);
  const [randomizing, setRandomizing] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const activePlan = mealPlans[weekStart];
  const slots = activePlan?.slots || {};
  const criteria = activePlan?.criteria
    ? { ...DEFAULT_CRITERIA, ...activePlan.criteria }
    : DEFAULT_CRITERIA;

  const recipeMap = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes]);

  const matchResults = useMemo(() => {
    return recipes
      .map((r) => computeRecipePantryMatch(r, inventory))
      .sort((a, b) => {
        if (b.matchPercent !== a.matchPercent) return b.matchPercent - a.matchPercent;
        if (b.expiringMatches !== a.expiringMatches) {
          return b.expiringMatches - a.expiringMatches;
        }
        return b.recipe.timesEaten - a.recipe.timesEaten;
      });
  }, [recipes, inventory]);

  const matchMap = useMemo(
    () => new Map(matchResults.map((m) => [m.recipe.id, m])),
    [matchResults]
  );

  const readyCount = useMemo(
    () => matchResults.filter((m) => m.matchPercent === 100).length,
    [matchResults]
  );

  const topPantrySuggestions = useMemo(() => matchResults.slice(0, 4), [matchResults]);

  const watchlistItems = useMemo(() => {
    const flagged = inventory
      .map((item) => {
        const expired = item.quantity > 0 && isItemExpired(item);
        const expiringSoon = item.quantity > 0 && isItemExpiringSoon(item, 7);
        const low = item.quantity > 0 && item.quantity <= item.lowStockThreshold;
        const out = item.quantity === 0;
        const days = daysUntilDate(item.expiresOn);

        let priority = 99;
        let statusText = '';
        let tone: 'red' | 'amber' = 'amber';

        if (expired) {
          priority = 1;
          statusText = `Expired (${item.expiresOn})`;
          tone = 'red';
        } else if (expiringSoon && days !== null) {
          priority = 2;
          statusText = days === 0 ? 'Expires today' : `Use in ${days}d`;
          tone = days <= 2 ? 'red' : 'amber';
        } else if (out) {
          priority = 3;
          statusText = 'Out of stock';
          tone = 'red';
        } else if (low) {
          priority = 4;
          statusText = `Low stock (${item.quantity} ${item.unit})`;
          tone = 'amber';
        }

        return { item, priority, statusText, tone };
      })
      .filter((entry) => entry.priority < 99)
      .sort((a, b) => a.priority - b.priority || a.item.name.localeCompare(b.item.name));

    return flagged;
  }, [inventory]);

  const shoppingList = useMemo(
    () => buildShoppingListForPlan(slots, recipes, inventory),
    [slots, recipes, inventory]
  );

  const todayEnabledSlots = useMemo(
    () => getEffectiveSlotsForDay(criteria, todayInfo.key),
    [criteria, todayInfo.key]
  );

  const todayMeals = useMemo(() => {
    return todayEnabledSlots.map((mealType) => {
      const slotKey = getSlotKey(todayInfo.key, mealType);
      const slot = slots[slotKey];
      const isManual = Boolean(
        slot && (slot.kind === 'manual' || slot.recipeId === '__manual__')
      );
      const recipe = slot && !isManual ? recipeMap.get(slot.recipeId) : undefined;
      const match = recipe ? matchMap.get(recipe.id) : undefined;
      return { mealType, slotKey, slot, isManual, recipe, match };
    });
  }, [todayEnabledSlots, todayInfo.key, slots, recipeMap, matchMap]);

  const plannedTodayCount = todayMeals.filter((m) => Boolean(m.slot)).length;

  const handleToggleTodaySlot = async (mealType: 'breakfast' | 'lunch') => {
    const isEnabled = todayEnabledSlots.includes(mealType);
    const nextDaySlots = isEnabled
      ? todayEnabledSlots.filter((s) => s !== mealType)
      : (['breakfast', 'lunch', 'dinner'] as PlannerMealSlotType[]).filter(
          (s) => s === mealType || todayEnabledSlots.includes(s)
        );
    const safeDaySlots: PlannerMealSlotType[] =
      nextDaySlots.length > 0 ? nextDaySlots : ['dinner'];

    const nextDaySlotsMap: Partial<Record<DayKey, PlannerMealSlotType[]>> = {
      ...(criteria.daySlots || {}),
      [todayInfo.key]: safeDaySlots,
    };

    const nextCriteria: RandomizerCriteria = {
      ...criteria,
      daySlots: nextDaySlotsMap,
    };

    const nextSlots = { ...slots };
    if (isEnabled) {
      delete nextSlots[getSlotKey(todayInfo.key, mealType)];
      if (pickingSlot === mealType) {
        setPickingSlot(null);
      }
    }

    await saveMealPlan(weekStart, nextSlots, nextCriteria);
  };

  const showToast = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3200);
  };

  const openTodayPicker = (mealType: PlannerMealSlotType, existing?: MealPlanSlot) => {
    setPickerMode(existing?.kind === 'manual' || recipes.length === 0 ? 'manual' : 'recipe');
    setManualTitle(existing?.kind === 'manual' ? existing.title : '');
    setPickingSlot(mealType);
  };

  const handleAssignToday = async (mealType: PlannerMealSlotType, recipeId: string) => {
    const recipe = recipeMap.get(recipeId);
    if (!recipe) return;
    const slotKey = getSlotKey(todayInfo.key, mealType);
    const nextSlots: Record<string, MealPlanSlot> = {
      ...slots,
      [slotKey]: {
        recipeId: recipe.id,
        title: recipe.title,
        kind: recipe.kind,
        proteinType: recipe.proteinType,
        prepMinutes: recipe.prepMinutes + recipe.cookMinutes,
        locked: false,
        customNote: '',
      },
    };
    setPickingSlot(null);
    await saveMealPlan(weekStart, nextSlots);
    showToast(`Scheduled "${recipe.title}" for ${todayInfo.label} ${mealType}.`);
  };

  const handleSaveManualToday = async (mealType: PlannerMealSlotType) => {
    const trimmed = manualTitle.trim();
    if (!trimmed) return;
    const slotKey = getSlotKey(todayInfo.key, mealType);
    const prevLocked = slots[slotKey]?.locked ?? false;
    const nextSlots: Record<string, MealPlanSlot> = {
      ...slots,
      [slotKey]: {
        recipeId: '__manual__',
        title: trimmed.slice(0, 120),
        kind: 'manual',
        proteinType: 'other',
        prepMinutes: 0,
        locked: prevLocked,
        customNote: slots[slotKey]?.customNote || '',
      },
    };
    setPickingSlot(null);
    setManualTitle('');
    await saveMealPlan(weekStart, nextSlots);
    showToast(`Scheduled "${trimmed}" for ${todayInfo.label} ${mealType}.`);
  };

  const handleClearTodaySlot = async (slotKey: string) => {
    const nextSlots = { ...slots };
    delete nextSlots[slotKey];
    await saveMealPlan(weekStart, nextSlots);
  };

  const handleSlotSuggestedToday = async (recipe: Recipe) => {
    const openSlot =
      todayMeals.find((m) => !m.slot && recipe.mealTypes.includes(m.mealType)) ||
      todayMeals.find((m) => !m.slot);

    const targetMealType: PlannerMealSlotType = openSlot
      ? openSlot.mealType
      : recipe.mealTypes.includes('dinner')
        ? 'dinner'
        : recipe.mealTypes[0] === 'breakfast'
          ? 'breakfast'
          : 'lunch';

    await handleAssignToday(targetMealType, recipe.id);
  };

  const handleMarkEaten = async (slotKey: string, recipe: Recipe) => {
    setLoggingSlot(slotKey);
    try {
      await logRecipeEaten(recipe, true);
      setLoggedSlot(slotKey);
      showToast(`Logged "${recipe.title}" and updated pantry stock.`);
      setTimeout(() => setLoggedSlot(null), 2500);
    } finally {
      setLoggingSlot(null);
    }
  };

  const handleQuickRandomizeWeek = async () => {
    if (recipes.length === 0) return;
    setRandomizing(true);
    try {
      const nextSlots = generateRandomizedMealPlan(
        recipes,
        inventory,
        slots,
        criteria,
        weekStartsOn
      );
      await saveMealPlan(weekStart, nextSlots, criteria);
      showToast('Generated a fresh meal plan for this week.');
    } finally {
      setRandomizing(false);
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await loadStarterKitchen();
      showToast('Starter kitchen recipes and pantry items loaded.');
    } finally {
      setSeeding(false);
    }
  };

  const openCreateModal = (openImporter: boolean) => {
    setEditingRecipe(null);
    setRecipeModalImportOpen(openImporter);
    setRecipeModalOpen(true);
  };

  const activeSelected = selectedRecipe
    ? recipes.find((r) => r.id === selectedRecipe.id) || null
    : null;

  const firstName = user?.displayName ? user.displayName.split(' ')[0] : '';

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 tabular-nums">
            {formattedToday} · Week of {formatWeekRange(weekStart)}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1 text-balance">
            {getGreeting(now.getHours())}
            {firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {recipes.length === 0
              ? 'Set up your recipe catalog and pantry inventory to plan today and the week ahead.'
              : `${plannedTodayCount} of ${todayEnabledSlots.length} meals planned for ${todayInfo.label} · ${readyCount} ${readyCount === 1 ? 'dish' : 'dishes'} 100% stocked right now.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('planner')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <CalendarRange className="w-3.5 h-3.5 text-slate-600" />
            Weekly Planner
          </button>
          <button
            type="button"
            onClick={() => openCreateModal(false)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Recipe
          </button>
        </div>
      </div>

      {feedback && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-900 flex items-center justify-between gap-4">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-medium text-emerald-800 hover:underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 4-Column Kitchen Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 sm:divide-x divide-slate-200">
        <button
          type="button"
          onClick={() => onNavigate('planner')}
          className="p-4 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
        >
          <p className="text-xs text-slate-500">Planned Today ({todayInfo.short})</p>
          <p className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {plannedTodayCount}/{todayEnabledSlots.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {plannedTodayCount === 0 ? 'No meals slotted yet' : 'View weekly schedule'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('suggestions')}
          className="p-4 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
        >
          <p className="text-xs text-slate-500">Ready to Cook Now</p>
          <p className="font-display text-2xl font-bold text-emerald-800 mt-1 tabular-nums">
            {readyCount}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Out of {recipes.length} saved meals
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="p-4 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
        >
          <p className="text-xs text-slate-500">Pantry &amp; Expiry Alerts</p>
          <p
            className={`font-display text-2xl font-bold mt-1 tabular-nums ${
              watchlistItems.length > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {watchlistItems.length}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {inventory.length} items tracked
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('planner')}
          className="p-4 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
        >
          <p className="text-xs text-slate-500">Weekly Grocery Gap</p>
          <p className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {shoppingList.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {shoppingList.length === 0 ? 'Week fully stocked' : 'Missing items this week'}
          </p>
        </button>
      </div>

      {/* Onboarding Empty State */}
      {recipes.length === 0 && inventory.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10">
          <div className="max-w-2xl space-y-4">
            <h2 className="font-display text-xl font-bold text-slate-900">
              Welcome to Shelf &amp; Skillet
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Your kitchen workspace connects your saved recipes and pantry/freezer stock. Start with our sample pantry and recipes, add your own from text, URLs, or PDFs, or import directly from your family Google Drive &ldquo;Recipes&rdquo; folder.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleSeed()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4" />
                {seeding ? 'Loading Starter Kitchen...' : 'Load Starter Kitchen'}
              </button>
              <button
                type="button"
                onClick={() => openCreateModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                Import Recipe
              </button>
              <button
                type="button"
                onClick={() => onNavigate('drive')}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <FolderOpen className="w-4 h-4 text-slate-600" />
                Open Drive &ldquo;Recipes&rdquo;
              </button>
            </div>
          </div>
        </section>
      ) : (
        /* Main 2-Column Daily Overview */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column (7 cols): Today's Menu + Ready With What You Have */}
          <div className="lg:col-span-7 space-y-6">
            {/* Today's Menu */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Today&apos;s Menu · {todayInfo.label}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {plannedTodayCount === 0
                      ? 'Nothing slotted for today yet—pick a meal below or randomize your week.'
                      : 'Mark a meal eaten to increment your history and deduct stocked ingredients.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    {(['breakfast', 'lunch'] as const).map((mealType) => {
                      const enabled = todayEnabledSlots.includes(mealType);
                      return (
                        <button
                          key={mealType}
                          type="button"
                          onClick={() => void handleToggleTodaySlot(mealType)}
                          aria-pressed={enabled}
                          className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            enabled
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-white text-slate-400 border-slate-200 hover:text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          {enabled ? SLOT_LABELS[mealType] : `+ ${SLOT_LABELS[mealType]}`}
                        </button>
                      );
                    })}
                  </div>
                  {plannedTodayCount === 0 && recipes.length > 0 && (
                    <button
                      type="button"
                      disabled={randomizing}
                      onClick={() => void handleQuickRandomizeWeek()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                      {randomizing ? 'Planning...' : 'Randomize Week'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('planner')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:text-emerald-900 cursor-pointer whitespace-nowrap"
                  >
                    Full Week
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {todayMeals.map(({ mealType, slotKey, slot, isManual, recipe, match }) => {
                  const isPicking = pickingSlot === mealType;
                  const isLogged = loggedSlot === slotKey;
                  const isLogging = loggingSlot === slotKey;

                  return (
                    <div
                      key={slotKey}
                      className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-slate-500">
                          {SLOT_LABELS[mealType]}
                        </p>

                        {isPicking ? (
                          <div className="mt-1.5 space-y-2 max-w-md">
                            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                              <button
                                type="button"
                                disabled={recipes.length === 0}
                                onClick={() => setPickerMode('recipe')}
                                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                                  pickerMode === 'recipe'
                                    ? 'bg-white text-slate-900 shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900 disabled:opacity-40'
                                }`}
                              >
                                From Recipes
                              </button>
                              <button
                                type="button"
                                onClick={() => setPickerMode('manual')}
                                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                                  pickerMode === 'manual'
                                    ? 'bg-white text-slate-900 shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                Type Meal
                              </button>
                            </div>

                            {pickerMode === 'recipe' && recipes.length > 0 ? (
                              <div className="flex items-center gap-2">
                                <select
                                  autoFocus
                                  defaultValue=""
                                  aria-label={`Select ${mealType} for ${todayInfo.label}`}
                                  onChange={(e) => {
                                    if (e.target.value) {
                                      void handleAssignToday(mealType, e.target.value);
                                    }
                                  }}
                                  className="flex-1 px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                                >
                                  <option value="" disabled>
                                    Choose a recipe...
                                  </option>
                                  {matchResults.map((m) => (
                                    <option key={m.recipe.id} value={m.recipe.id}>
                                      {m.recipe.title} ({m.matchPercent}% stocked)
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => setPickingSlot(null)}
                                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void handleSaveManualToday(mealType);
                                }}
                                className="flex items-center gap-2"
                              >
                                <input
                                  autoFocus
                                  type="text"
                                  maxLength={120}
                                  value={manualTitle}
                                  onChange={(e) => setManualTitle(e.target.value)}
                                  placeholder="Type meal name (e.g. Leftovers, takeout)..."
                                  className="flex-1 px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                                />
                                <button
                                  type="submit"
                                  disabled={!manualTitle.trim()}
                                  className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-40 rounded-lg cursor-pointer whitespace-nowrap"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPickingSlot(null)}
                                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </form>
                            )}
                          </div>
                        ) : slot ? (
                          <div className="mt-0.5 space-y-0.5">
                            {isManual ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openTodayPicker(mealType, slot)}
                                  className="font-display text-base font-semibold text-slate-900 hover:text-emerald-800 text-left transition-colors cursor-pointer"
                                >
                                  {slot.title}
                                </button>
                                <p className="text-xs text-slate-500">
                                  Custom entry
                                  {slot.customNote ? ` · ${slot.customNote}` : ''}
                                  {slot.sides ? ` · Sides: ${slot.sides}` : ''}
                                </p>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => recipe && setSelectedRecipe(recipe)}
                                  className="font-display text-base font-semibold text-slate-900 hover:text-emerald-800 text-left transition-colors cursor-pointer"
                                >
                                  {slot.title}
                                </button>
                                <p className="text-xs text-slate-500 tabular-nums">
                                  {recipe?.seasons &&
                                  recipe.seasons.length > 0 &&
                                  recipe.seasons.length < 4
                                    ? `${formatRecipeSeasons(recipe.seasons)} · `
                                    : ''}
                                  {slot.prepMinutes} min
                                  {match ? (
                                    <span
                                      className={
                                        match.matchPercent === 100
                                          ? ' text-emerald-700 font-medium'
                                          : match.matchPercent >= 60
                                            ? ' text-amber-700 font-medium'
                                            : ' text-slate-500'
                                      }
                                    >
                                      {' '}
                                      · {match.matchedRequired}/{match.totalRequired} ingredients stocked
                                    </span>
                                  ) : null}
                                </p>
                                {slot.sides && (
                                  <p className="text-xs text-slate-600 mt-0.5">
                                    <span className="font-medium text-slate-500">Sides:</span>{' '}
                                    {slot.sides}
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                        ) : (
                          <p className="text-sm text-slate-400 mt-0.5">
                            Unassigned
                          </p>
                        )}
                      </div>

                      {!isPicking && (
                        <div className="flex items-center gap-2 shrink-0">
                          {slot && recipe ? (
                            <>
                              <button
                                type="button"
                                onClick={() => setSelectedRecipe(recipe)}
                                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                              >
                                View
                              </button>
                              <button
                                type="button"
                                disabled={isLogging}
                                onClick={() => void handleMarkEaten(slotKey, recipe)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                              >
                                {isLogged ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Logged
                                  </>
                                ) : (
                                  <>
                                    <Utensils className="w-3.5 h-3.5" />
                                    {isLogging ? 'Saving...' : 'Mark Eaten'}
                                  </>
                                )}
                              </button>
                            </>
                          ) : slot && isManual ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openTodayPicker(mealType, slot)}
                                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleClearTodaySlot(slotKey)}
                                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 bg-slate-100 hover:bg-red-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                              >
                                Clear
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openTodayPicker(mealType)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Pick {SLOT_LABELS[mealType]}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Ready With What You Have */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Ready With What You Have
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Top meals matched to your current pantry, freezer, and fridge inventory.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('suggestions')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:text-emerald-900 cursor-pointer whitespace-nowrap shrink-0"
                >
                  All Matches
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {topPantrySuggestions.length === 0 ? (
                <div className="px-5 py-8 text-center">
                  <p className="text-sm text-slate-500">
                    Add recipes and pantry items to see live ingredient-matched suggestions here.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {topPantrySuggestions.map((m) => {
                    const totalMin = m.recipe.prepMinutes + m.recipe.cookMinutes;
                    return (
                      <div
                        key={m.recipe.id}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => setSelectedRecipe(m.recipe)}
                            className="font-medium text-sm text-slate-900 hover:text-emerald-800 text-left cursor-pointer"
                          >
                            {m.recipe.title}
                          </button>
                          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            <span
                              className={
                                m.matchPercent === 100
                                  ? 'text-emerald-700 font-semibold'
                                  : m.matchPercent >= 60
                                    ? 'text-amber-700 font-semibold'
                                    : 'text-slate-600'
                              }
                            >
                              {m.matchPercent}% stocked
                            </span>
                            {' · '}
                            {formatRecipeSeasons(m.recipe.seasons)}
                            {' · '}
                            {totalMin} min
                            {m.expiringMatches > 0 && (
                              <span className="text-amber-700 font-medium">
                                {' · '}Uses {m.expiringMatches} expiring
                              </span>
                            )}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleSlotSuggestedToday(m.recipe)}
                            className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Plan Today
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right Column (5 cols): Inventory Watchlist + Quick Actions */}
          <div className="lg:col-span-5 space-y-6">
            {/* Kitchen Watchlist */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Pantry &amp; Expiry Watchlist
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ingredients needing use soon or restocking.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:text-emerald-900 cursor-pointer whitespace-nowrap shrink-0"
                >
                  Inventory
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {inventory.length === 0 ? (
                <div className="px-5 py-8 text-center space-y-3">
                  <Package className="w-6 h-6 text-slate-400 mx-auto" />
                  <p className="text-sm text-slate-500">
                    No pantry, freezer, or fridge items tracked yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('inventory')}
                    className="px-3.5 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    Add Stock
                  </button>
                </div>
              ) : watchlistItems.length === 0 ? (
                <div className="px-5 py-6 text-sm text-slate-600 flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>All tracked pantry, freezer, and fridge items are fresh and stocked.</span>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {watchlistItems.slice(0, 6).map(({ item, statusText, tone }) => (
                    <div
                      key={item.id}
                      className="px-5 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          {item.name}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                          <span className="capitalize">{item.location}</span>
                          {' · '}
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              tone === 'red' ? 'text-red-700' : 'text-amber-700'
                            }`}
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            {statusText}
                          </span>
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => void adjustInventoryQuantity(item, 1)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
                      >
                        +1 {item.unit}
                      </button>
                    </div>
                  ))}
                  {watchlistItems.length > 6 && (
                    <div className="px-5 py-3 bg-slate-50/70">
                      <button
                        type="button"
                        onClick={() => onNavigate('inventory')}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer tabular-nums"
                      >
                        View all {watchlistItems.length} watchlist items
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Quick Shortcuts & Weekly Grocery Snapshot */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Quick Actions
                </h2>
              </div>

              <div className="divide-y divide-slate-100">
                <button
                  type="button"
                  onClick={() => openCreateModal(true)}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <BookOpen className="w-4 h-4 text-emerald-800 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">
                        Import Recipe from Text, URL, or PDF
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        Extract ingredients and steps automatically
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('drive')}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <FolderOpen className="w-4 h-4 text-emerald-800 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">
                        Browse Google Drive &ldquo;Recipes&rdquo;
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        Import shared family recipes from Drive
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Package className="w-4 h-4 text-emerald-800 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">
                        Update Pantry &amp; Freezer Stock
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        Adjust quantities or log groceries
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('planner')}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ShoppingBag className="w-4 h-4 text-emerald-800 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 tabular-nums">
                        Weekly Grocery List ({shoppingList.length} needed)
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {shoppingList.length === 0
                          ? 'Everything planned this week is already stocked'
                          : shoppingList
                              .slice(0, 4)
                              .map((i) => i.name)
                              .join(' · ')}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                {onOpenHousehold && (
                  <button
                    type="button"
                    onClick={onOpenHousehold}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Users className="w-4 h-4 text-emerald-800 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900">
                          Family Household Sharing
                        </p>
                        <p className="text-xs text-slate-500 truncate tabular-nums">
                          {household ? `${household.name} · ` : ''}
                          {householdMembers.length}{' '}
                          {householdMembers.length === 1 ? 'member' : 'members'} · Invite code or link
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      <RecipeDetailModal
        recipe={activeSelected}
        onClose={() => setSelectedRecipe(null)}
        onEdit={(r) => {
          setSelectedRecipe(null);
          setEditingRecipe(r);
          setRecipeModalImportOpen(false);
          setRecipeModalOpen(true);
        }}
      />

      <RecipeModal
        isOpen={recipeModalOpen}
        initialRecipe={editingRecipe}
        initialImportOpen={recipeModalImportOpen}
        onClose={() => {
          setRecipeModalOpen(false);
          setEditingRecipe(null);
          setRecipeModalImportOpen(false);
        }}
        onSave={async (input) => {
          if (editingRecipe) {
            await updateRecipe(editingRecipe.id, input);
          } else {
            await addRecipe(input);
          }
        }}
      />
    </div>
  );
}
