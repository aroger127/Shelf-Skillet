import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  ChefHat,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useKitchen } from '../context/KitchenContext';
import {
  computeRecipePantryMatch,
  formatRecipeSeasons,
  getOrderedDays,
  getSlotKey,
  getWeekStartDate,
} from '../lib/plannerEngine';
import type { DayKey, MealType, PlannerMealSlotType, Recipe } from '../types/kitchen';
import { RecipeDetailModal } from './RecipeDetailModal';
import { RecipeModal } from './RecipeModal';

export function PantrySuggestionsView({
  onOpenPlanner,
}: {
  onOpenPlanner: () => void;
}) {
  const {
    recipes,
    inventory,
    mealPlans,
    saveMealPlan,
    updateRecipe,
    weekStartsOn,
    loadStarterKitchen,
  } = useKitchen();

  const orderedDays = useMemo(() => getOrderedDays(weekStartsOn), [weekStartsOn]);

  const [mealFilter, setMealFilter] = useState<'all' | MealType>('all');
  const [onlyExpiring, setOnlyExpiring] = useState(false);
  const [minMatch, setMinMatch] = useState<number>(0);

  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [assignTarget, setAssignTarget] = useState<
    Record<string, { day: DayKey; meal: PlannerMealSlotType }>
  >({});
  const [assignedFeedback, setAssignedFeedback] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const rankedMatches = useMemo(() => {
    return recipes
      .filter((r) => mealFilter === 'all' || r.mealTypes.includes(mealFilter))
      .map((r) => computeRecipePantryMatch(r, inventory))
      .filter((m) => {
        if (onlyExpiring && m.expiringMatches === 0) return false;
        if (m.matchPercent < minMatch) return false;
        return true;
      })
      .sort((a, b) => {
        if (b.matchPercent !== a.matchPercent) return b.matchPercent - a.matchPercent;
        if (b.expiringMatches !== a.expiringMatches)
          return b.expiringMatches - a.expiringMatches;
        return a.missingIngredients.length - b.missingIngredients.length;
      });
  }, [recipes, inventory, mealFilter, onlyExpiring, minMatch]);

  const handleAssign = async (recipe: Recipe) => {
    const target = assignTarget[recipe.id] || {
      day: orderedDays[0].key,
      meal: (recipe.mealTypes.includes('dinner')
        ? 'dinner'
        : recipe.mealTypes[0] === 'breakfast'
          ? 'breakfast'
          : 'lunch') as PlannerMealSlotType,
    };

    const weekStart = getWeekStartDate(new Date(), weekStartsOn);
    const current = mealPlans[weekStart];
    const nextSlots = { ...(current?.slots || {}) };
    nextSlots[getSlotKey(target.day, target.meal)] = {
      recipeId: recipe.id,
      title: recipe.title,
      kind: recipe.kind,
      proteinType: recipe.proteinType,
      prepMinutes: recipe.prepMinutes + recipe.cookMinutes,
      locked: false,
      customNote: '',
    };
    await saveMealPlan(weekStart, nextSlots);
    const dayLabel = orderedDays.find((d) => d.key === target.day)?.label || target.day;
    setAssignedFeedback(`Scheduled "${recipe.title}" for ${dayLabel} ${target.meal}.`);
    setTimeout(() => setAssignedFeedback(null), 3500);
  };

  const activeSelected = selectedRecipe
    ? recipes.find((r) => r.id === selectedRecipe.id) || null
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Suggested Meals From Your Pantry
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Saved recipes ranked in real time by what is currently stocked in your pantry, freezer, and fridge.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenPlanner}
          className="px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          Open Weekly Planner
        </button>
      </div>

      {assignedFeedback && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-900 flex items-center justify-between gap-4">
          <span>{assignedFeedback}</span>
          <button
            type="button"
            onClick={onOpenPlanner}
            className="text-xs font-semibold text-emerald-800 underline cursor-pointer whitespace-nowrap"
          >
            View Week
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { label: 'All Coverage', val: 0 },
              { label: '60%+ In Stock', val: 60 },
              { label: '100% Ready', val: 100 },
            ].map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => setMinMatch(opt.val)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  minMatch === opt.val
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter suggestions by meal type"
            value={mealFilter}
            onChange={(e) => setMealFilter(e.target.value as 'all' | MealType)}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-700"
          >
            <option value="all">All Meal Types</option>
            <option value="breakfast">Breakfast</option>
            <option value="lunch">Lunch</option>
            <option value="dinner">Dinner</option>
          </select>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyExpiring}
              onChange={(e) => setOnlyExpiring(e.target.checked)}
              className="rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
            />
            Uses items expiring soon
          </label>
        </div>

        <span className="text-xs text-slate-500 tabular-nums">
          Showing {rankedMatches.length} matching meals
        </span>
      </div>

      {recipes.length === 0 || inventory.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center max-w-xl mx-auto">
          <ChefHat className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Add recipes and inventory to unlock pantry matching
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 mb-6">
            Once your recipes and pantry/freezer stock are recorded, we calculate exact ingredient coverage for every meal.
          </p>
          <button
            type="button"
            disabled={seeding}
            onClick={async () => {
              setSeeding(true);
              try {
                await loadStarterKitchen();
              } finally {
                setSeeding(false);
              }
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-emerald-800" />
            {seeding ? 'Loading Starter Kitchen...' : 'Load Starter Kitchen'}
          </button>
        </div>
      ) : rankedMatches.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-sm text-slate-600">
            No saved meals meet the current match threshold. Try lowering the coverage filter.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {rankedMatches.map((m) => {
            const totalMin = m.recipe.prepMinutes + m.recipe.cookMinutes;
            const currentTarget = assignTarget[m.recipe.id] || {
              day: orderedDays[0].key,
              meal: (m.recipe.mealTypes.includes('dinner')
                ? 'dinner'
                : m.recipe.mealTypes[0] === 'breakfast'
                  ? 'breakfast'
                  : 'lunch') as PlannerMealSlotType,
            };

            return (
              <div
                key={m.recipe.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
              >
                <div className="space-y-2.5 flex-1 min-w-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedRecipe(m.recipe)}
                      className="font-display text-lg font-semibold text-slate-900 hover:text-emerald-800 text-left cursor-pointer"
                    >
                      {m.recipe.title}
                    </button>
                    <span
                      className={`text-sm font-semibold tabular-nums ${
                        m.matchPercent === 100
                          ? 'text-emerald-700'
                          : m.matchPercent >= 60
                            ? 'text-amber-700'
                            : 'text-slate-600'
                      }`}
                    >
                      {m.matchPercent}% match ({m.matchedRequired}/{m.totalRequired} stocked)
                    </span>
                  </div>

                  <p className="text-xs text-slate-500 tabular-nums">
                    {formatRecipeSeasons(m.recipe.seasons)} ·{' '}
                    {totalMin} min · {m.recipe.proteinType}
                    {m.expiringMatches > 0 && (
                      <span className="text-amber-700 font-medium">
                        {' '}
                        · Uses {m.expiringMatches} expiring item
                        {m.expiringMatches > 1 ? 's' : ''}
                      </span>
                    )}
                  </p>

                  {/* Ingredient breakdown inline list */}
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1 text-xs">
                    {m.matchedItems.map((item, idx) => (
                      <span
                        key={idx}
                        className={`inline-flex items-center gap-1 ${
                          item.inStock
                            ? item.isExpiringSoon
                              ? 'text-amber-800 font-medium'
                              : 'text-emerald-800'
                            : item.ingredient.optional
                              ? 'text-slate-400'
                              : 'text-red-700'
                        }`}
                      >
                        {item.inStock ? (
                          item.isExpiringSoon ? (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          )
                        ) : (
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {item.ingredient.name}
                        {item.inventoryItem && (
                          <span className="text-slate-400">
                            ({item.inventoryItem.location})
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Quick schedule control */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                  <select
                    aria-label="Day of week"
                    value={currentTarget.day}
                    onChange={(e) =>
                      setAssignTarget((prev) => ({
                        ...prev,
                        [m.recipe.id]: {
                          ...currentTarget,
                          day: e.target.value as DayKey,
                        },
                      }))
                    }
                    className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {orderedDays.map((d) => (
                      <option key={d.key} value={d.key}>
                        {d.short}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Meal slot"
                    value={currentTarget.meal}
                    onChange={(e) =>
                      setAssignTarget((prev) => ({
                        ...prev,
                        [m.recipe.id]: {
                          ...currentTarget,
                          meal: e.target.value as PlannerMealSlotType,
                        },
                      }))
                    }
                    className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="breakfast">Breakfast</option>
                    <option value="lunch">Lunch</option>
                    <option value="dinner">Dinner</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleAssign(m.recipe)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" />
                    Schedule
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <RecipeDetailModal
        recipe={activeSelected}
        onClose={() => setSelectedRecipe(null)}
        onEdit={(r) => {
          setSelectedRecipe(null);
          setEditingRecipe(r);
          setModalOpen(true);
        }}
      />

      <RecipeModal
        isOpen={modalOpen}
        initialRecipe={editingRecipe}
        onClose={() => {
          setModalOpen(false);
          setEditingRecipe(null);
        }}
        onSave={async (input) => {
          if (editingRecipe) {
            await updateRecipe(editingRecipe.id, input);
          }
        }}
      />
    </div>
  );
}
