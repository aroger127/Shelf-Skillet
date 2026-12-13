import { useMemo, useState } from 'react';
import { BookOpen, Heart, Plus, Search, Sparkles, UtensilsCrossed } from 'lucide-react';
import { useKitchen } from '../context/KitchenContext';
import {
  computeRecipePantryMatch,
  formatRecipeSeasons,
  getCurrentSeason,
  getRecipeSeasonMatch,
  getSeasonLabel,
  SEASON_OPTIONS,
} from '../lib/plannerEngine';
import type { MealType, Recipe, Season } from '../types/kitchen';
import { RecipeDetailModal } from './RecipeDetailModal';
import { RecipeModal } from './RecipeModal';

type SeasonFilter = 'all' | Season | 'favorites';
type ReadinessFilter = 'all' | 'ready' | 'mostly';

export function RecipesView() {
  const {
    recipes,
    inventory,
    addRecipe,
    updateRecipe,
    toggleRecipeFavorite,
    updateRecipeSeasons,
    loadStarterKitchen,
  } = useKitchen();

  const currentSeason = useMemo(() => getCurrentSeason(new Date()), []);
  const currentSeasonLabel = getSeasonLabel(currentSeason);

  const [seasonFilter, setSeasonFilter] = useState<SeasonFilter>('all');
  const [seasonalSort, setSeasonalSort] = useState(false);
  const [mealFilter, setMealFilter] = useState<'all' | MealType>('all');
  const [readinessFilter, setReadinessFilter] = useState<ReadinessFilter>('all');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [openWithImport, setOpenWithImport] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [seeding, setSeeding] = useState(false);

  const enriched = useMemo(() => {
    return recipes.map((r) => ({
      recipe: r,
      match: computeRecipePantryMatch(r, inventory),
    }));
  }, [recipes, inventory]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const result = enriched.filter(({ recipe, match }) => {
      if (seasonFilter === 'favorites' && !recipe.isFavorite) return false;
      if (
        seasonFilter !== 'all' &&
        seasonFilter !== 'favorites' &&
        !(recipe.seasons || []).includes(seasonFilter)
      ) {
        return false;
      }
      if (mealFilter !== 'all' && !recipe.mealTypes.includes(mealFilter)) return false;
      if (readinessFilter === 'ready' && match.matchPercent < 100) return false;
      if (readinessFilter === 'mostly' && match.matchPercent < 70) return false;

      if (q) {
        const hay = [
          recipe.title,
          recipe.cuisine,
          recipe.proteinType,
          ...(recipe.seasons || []),
          ...recipe.tags,
          ...recipe.ingredients.map((i) => i.name),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (seasonalSort) {
      const rankFor = (recipe: Recipe) => {
        const m = getRecipeSeasonMatch(recipe, currentSeason);
        if (m.matches && m.source === 'explicit') return 0;
        if (m.matches && m.source === 'inferred') return 1;
        if (m.source === 'neutral') return 2;
        return 3;
      };
      result.sort((a, b) => {
        const diff = rankFor(a.recipe) - rankFor(b.recipe);
        if (diff !== 0) return diff;
        return a.recipe.title.localeCompare(b.recipe.title);
      });
    }

    return result;
  }, [
    enriched,
    seasonFilter,
    seasonalSort,
    currentSeason,
    mealFilter,
    readinessFilter,
    search,
  ]);

  const activeSelectedRecipe = selectedRecipe
    ? recipes.find((r) => r.id === selectedRecipe.id) || null
    : null;

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await loadStarterKitchen();
    } finally {
      setSeeding(false);
    }
  };

  const handleToggleCardSeason = async (recipe: Recipe, season: Season) => {
    const current = Array.isArray(recipe.seasons) ? recipe.seasons : [];
    const next = current.includes(season)
      ? current.filter((s) => s !== season)
      : [...current, season];
    await updateRecipeSeasons(recipe, next);
  };

  return (
    <div className="space-y-6">
      {/* Header & Primary Action */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Recipes
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Your permanent record of saved recipes, seasonal tags, and live pantry match.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setEditingRecipe(null);
              setOpenWithImport(true);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4 text-emerald-800" />
            Import Text / URL / PDF
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingRecipe(null);
              setOpenWithImport(false);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Recipe
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: `All (${recipes.length})` },
                ...SEASON_OPTIONS.map((s) => ({
                  id: s.value,
                  label: `${s.label} (${recipes.filter((r) => (r.seasons || []).includes(s.value)).length})`,
                })),
                { id: 'favorites', label: 'Favorites' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSeasonFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  seasonFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-pressed={seasonalSort}
            onClick={() => setSeasonalSort((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              seasonalSort
                ? 'bg-emerald-800 text-white border-emerald-800'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {seasonalSort
              ? `Seasonal Sort: ${currentSeasonLabel} First`
              : `Seasonal Sort (${currentSeasonLabel})`}
          </button>

          <select
            aria-label="Filter by meal slot"
            value={mealFilter}
            onChange={(e) => setMealFilter(e.target.value as 'all' | MealType)}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-emerald-800"
          >
            <option value="all">All Meals</option>
            <option value="breakfast">Breakfast</option>
            <option value="lunch">Lunch</option>
            <option value="dinner">Dinner</option>
            <option value="snack">Snack</option>
          </select>

          <select
            aria-label="Filter by pantry readiness"
            value={readinessFilter}
            onChange={(e) => setReadinessFilter(e.target.value as ReadinessFilter)}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-emerald-800"
          >
            <option value="all">Any Pantry Match</option>
            <option value="mostly">70%+ In Stock</option>
            <option value="ready">100% Ready to Cook</option>
          </select>
        </div>

        <div className="relative w-full xl:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search dishes, ingredients, cuisine..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
          />
        </div>
      </div>

      {/* Empty State */}
      {recipes.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center max-w-xl mx-auto">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Your recipe book is empty
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 mb-6">
            Add your own favorite meals, or load a starter kitchen with 8 balanced recipes and 20 pantry &amp; freezer staples to explore right away.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setEditingRecipe(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add First Recipe
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeed()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-emerald-800" />
              {seeding ? 'Loading Starter Kitchen...' : 'Load Starter Kitchen'}
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-sm font-medium text-slate-800">
            No recipes match your current filters.
          </p>
          <button
            type="button"
            onClick={() => {
              setSeasonFilter('all');
              setSeasonalSort(false);
              setMealFilter('all');
              setReadinessFilter('all');
              setSearch('');
            }}
            className="mt-3 text-xs font-medium text-emerald-800 hover:underline cursor-pointer"
          >
            Reset all filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map(({ recipe, match }) => {
            const totalMin = recipe.prepMinutes + recipe.cookMinutes;
            const showPhoto = Boolean(recipe.imageUrl) && !failedImages[recipe.id];
            const mealLabel = recipe.mealTypes
              .map((m) => m.charAt(0).toUpperCase() + m.slice(1))
              .join(', ');
            const recipeSeasons = Array.isArray(recipe.seasons) ? recipe.seasons : [];

            return (
              <article
                key={recipe.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col hover:border-slate-300 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => setSelectedRecipe(recipe)}
                  className="text-left block w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                >
                  {showPhoto ? (
                    <div className="aspect-[4/3] w-full bg-slate-100 overflow-hidden">
                      <img
                        src={recipe.imageUrl}
                        alt={recipe.title}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [recipe.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="aspect-[4/3] w-full bg-slate-50 border-b border-slate-100 p-5 flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>{formatRecipeSeasons(recipeSeasons)}</span>
                        <span className="tabular-nums">{totalMin} min</span>
                      </div>
                      <div className="space-y-2">
                        <UtensilsCrossed className="w-6 h-6 text-emerald-800/70" />
                        <p className="font-display text-lg font-semibold text-slate-800 line-clamp-2">
                          {recipe.title}
                        </p>
                      </div>
                      <p className="text-xs text-slate-500 truncate">
                        {recipe.ingredients.map((i) => i.name).join(', ')}
                      </p>
                    </div>
                  )}
                </button>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-2.5">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedRecipe(recipe)}
                          className="text-left font-display text-base font-semibold text-slate-900 hover:text-emerald-800 transition-colors cursor-pointer line-clamp-1"
                        >
                          {recipe.title}
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleRecipeFavorite(recipe)}
                          className={`p-1 rounded transition-colors cursor-pointer shrink-0 ${
                            recipe.isFavorite
                              ? 'text-amber-600'
                              : 'text-slate-300 hover:text-slate-600'
                          }`}
                          aria-label={recipe.isFavorite ? 'Unfavorite' : 'Favorite'}
                        >
                          <Heart
                            className={`w-4 h-4 ${recipe.isFavorite ? 'fill-current' : ''}`}
                          />
                        </button>
                      </div>

                      <p className="text-xs text-slate-500 mt-1 tabular-nums truncate">
                        {mealLabel} · {totalMin} min · {recipe.proteinType}
                      </p>
                    </div>

                    {/* Multi-select Seasons on card */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className="font-medium">Seasons</span>
                        <span>
                          {recipeSeasons.length === 0 || recipeSeasons.length === 4
                            ? 'Year-round'
                            : formatRecipeSeasons(recipeSeasons)}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {SEASON_OPTIONS.map((opt) => {
                          const active = recipeSeasons.includes(opt.value);
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              aria-pressed={active}
                              onClick={() => void handleToggleCardSeason(recipe, opt.value)}
                              className={`px-2 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                                active
                                  ? 'bg-emerald-800 text-white border-emerald-800'
                                  : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-medium tabular-nums ${
                        match.matchPercent === 100
                          ? 'text-emerald-700'
                          : match.matchPercent >= 60
                            ? 'text-amber-700'
                            : 'text-slate-600'
                      }`}
                    >
                      {match.matchedRequired}/{match.totalRequired} in pantry (
                      {match.matchPercent}%)
                    </span>

                    <span className="text-slate-400 tabular-nums">
                      Eaten {recipe.timesEaten}×
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <RecipeModal
        isOpen={modalOpen}
        initialRecipe={editingRecipe}
        initialImportOpen={openWithImport}
        onClose={() => {
          setModalOpen(false);
          setOpenWithImport(false);
          setEditingRecipe(null);
        }}
        onSave={async (input) => {
          if (editingRecipe) {
            await updateRecipe(editingRecipe.id, input);
          } else {
            await addRecipe(input);
          }
        }}
      />

      <RecipeDetailModal
        recipe={activeSelectedRecipe}
        onClose={() => setSelectedRecipe(null)}
        onEdit={(r) => {
          setSelectedRecipe(null);
          setEditingRecipe(r);
          setModalOpen(true);
        }}
      />
    </div>
  );
}
