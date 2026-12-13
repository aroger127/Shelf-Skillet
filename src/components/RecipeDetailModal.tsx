import { useMemo, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  Clock,
  Edit3,
  Heart,
  Trash2,
  Utensils,
  X,
  XCircle,
} from 'lucide-react';
import { useKitchen } from '../context/KitchenContext';
import {
  computeRecipePantryMatch,
  formatRecipeSeasons,
  getOrderedDays,
  getSlotKey,
  getWeekStartDate,
  SEASON_OPTIONS,
} from '../lib/plannerEngine';
import type { DayKey, PlannerMealSlotType, Recipe, Season } from '../types/kitchen';

interface RecipeDetailModalProps {
  recipe: Recipe | null;
  onClose: () => void;
  onEdit: (recipe: Recipe) => void;
}

export function RecipeDetailModal({
  recipe,
  onClose,
  onEdit,
}: RecipeDetailModalProps) {
  const {
    inventory,
    mealPlans,
    saveMealPlan,
    logRecipeEaten,
    toggleRecipeFavorite,
    updateRecipeSeasons,
    deleteRecipe,
    weekStartsOn,
  } = useKitchen();

  const orderedDays = useMemo(() => getOrderedDays(weekStartsOn), [weekStartsOn]);
  const [deductStock, setDeductStock] = useState(true);
  const [logging, setLogging] = useState(false);
  const [loggedSuccess, setLoggedSuccess] = useState(false);
  const [schedDay, setSchedDay] = useState<DayKey>(orderedDays[0].key);
  const [schedMeal, setSchedMeal] = useState<PlannerMealSlotType>('dinner');
  const [schedFeedback, setSchedFeedback] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!recipe) return null;

  const match = computeRecipePantryMatch(recipe, inventory);
  const totalTime = recipe.prepMinutes + recipe.cookMinutes;

  const handleLogEaten = async () => {
    setLogging(true);
    try {
      await logRecipeEaten(recipe, deductStock);
      setLoggedSuccess(true);
      setTimeout(() => setLoggedSuccess(false), 2500);
    } finally {
      setLogging(false);
    }
  };

  const handleScheduleToThisWeek = async () => {
    const weekStart = getWeekStartDate(new Date(), weekStartsOn);
    const existing = mealPlans[weekStart];
    const nextSlots = { ...(existing?.slots || {}) };
    const slotKey = getSlotKey(schedDay, schedMeal);
    nextSlots[slotKey] = {
      recipeId: recipe.id,
      title: recipe.title,
      kind: recipe.kind,
      proteinType: recipe.proteinType,
      prepMinutes: totalTime,
      locked: false,
      customNote: '',
    };
    await saveMealPlan(weekStart, nextSlots);
    const dayLabel = orderedDays.find((d) => d.key === schedDay)?.label || schedDay;
    setSchedFeedback(`Added to ${dayLabel} ${schedMeal}`);
    setTimeout(() => setSchedFeedback(null), 2500);
  };

  const handleDelete = async () => {
    await deleteRecipe(recipe.id);
    setConfirmDelete(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-slate-500">
              {formatRecipeSeasons(recipe.seasons)} · {recipe.cuisine} · {recipe.proteinType}
            </p>
            <h2
              id="detail-title"
              className="font-display text-xl font-bold text-slate-900 truncate"
            >
              {recipe.title}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void toggleRecipeFavorite(recipe)}
              className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                recipe.isFavorite
                  ? 'border-amber-300 bg-amber-50 text-amber-700'
                  : 'border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50'
              }`}
              aria-label={recipe.isFavorite ? 'Remove favorite' : 'Mark favorite'}
            >
              <Heart className={`w-4 h-4 ${recipe.isFavorite ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onEdit(recipe)}
              className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
              aria-label="Edit entry"
            >
              <Edit3 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {recipe.imageUrl && (
            <div className="rounded-lg overflow-hidden border border-slate-200 aspect-[16/9] max-h-64 w-full bg-slate-100">
              <img
                src={recipe.imageUrl}
                alt={recipe.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          )}

          {/* Summary metadata row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-slate-200">
            <div>
              <p className="text-xs text-slate-500">Total Time</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                {totalTime} min
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Servings</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
                {recipe.servings} portions
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Pantry Readiness</p>
              <p
                className={`text-sm font-semibold mt-0.5 tabular-nums ${
                  match.matchPercent === 100
                    ? 'text-emerald-700'
                    : match.matchPercent >= 60
                      ? 'text-amber-700'
                      : 'text-slate-700'
                }`}
              >
                {match.matchedRequired}/{match.totalRequired} stocked ({match.matchPercent}%)
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Times Eaten</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
                {recipe.timesEaten} logged
              </p>
            </div>
          </div>

          {/* Interactive Seasons Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <p className="text-xs font-medium text-slate-700">Seasons</p>
              <p className="text-[11px] text-slate-500">
                Select one or more seasons, or leave unselected for year-round.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {SEASON_OPTIONS.map((opt) => {
                const active = (recipe.seasons || []).includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      const cur: Season[] = Array.isArray(recipe.seasons)
                        ? recipe.seasons
                        : [];
                      const next = cur.includes(opt.value)
                        ? cur.filter((s) => s !== opt.value)
                        : [...cur, opt.value];
                      void updateRecipeSeasons(recipe, next);
                    }}
                    className={`px-3 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-emerald-800 text-white border-emerald-800'
                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Ingredients with live pantry/freezer check */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            <div className="md:col-span-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Ingredients vs. Inventory
              </h3>
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {match.matchedItems.map((m, idx) => (
                  <li
                    key={idx}
                    className="px-3.5 py-2.5 flex items-start justify-between gap-3 text-sm"
                  >
                    <div>
                      <p className="font-medium text-slate-900">
                        {m.ingredient.name}
                        {m.ingredient.optional && (
                          <span className="text-xs font-normal text-slate-400 ml-1">
                            (optional)
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {m.ingredient.quantity} {m.ingredient.unit}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      {m.inStock && m.inventoryItem ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {m.inventoryItem.location.charAt(0).toUpperCase() +
                            m.inventoryItem.location.slice(1)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
                          <XCircle className="w-3.5 h-3.5" />
                          Missing
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="md:col-span-7 space-y-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-2.5">
                  Method
                </h3>
                {recipe.steps.length > 0 ? (
                  <ol className="space-y-3">
                    {recipe.steps.map((step, i) => (
                      <li key={i} className="flex items-start gap-3 text-sm text-slate-700 leading-relaxed">
                        <span className="font-mono text-xs text-slate-400 pt-1 tabular-nums shrink-0">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-sm text-slate-500">
                    No preparation steps recorded.
                  </p>
                )}
              </div>

              {recipe.notes && (
                <div className="pt-4 border-t border-slate-200">
                  <h4 className="text-xs font-semibold text-slate-500 mb-1">Notes</h4>
                  <p className="text-sm text-slate-700 leading-relaxed">{recipe.notes}</p>
                </div>
              )}
            </div>
          </div>

          {/* Actions Bar: Log Eaten + Add to Week */}
          <div className="pt-5 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">
                  Record Meal Eaten
                </span>
                {loggedSuccess && (
                  <span className="text-xs font-medium text-emerald-700">
                    Logged!
                  </span>
                )}
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deductStock}
                  onChange={(e) => setDeductStock(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
                />
                Deduct matched ingredients from pantry &amp; freezer
              </label>
              <button
                type="button"
                disabled={logging}
                onClick={() => void handleLogEaten()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <Utensils className="w-4 h-4" />
                {logging ? 'Recording...' : 'Log Eaten Today'}
              </button>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">
                  Schedule This Week
                </span>
                {schedFeedback && (
                  <span className="text-xs font-medium text-emerald-700">
                    {schedFeedback}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={schedDay}
                  onChange={(e) => setSchedDay(e.target.value as DayKey)}
                  className="px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {orderedDays.map((d) => (
                    <option key={d.key} value={d.key}>
                      {d.label}
                    </option>
                  ))}
                </select>
                <select
                  value={schedMeal}
                  onChange={(e) => setSchedMeal(e.target.value as PlannerMealSlotType)}
                  className="px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="breakfast">Breakfast</option>
                  <option value="lunch">Lunch</option>
                  <option value="dinner">Dinner</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => void handleScheduleToThisWeek()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <CalendarPlus className="w-4 h-4" />
                Add to Weekly Plan
              </button>
            </div>
          </div>

          {/* Delete */}
          <div className="pt-2 flex items-center justify-between">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:text-red-800 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Entry
              </button>
            ) : (
              <div className="flex items-center gap-3">
                <span className="text-xs text-red-700 font-medium">
                  Permanently delete this entry?
                </span>
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="px-3 py-1 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-3 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
