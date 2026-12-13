import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  Plus,
  Printer,
  ShoppingBag,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { useKitchen } from '../context/KitchenContext';
import { downloadMealPlanIcs } from '../lib/calendarExport';
import {
  exportGroceryListToGoogleSheets,
  exportMealPlanToGoogleSheets,
  SheetsAuthError,
  type ExportedGrocerySheet,
  type ExportedMealCalendarSheet,
} from '../lib/sheetsApi';
import {
  buildShoppingListForPlan,
  computeRecipePantryMatch,
  DEFAULT_CRITERIA,
  formatDayDate,
  formatRecipeSeasons,
  formatWeekRange,
  generateRandomizedMealPlan,
  getCurrentSeason,
  getEffectiveSlotsForDay,
  getOrderedDays,
  getSeasonLabel,
  getSeasonMonthsLabel,
  getSlotKey,
  getWeekStartDate,
  shiftWeekStart,
} from '../lib/plannerEngine';
import type {
  DayKey,
  MealPlanSlot,
  PlannerMealSlotType,
  RandomizerCriteria,
  Recipe,
  SeasonalSortMode,
  StorageLocation,
} from '../types/kitchen';
import { RecipeDetailModal } from './RecipeDetailModal';
import { RecipeModal } from './RecipeModal';

const SLOT_LABELS: Record<PlannerMealSlotType, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
};

export function PlannerView() {
  const {
    recipes,
    inventory,
    mealPlans,
    saveMealPlan,
    updateRecipe,
    addInventoryItem,
    weekStartsOn,
    setWeekStartsOn,
    driveAccessToken,
    connectGoogleDrive,
    clearDriveToken,
    loadStarterKitchen,
  } = useKitchen();

  const [weekStart, setWeekStart] = useState(() =>
    getWeekStartDate(new Date(), weekStartsOn)
  );
  const prevWeekStartsOnRef = useRef(weekStartsOn);

  useEffect(() => {
    const prevStart = prevWeekStartsOnRef.current;
    if (prevStart === weekStartsOn) return;
    prevWeekStartsOnRef.current = weekStartsOn;

    setWeekStart((currentWeekStart) => {
      const prevCurrentWeek = getWeekStartDate(new Date(), prevStart);
      if (currentWeekStart === prevCurrentWeek) {
        return getWeekStartDate(new Date(), weekStartsOn);
      }
      const mid = new Date(currentWeekStart + 'T00:00:00');
      mid.setDate(mid.getDate() + 3);
      return getWeekStartDate(mid, weekStartsOn);
    });
  }, [weekStartsOn]);

  const orderedDays = useMemo(() => getOrderedDays(weekStartsOn), [weekStartsOn]);
  const targetSeasonDate = useMemo(() => {
    const d = new Date(weekStart + 'T12:00:00');
    if (Number.isNaN(d.getTime())) return new Date();
    d.setDate(d.getDate() + 3);
    return d;
  }, [weekStart]);
  const activeSeason = useMemo(() => getCurrentSeason(targetSeasonDate), [targetSeasonDate]);
  const activeSeasonLabel = getSeasonLabel(activeSeason);
  const activeSeasonMonths = getSeasonMonthsLabel(activeSeason);
  const [showCriteria, setShowCriteria] = useState(true);
  const [showGroceryModal, setShowGroceryModal] = useState(false);
  const [ignorePantryForGrocery, setIgnorePantryForGrocery] = useState(false);
  const [randomizing, setRandomizing] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);
  const [recipeModalOpen, setRecipeModalOpen] = useState(false);
  const [assigningSlotKey, setAssigningSlotKey] = useState<string | null>(null);
  const [pickerMode, setPickerMode] = useState<'recipe' | 'manual'>('recipe');
  const [manualTitle, setManualTitle] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [editingSidesKey, setEditingSidesKey] = useState<string | null>(null);
  const [slotSidesDraft, setSlotSidesDraft] = useState('');
  const [newWeeklySide, setNewWeeklySide] = useState('');
  const [exportingSheet, setExportingSheet] = useState(false);
  const [exportedSheet, setExportedSheet] = useState<ExportedGrocerySheet | null>(null);
  const [sheetsError, setSheetsError] = useState<string | null>(null);
  const [sheetsNeedsReconnect, setSheetsNeedsReconnect] = useState(false);

  const [showCalendarExportModal, setShowCalendarExportModal] = useState(false);
  const [exportingCalendarSheet, setExportingCalendarSheet] = useState(false);
  const [exportedCalendarSheet, setExportedCalendarSheet] =
    useState<ExportedMealCalendarSheet | null>(null);
  const [calendarSheetError, setCalendarSheetError] = useState<string | null>(null);
  const [calendarSheetNeedsReconnect, setCalendarSheetNeedsReconnect] = useState(false);
  const [icsFeedback, setIcsFeedback] = useState<string | null>(null);

  const activePlan = mealPlans[weekStart];
  const slots = activePlan?.slots || {};
  const weeklySides = useMemo(
    () => activePlan?.weeklySides || [],
    [activePlan?.weeklySides]
  );
  const [criteriaOverrides, setCriteriaOverrides] = useState<
    Record<string, RandomizerCriteria>
  >({});

  const savedCriteria: RandomizerCriteria = useMemo(
    () =>
      activePlan?.criteria
        ? { ...DEFAULT_CRITERIA, ...activePlan.criteria }
        : DEFAULT_CRITERIA,
    [activePlan]
  );

  const criteria: RandomizerCriteria = criteriaOverrides[weekStart] || savedCriteria;

  const recipeMap = useMemo(
    () => new Map(recipes.map((r) => [r.id, r])),
    [recipes]
  );

  const matchMap = useMemo(() => {
    const m = new Map<string, ReturnType<typeof computeRecipePantryMatch>>();
    for (const r of recipes) {
      m.set(r.id, computeRecipePantryMatch(r, inventory));
    }
    return m;
  }, [recipes, inventory]);

  const shoppingList = useMemo(
    () => buildShoppingListForPlan(slots, recipes, inventory),
    [slots, recipes, inventory]
  );

  const fullShoppingList = useMemo(
    () => buildShoppingListForPlan(slots, recipes, inventory, { ignorePantry: true }),
    [slots, recipes, inventory]
  );

  const displayedGroceryList = ignorePantryForGrocery ? fullShoppingList : shoppingList;

  const visibleSlotTypes = useMemo(() => {
    const ordered: PlannerMealSlotType[] = ['breakfast', 'lunch', 'dinner'];
    return ordered.filter((slotType) =>
      orderedDays.some((d) => getEffectiveSlotsForDay(criteria, d.key).includes(slotType))
    );
  }, [criteria, orderedDays]);

  const calendarExportRowTypes = useMemo(() => {
    const ordered: PlannerMealSlotType[] = ['breakfast', 'lunch', 'dinner'];
    const filtered = ordered.filter(
      (slotType) =>
        visibleSlotTypes.includes(slotType) ||
        orderedDays.some((d) => Boolean(slots[getSlotKey(d.key, slotType)]))
    );
    return filtered.length > 0 ? filtered : (['dinner'] as PlannerMealSlotType[]);
  }, [visibleSlotTypes, orderedDays, slots]);

  const totalEnabledSlots = useMemo(
    () =>
      orderedDays.reduce(
        (sum, d) => sum + getEffectiveSlotsForDay(criteria, d.key).length,
        0
      ),
    [criteria, orderedDays]
  );

  const updateCriteria = (patch: Partial<RandomizerCriteria>) => {
    setCriteriaOverrides((prev) => ({
      ...prev,
      [weekStart]: { ...criteria, ...patch },
    }));
  };

  const toggleActiveSlotType = (slotType: PlannerMealSlotType) => {
    if (slotType === 'dinner') return; // Dinner stays as the anchor slot
    const exists = criteria.activeSlots.includes(slotType);
    const nextActive = exists
      ? criteria.activeSlots.filter((s) => s !== slotType)
      : (['breakfast', 'lunch', 'dinner'] as PlannerMealSlotType[]).filter(
          (s) => s === slotType || criteria.activeSlots.includes(s)
        );

    // Sync any existing per-day overrides for this meal type
    let nextDaySlots = criteria.daySlots;
    if (criteria.daySlots) {
      const updated: Partial<Record<DayKey, PlannerMealSlotType[]>> = {};
      for (const d of orderedDays) {
        const current = getEffectiveSlotsForDay(criteria, d.key);
        const toggled = exists
          ? current.filter((s) => s !== slotType)
          : (['breakfast', 'lunch', 'dinner'] as PlannerMealSlotType[]).filter(
              (s) => s === slotType || current.includes(s)
            );
        updated[d.key] = toggled.length > 0 ? toggled : ['dinner'];
      }
      nextDaySlots = updated;
    }

    updateCriteria({
      activeSlots: nextActive.length > 0 ? nextActive : ['dinner'],
      ...(nextDaySlots ? { daySlots: nextDaySlots } : {}),
    });
  };

  const handleToggleDaySlot = async (
    dayKey: DayKey,
    slotType: 'breakfast' | 'lunch'
  ) => {
    const currentDaySlots = getEffectiveSlotsForDay(criteria, dayKey);
    const isEnabled = currentDaySlots.includes(slotType);
    const nextDaySlots = isEnabled
      ? currentDaySlots.filter((s) => s !== slotType)
      : (['breakfast', 'lunch', 'dinner'] as PlannerMealSlotType[]).filter(
          (s) => s === slotType || currentDaySlots.includes(s)
        );

    const safeDaySlots: PlannerMealSlotType[] =
      nextDaySlots.length > 0 ? nextDaySlots : ['dinner'];

    const nextDaySlotsMap: Partial<Record<DayKey, PlannerMealSlotType[]>> = {
      ...(criteria.daySlots || {}),
      [dayKey]: safeDaySlots,
    };

    const nextCriteria: RandomizerCriteria = {
      ...criteria,
      daySlots: nextDaySlotsMap,
    };

    const nextSlots = { ...slots };
    if (isEnabled) {
      delete nextSlots[getSlotKey(dayKey, slotType)];
      if (assigningSlotKey === getSlotKey(dayKey, slotType)) {
        setAssigningSlotKey(null);
      }
    }

    setCriteriaOverrides((prev) => ({
      ...prev,
      [weekStart]: nextCriteria,
    }));
    await saveMealPlan(weekStart, nextSlots, nextCriteria);
  };

  const handleRandomizeWeek = async () => {
    if (recipes.length === 0) return;
    setRandomizing(true);
    try {
      const nextSlots = generateRandomizedMealPlan(
        recipes,
        inventory,
        slots,
        criteria,
        weekStartsOn,
        targetSeasonDate
      );
      await saveMealPlan(weekStart, nextSlots, criteria);
    } finally {
      setRandomizing(false);
    }
  };

  const handleToggleLock = async (slotKey: string) => {
    const existing = slots[slotKey];
    if (!existing) return;
    const nextSlots: Record<string, MealPlanSlot> = {
      ...slots,
      [slotKey]: { ...existing, locked: !existing.locked },
    };
    await saveMealPlan(weekStart, nextSlots);
  };

  const handleClearSlot = async (slotKey: string) => {
    const nextSlots = { ...slots };
    delete nextSlots[slotKey];
    await saveMealPlan(weekStart, nextSlots);
  };

  const handleClearUnlocked = async () => {
    const kept: Record<string, MealPlanSlot> = {};
    for (const [k, v] of Object.entries(slots)) {
      if (v && v.locked) kept[k] = v;
    }
    await saveMealPlan(weekStart, kept);
  };

  const openSlotPicker = (slotKey: string, existingSlot?: MealPlanSlot) => {
    if (assigningSlotKey === slotKey) {
      setAssigningSlotKey(null);
      return;
    }
    const startManual =
      existingSlot?.kind === 'manual' || recipes.length === 0;
    setPickerMode(startManual ? 'manual' : 'recipe');
    setManualTitle(existingSlot?.kind === 'manual' ? existingSlot.title : '');
    setManualNote(existingSlot?.kind === 'manual' ? existingSlot.customNote || '' : '');
    setAssigningSlotKey(slotKey);
  };

  const handleAssignRecipeToSlot = async (slotKey: string, recipeId: string) => {
    const r = recipeMap.get(recipeId);
    if (!r) return;
    const prevSlot = slots[slotKey];
    const nextSlots: Record<string, MealPlanSlot> = {
      ...slots,
      [slotKey]: {
        recipeId: r.id,
        title: r.title,
        kind: r.kind,
        proteinType: r.proteinType,
        prepMinutes: r.prepMinutes + r.cookMinutes,
        locked: prevSlot?.locked ?? false,
        customNote: '',
        ...(prevSlot?.sides ? { sides: prevSlot.sides } : {}),
      },
    };
    setAssigningSlotKey(null);
    await saveMealPlan(weekStart, nextSlots);
  };

  const handleSaveManualSlot = async (slotKey: string) => {
    const trimmedTitle = manualTitle.trim();
    if (!trimmedTitle) return;
    const prevSlot = slots[slotKey];
    const nextSlots: Record<string, MealPlanSlot> = {
      ...slots,
      [slotKey]: {
        recipeId: '__manual__',
        title: trimmedTitle.slice(0, 120),
        kind: 'manual',
        proteinType: 'other',
        prepMinutes: 0,
        locked: prevSlot?.locked ?? false,
        customNote: manualNote.trim().slice(0, 200),
        ...(prevSlot?.sides ? { sides: prevSlot.sides } : {}),
      },
    };
    setAssigningSlotKey(null);
    setManualTitle('');
    setManualNote('');
    await saveMealPlan(weekStart, nextSlots);
  };

  const openSlotSidesEditor = (slotKey: string, currentSides = '') => {
    setEditingSidesKey(slotKey);
    setSlotSidesDraft(currentSides);
  };

  const handleSaveSlotSides = async (slotKey: string, nextSidesValue?: string) => {
    const existing = slots[slotKey];
    if (!existing) return;
    const cleaned = (nextSidesValue ?? slotSidesDraft).trim().slice(0, 180);
    const updatedSlot: MealPlanSlot = { ...existing };
    if (cleaned) {
      updatedSlot.sides = cleaned;
    } else {
      delete updatedSlot.sides;
    }
    const nextSlots: Record<string, MealPlanSlot> = {
      ...slots,
      [slotKey]: updatedSlot,
    };
    setEditingSidesKey(null);
    setSlotSidesDraft('');
    await saveMealPlan(weekStart, nextSlots);
  };

  const handleAddWeeklySide = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newWeeklySide.trim().slice(0, 120);
    if (!trimmed) return;
    if (weeklySides.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setNewWeeklySide('');
      return;
    }
    const nextSides = [...weeklySides, trimmed].slice(0, 25);
    setNewWeeklySide('');
    await saveMealPlan(weekStart, slots, undefined, nextSides);
  };

  const handleRemoveWeeklySide = async (sideName: string) => {
    const nextSides = weeklySides.filter((s) => s !== sideName);
    await saveMealPlan(weekStart, slots, undefined, nextSides);
  };

  const handleAttachSideToSlot = async (sideName: string, slotKey: string) => {
    const target = slots[slotKey];
    if (!target || !sideName) return;
    const current = (target.sides || '').trim();
    const parts = current
      ? current.split(',').map((p) => p.trim()).filter(Boolean)
      : [];
    if (!parts.some((p) => p.toLowerCase() === sideName.toLowerCase())) {
      parts.push(sideName);
    }
    const combined = parts.join(', ').slice(0, 180);
    const nextSlots: Record<string, MealPlanSlot> = {
      ...slots,
      [slotKey]: { ...target, sides: combined },
    };
    await saveMealPlan(weekStart, nextSlots);
  };

  const handleQuickBuyToInventory = async (
    name: string,
    quantity: number,
    unit: string,
    location: StorageLocation
  ) => {
    await addInventoryItem({
      name,
      location,
      category:
        location === 'freezer'
          ? 'Protein'
          : location === 'fridge'
            ? 'Produce'
            : 'Grains & Pasta',
      quantity: Math.max(1, quantity),
      unit: unit || 'pcs',
      expiresOn: '',
      lowStockThreshold: 1,
      notes: 'Added from weekly grocery list',
    });
  };

  const handleExportGroceryToSheets = async (forceReconnect = false) => {
    if (displayedGroceryList.length === 0) return;
    setExportingSheet(true);
    setSheetsError(null);
    setSheetsNeedsReconnect(false);
    setExportedSheet(null);

    try {
      let token = forceReconnect ? null : driveAccessToken;
      if (!token) {
        token = await connectGoogleDrive();
      }
      if (!token) {
        setSheetsError(
          'Google Sheets connection did not finish. Please allow access when prompted and try again.'
        );
        return;
      }

      const label =
        formatWeekRange(weekStart) +
        (ignorePantryForGrocery ? ' · Full Recipe List' : '');
      const result = await exportGroceryListToGoogleSheets(
        token,
        displayedGroceryList,
        label
      );
      setExportedSheet(result);
    } catch (err) {
      if (err instanceof SheetsAuthError) {
        clearDriveToken();
        setSheetsNeedsReconnect(true);
        setSheetsError(err.message);
      } else {
        setSheetsError(
          err instanceof Error
            ? err.message
            : 'Unable to export grocery list to Google Sheets.'
        );
      }
    } finally {
      setExportingSheet(false);
    }
  };

  const handleDownloadGroceryCsv = () => {
    if (displayedGroceryList.length === 0) return;
    const escapeCsv = (val: string | number) => {
      const str = String(val);
      if (/[",\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };
    const rows = [
      ['Ingredient', 'Amount', 'Measurements', 'Got It'].join(','),
      ...displayedGroceryList.map((item) =>
        [
          escapeCsv(item.name),
          escapeCsv(item.quantity),
          escapeCsv(item.unit || 'pcs'),
          'FALSE',
        ].join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = ignorePantryForGrocery
      ? `grocery-list-full-${weekStart}.csv`
      : `grocery-list-${weekStart}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadCalendarIcs = () => {
    setCalendarSheetError(null);
    setIcsFeedback(null);
    try {
      const count = downloadMealPlanIcs({
        weekStart,
        weekLabel: formatWeekRange(weekStart),
        weekStartsOn,
        slots,
        recipes,
        weeklySides,
      });
      setIcsFeedback(
        `Downloaded ${count} scheduled ${count === 1 ? 'meal' : 'meals'} as a .ics calendar file.`
      );
    } catch (err) {
      setCalendarSheetError(
        err instanceof Error ? err.message : 'Unable to create calendar file.'
      );
    }
  };

  const handleExportCalendarToSheets = async (forceReconnect = false) => {
    setExportingCalendarSheet(true);
    setCalendarSheetError(null);
    setCalendarSheetNeedsReconnect(false);
    setExportedCalendarSheet(null);

    try {
      let token = forceReconnect ? null : driveAccessToken;
      if (!token) {
        token = await connectGoogleDrive();
      }
      if (!token) {
        setCalendarSheetError(
          'Google Sheets connection did not finish. Please allow access when prompted and try again.'
        );
        return;
      }

      const days = orderedDays.map((d) => ({
        key: d.key,
        label: d.label,
        dateLabel: formatDayDate(weekStart, d.key, weekStartsOn),
      }));

      const mealRows = calendarExportRowTypes.map((mealType) => ({
        mealType,
        label: SLOT_LABELS[mealType],
        cells: orderedDays.map((d) => {
          const slot = slots[getSlotKey(d.key, mealType)];
          const isEnabled = getEffectiveSlotsForDay(criteria, d.key).includes(mealType);
          if (!slot) {
            return !isEnabled && mealType !== 'dinner' ? 'Skipped' : '';
          }
          const lines = [slot.title];
          if (slot.sides) lines.push(`Sides: ${slot.sides}`);
          if (slot.customNote) lines.push(`Note: ${slot.customNote}`);
          if (slot.prepMinutes > 0) lines.push(`${slot.prepMinutes} min`);
          return lines.join('\n');
        }),
      }));

      const result = await exportMealPlanToGoogleSheets({
        accessToken: token,
        weekLabel: formatWeekRange(weekStart),
        days,
        mealRows,
        weeklySides,
        mealCount: filledCount,
      });
      setExportedCalendarSheet(result);
    } catch (err) {
      if (err instanceof SheetsAuthError) {
        clearDriveToken();
        setCalendarSheetNeedsReconnect(true);
        setCalendarSheetError(err.message);
      } else {
        setCalendarSheetError(
          err instanceof Error
            ? err.message
            : 'Unable to export weekly calendar to Google Sheets.'
        );
      }
    } finally {
      setExportingCalendarSheet(false);
    }
  };

  const handlePrintCalendar = () => {
    setShowCalendarExportModal(false);
    setTimeout(() => {
      window.print();
    }, 60);
  };

  const activeSelected = selectedRecipe
    ? recipes.find((r) => r.id === selectedRecipe.id) || null
    : null;

  const filledCount = Object.keys(slots).length;
  const lockedCount = Object.values(slots).filter((s) => s.locked).length;

  return (
    <>
    <div className="space-y-6 print:hidden">
      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Weekly Meal Planner
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Lock your non-negotiable meals and randomize the rest of the week around pantry stock, prep time, and variety rules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Week switcher */}
          <div className="inline-flex items-center bg-white border border-slate-300 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setWeekStart((w) => shiftWeekStart(w, -1))}
              className="p-2 text-slate-600 hover:bg-slate-50 cursor-pointer"
              aria-label="Previous week"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setWeekStart(getWeekStartDate(new Date(), weekStartsOn))}
              className="px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 tabular-nums cursor-pointer whitespace-nowrap"
            >
              {formatWeekRange(weekStart)}
            </button>
            <button
              type="button"
              onClick={() => setWeekStart((w) => shiftWeekStart(w, 1))}
              className="p-2 text-slate-600 hover:bg-slate-50 cursor-pointer"
              aria-label="Next week"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Week start day selector */}
          <div
            className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 border border-slate-200 rounded-lg shrink-0"
            role="group"
            aria-label="Week starts on"
          >
            <span className="px-2 text-[11px] font-medium text-slate-500 whitespace-nowrap select-none">
              Starts
            </span>
            {(
              [
                { value: 'sun', label: 'Sun' },
                { value: 'mon', label: 'Mon' },
              ] as const
            ).map((opt) => {
              const active = weekStartsOn === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void setWeekStartsOn(opt.value)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowCriteria((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              showCriteria
                ? 'bg-slate-100 border-slate-300 text-slate-900'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Criteria
          </button>

          <button
            type="button"
            onClick={() => {
              setExportedSheet(null);
              setSheetsError(null);
              setSheetsNeedsReconnect(false);
              setShowGroceryModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap tabular-nums"
          >
            <ShoppingBag className="w-3.5 h-3.5 text-emerald-800" />
            Grocery List ({shoppingList.length})
          </button>

          <button
            type="button"
            onClick={() => {
              setExportedCalendarSheet(null);
              setCalendarSheetError(null);
              setCalendarSheetNeedsReconnect(false);
              setIcsFeedback(null);
              setShowCalendarExportModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Calendar className="w-3.5 h-3.5 text-emerald-800" />
            Export Calendar
          </button>

          {!showCriteria && filledCount > lockedCount && (
            <button
              type="button"
              onClick={() => void handleClearUnlocked()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 hover:border-red-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-4 h-4" />
              Clear Unlocked Slots
            </button>
          )}

          <button
            type="button"
            disabled={randomizing || recipes.length === 0}
            onClick={() => void handleRandomizeWeek()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Shuffle className="w-4 h-4" />
            {randomizing ? 'Randomizing...' : 'Randomize Week'}
          </button>
        </div>
      </div>

      {/* Criteria Configuration Panel */}
      {showCriteria && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Randomization Criteria
              </h2>
              <p className="text-xs text-slate-500 tabular-nums">
                {filledCount} of {totalEnabledSlots} enabled slots scheduled · {lockedCount} locked · Unlocked slots refresh on randomize.
              </p>
            </div>
            {filledCount > lockedCount && (
              <button
                type="button"
                onClick={() => void handleClearUnlocked()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 hover:border-red-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-4 h-4" />
                Clear Unlocked Slots
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Default Slots (Optional per day)
              </span>
              <div className="flex items-center gap-1.5">
                {(['breakfast', 'lunch', 'dinner'] as PlannerMealSlotType[]).map(
                  (slot) => {
                    const active =
                      slot === 'dinner' || criteria.activeSlots.includes(slot);
                    const lockedDinner = slot === 'dinner';
                    return (
                      <button
                        key={slot}
                        type="button"
                        disabled={lockedDinner}
                        onClick={() => toggleActiveSlotType(slot)}
                        title={
                          lockedDinner
                            ? 'Dinner is always enabled'
                            : `Toggle ${SLOT_LABELS[slot]} for all days`
                        }
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-emerald-800 text-white border-emerald-800'
                            : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                        } ${lockedDinner ? 'opacity-90 cursor-default' : 'cursor-pointer'}`}
                      >
                        {SLOT_LABELS[slot]}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="crit-pantry"
                className="block text-xs font-medium text-slate-600 mb-1.5"
              >
                Pantry &amp; Freezer Priority
              </label>
              <select
                id="crit-pantry"
                value={criteria.pantryPriority}
                onChange={(e) =>
                  updateCriteria({
                    pantryPriority: e.target.value as RandomizerCriteria['pantryPriority'],
                  })
                }
                className="w-full px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800"
              >
                <option value="strict">Strict (60%+ stocked first)</option>
                <option value="balanced">Balanced (prefer stocked)</option>
                <option value="any">Any (ignore inventory)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="crit-season"
                className="block text-xs font-medium text-slate-600 mb-1.5"
              >
                Seasonal Sorter (Optional)
              </label>
              <select
                id="crit-season"
                value={criteria.seasonalMode || 'off'}
                onChange={(e) =>
                  updateCriteria({
                    seasonalMode: e.target.value as SeasonalSortMode,
                  })
                }
                className="w-full px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800"
              >
                <option value="off">Off (Any Season)</option>
                <option value="prefer">
                  Favor {activeSeasonLabel} ({activeSeasonMonths})
                </option>
                <option value="only">{activeSeasonLabel} Only</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1 text-xs text-slate-700">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={criteria.avoidBackToBackProtein}
                onChange={(e) =>
                  updateCriteria({ avoidBackToBackProtein: e.target.checked })
                }
                className="rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
              />
              Avoid same dinner protein two days in a row
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={criteria.prioritizeExpiring}
                onChange={(e) =>
                  updateCriteria({ prioritizeExpiring: e.target.checked })
                }
                className="rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
              />
              Prioritize items expiring soon
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={criteria.avoidWeekRepeats}
                onChange={(e) =>
                  updateCriteria({ avoidWeekRepeats: e.target.checked })
                }
                className="rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
              />
              Maximize variety (avoid repeats)
            </label>
          </div>
        </section>
      )}

      {/* Helpful banner when recipe library is empty (still allow manual meal typing below) */}
      {recipes.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              No saved recipes yet — type custom meals below or load starter recipes
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              You can type any meal directly into a slot right now, or load the starter kitchen to unlock one-click week randomization.
            </p>
          </div>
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
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4 text-emerald-800" />
            {seeding ? 'Loading Starter Kitchen...' : 'Load Starter Kitchen'}
          </button>
        </div>
      )}

      {/* 7-Day Schedule Table / Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
        {orderedDays.map((day) => {
          const dayEnabledSlots = getEffectiveSlotsForDay(criteria, day.key);
          const dayDateLabel = formatDayDate(weekStart, day.key, weekStartsOn);

          return (
            <div
              key={day.key}
              className="grid grid-cols-1 lg:grid-cols-12 items-stretch"
            >
              {/* Day label + per-day optional Breakfast / Lunch toggles */}
              <div className="lg:col-span-2 px-4 py-4 bg-slate-50/70 border-b lg:border-b-0 lg:border-r border-slate-200 flex lg:flex-col justify-between lg:justify-center gap-2">
                <div>
                  <p className="font-display text-base font-bold text-slate-900">
                    {day.label}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {dayDateLabel ? `${dayDateLabel} · ` : ''}
                    {day.isWeeknight ? 'Weeknight' : 'Weekend'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(['breakfast', 'lunch'] as const).map((mealType) => {
                    const enabled = dayEnabledSlots.includes(mealType);
                    return (
                      <button
                        key={mealType}
                        type="button"
                        onClick={() => void handleToggleDaySlot(day.key, mealType)}
                        aria-pressed={enabled}
                        className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
              </div>

              {/* Visible meal slot columns for this week */}
              <div
                className={`lg:col-span-10 grid grid-cols-1 ${
                  visibleSlotTypes.length === 1
                    ? 'md:grid-cols-1'
                    : visibleSlotTypes.length === 2
                      ? 'md:grid-cols-2'
                      : 'md:grid-cols-3'
                } divide-y md:divide-y-0 md:divide-x divide-slate-100`}
              >
                {visibleSlotTypes.map((mealType) => {
                  const slotKey = getSlotKey(day.key, mealType);
                  const isSlotEnabled = dayEnabledSlots.includes(mealType);
                  const slot = slots[slotKey];
                  const isManualSlot = Boolean(
                    slot && (slot.kind === 'manual' || slot.recipeId === '__manual__')
                  );
                  const recipe =
                    slot && !isManualSlot ? recipeMap.get(slot.recipeId) : undefined;
                  const match = recipe ? matchMap.get(recipe.id) : undefined;
                  const isPicking = assigningSlotKey === slotKey;

                  if (!isSlotEnabled && mealType !== 'dinner') {
                    return (
                      <div
                        key={slotKey}
                        className="p-4 bg-slate-50/40 flex flex-col justify-between gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-400">
                            {SLOT_LABELS[mealType]}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleToggleDaySlot(day.key, mealType)}
                            className="text-xs font-medium text-slate-500 hover:text-emerald-800 cursor-pointer whitespace-nowrap"
                          >
                            Include
                          </button>
                        </div>
                        <p className="text-xs text-slate-400 py-2">
                          Skipped for {day.short}
                        </p>
                      </div>
                    );
                  }

                  return (
                    <div key={slotKey} className="p-4 flex flex-col justify-between gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-400">
                          {SLOT_LABELS[mealType]}
                        </span>
                        <div className="flex items-center gap-1">
                          {slot ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleToggleLock(slotKey)}
                                title={slot.locked ? 'Unlock slot' : 'Lock slot'}
                                className={`p-1 rounded transition-colors cursor-pointer ${
                                  slot.locked
                                    ? 'text-emerald-800 bg-emerald-50'
                                    : 'text-slate-400 hover:text-slate-700'
                                }`}
                                aria-label={slot.locked ? 'Unlock meal' : 'Lock meal'}
                              >
                                {slot.locked ? (
                                  <Lock className="w-3.5 h-3.5" />
                                ) : (
                                  <Unlock className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => openSlotPicker(slotKey, slot)}
                                className="text-xs text-slate-500 hover:text-slate-900 px-1.5 py-0.5 rounded hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                              >
                                {isManualSlot ? 'Edit' : 'Swap'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleClearSlot(slotKey)}
                                className="p-1 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                                aria-label="Clear slot"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : null}
                          {mealType !== 'dinner' && !isPicking && (
                            <button
                              type="button"
                              onClick={() => void handleToggleDaySlot(day.key, mealType)}
                              className="text-xs text-slate-400 hover:text-slate-700 px-1.5 py-0.5 rounded hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                              title={`Skip ${SLOT_LABELS[mealType]} on ${day.label}`}
                            >
                              Skip
                            </button>
                          )}
                        </div>
                      </div>

                      {isPicking ? (
                        <div className="space-y-2.5">
                          <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                            <button
                              type="button"
                              disabled={recipes.length === 0}
                              onClick={() => setPickerMode('recipe')}
                              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                                pickerMode === 'recipe'
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900 disabled:opacity-40'
                              } cursor-pointer`}
                            >
                              From Recipes
                            </button>
                            <button
                              type="button"
                              onClick={() => setPickerMode('manual')}
                              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                                pickerMode === 'manual'
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              } cursor-pointer`}
                            >
                              Type Meal
                            </button>
                          </div>

                          {pickerMode === 'recipe' && recipes.length > 0 ? (
                            <div className="space-y-2">
                              <select
                                autoFocus
                                defaultValue=""
                                onChange={(e) => {
                                  if (e.target.value) {
                                    void handleAssignRecipeToSlot(slotKey, e.target.value);
                                  }
                                }}
                                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                              >
                                <option value="" disabled>
                                  Select a recipe...
                                </option>
                                {recipes.map((r) => {
                                  const m = matchMap.get(r.id);
                                  return (
                                    <option key={r.id} value={r.id}>
                                      {r.title} ({m?.matchPercent ?? 0}% pantry)
                                    </option>
                                  );
                                })}
                              </select>
                              <button
                                type="button"
                                onClick={() => setAssigningSlotKey(null)}
                                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                void handleSaveManualSlot(slotKey);
                              }}
                              className="space-y-2"
                            >
                              <input
                                autoFocus
                                type="text"
                                maxLength={120}
                                value={manualTitle}
                                onChange={(e) => setManualTitle(e.target.value)}
                                placeholder="e.g. Leftover chili, takeout, grilled cheese"
                                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                              />
                              <input
                                type="text"
                                maxLength={200}
                                value={manualNote}
                                onChange={(e) => setManualNote(e.target.value)}
                                placeholder="Optional note (side, restaurant, reminder)"
                                className="w-full px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-800"
                              />
                              <div className="flex items-center gap-2">
                                <button
                                  type="submit"
                                  disabled={!manualTitle.trim()}
                                  className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-40 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  Save Meal
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAssigningSlotKey(null)}
                                  className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800 cursor-pointer whitespace-nowrap"
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      ) : slot ? (
                        <div className="space-y-1.5">
                          {isManualSlot ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openSlotPicker(slotKey, slot)}
                                className="text-left font-medium text-sm text-slate-900 hover:text-emerald-800 transition-colors cursor-pointer line-clamp-2"
                              >
                                {slot.title}
                              </button>
                              <p className="text-xs text-slate-500">
                                Custom entry
                                {slot.customNote ? ` · ${slot.customNote}` : ''}
                              </p>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => recipe && setSelectedRecipe(recipe)}
                                className="text-left font-medium text-sm text-slate-900 hover:text-emerald-800 transition-colors cursor-pointer line-clamp-2"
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
                                          ? ' text-amber-700'
                                          : ' text-slate-500'
                                    }
                                  >
                                    {' '}
                                    · {match.matchedRequired}/{match.totalRequired} stocked
                                  </span>
                                ) : null}
                              </p>
                            </>
                          )}

                          {/* Per-meal sides editor */}
                          {editingSidesKey === slotKey ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                void handleSaveSlotSides(slotKey);
                              }}
                              className="pt-1 space-y-1.5"
                            >
                              <input
                                autoFocus
                                type="text"
                                maxLength={180}
                                value={slotSidesDraft}
                                onChange={(e) => setSlotSidesDraft(e.target.value)}
                                placeholder="e.g. Steamed broccoli, dinner rolls"
                                className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-emerald-800"
                              />
                              {weeklySides.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1">
                                  {weeklySides.map((ws) => (
                                    <button
                                      key={ws}
                                      type="button"
                                      onClick={() => {
                                        const cur = slotSidesDraft.trim();
                                        const parts = cur
                                          ? cur.split(',').map((p) => p.trim()).filter(Boolean)
                                          : [];
                                        if (!parts.some((p) => p.toLowerCase() === ws.toLowerCase())) {
                                          parts.push(ws);
                                        }
                                        setSlotSidesDraft(parts.join(', ').slice(0, 180));
                                      }}
                                      className="px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded border border-emerald-200 cursor-pointer whitespace-nowrap"
                                    >
                                      + {ws}
                                    </button>
                                  ))}
                                </div>
                              )}
                              <div className="flex items-center gap-2">
                                <button
                                  type="submit"
                                  className="px-2 py-0.5 text-[11px] font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded cursor-pointer whitespace-nowrap"
                                >
                                  Save Side
                                </button>
                                {slot.sides && (
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveSlotSides(slotKey, '')}
                                    className="px-1.5 py-0.5 text-[11px] text-red-700 hover:underline cursor-pointer whitespace-nowrap"
                                  >
                                    Clear
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingSidesKey(null);
                                    setSlotSidesDraft('');
                                  }}
                                  className="px-1.5 py-0.5 text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer whitespace-nowrap"
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          ) : slot.sides ? (
                            <button
                              type="button"
                              onClick={() => openSlotSidesEditor(slotKey, slot.sides)}
                              className="block text-left text-xs text-slate-600 hover:text-emerald-800 transition-colors cursor-pointer"
                            >
                              <span className="font-medium text-slate-500">Sides:</span>{' '}
                              {slot.sides}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openSlotSidesEditor(slotKey, '')}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-emerald-800 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Plus className="w-3 h-3" />
                              Add side
                            </button>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openSlotPicker(slotKey)}
                          className="w-full py-3 border border-dashed border-slate-200 rounded-lg text-xs text-slate-400 hover:text-emerald-800 hover:border-emerald-700/40 inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Assign Meal
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Dedicated Weekly Sides Section */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Sides &amp; Accompaniments for This Week
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Keep track of family sides not covered by your main recipes (veggies, salads, bread, fruit, rice) and attach them to any scheduled meal.
            </p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap shrink-0">
            {weeklySides.length} {weeklySides.length === 1 ? 'side' : 'sides'} listed
          </span>
        </div>

        <form onSubmit={(e) => void handleAddWeeklySide(e)} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            maxLength={120}
            value={newWeeklySide}
            onChange={(e) => setNewWeeklySide(e.target.value)}
            placeholder="Add a side for this week (e.g. Roasted broccoli, Caesar salad, garlic bread)..."
            className="flex-1 px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
          />
          <button
            type="submit"
            disabled={!newWeeklySide.trim() || weeklySides.length >= 25}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-40 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Side
          </button>
        </form>

        {weeklySides.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            No weekly sides added yet. Add go-to sides above, or click <span className="font-medium text-slate-700">+ Add side</span> directly on any meal card.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {weeklySides.map((sideName) => {
              const scheduledEntries = orderedDays.flatMap((d) =>
                (['breakfast', 'lunch', 'dinner'] as PlannerMealSlotType[]).map((mt) => {
                  const sk = getSlotKey(d.key, mt);
                  const sl = slots[sk];
                  return sl ? { slotKey: sk, label: `${d.short} ${SLOT_LABELS[mt]} · ${sl.title}` } : null;
                })
              ).filter((x): x is { slotKey: string; label: string } => Boolean(x));

              return (
                <li
                  key={sideName}
                  className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <span className="text-sm font-medium text-slate-900">{sideName}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {scheduledEntries.length > 0 && (
                      <select
                        defaultValue=""
                        aria-label={`Attach ${sideName} to a scheduled meal`}
                        onChange={(e) => {
                          if (e.target.value) {
                            void handleAttachSideToSlot(sideName, e.target.value);
                            e.target.value = '';
                          }
                        }}
                        className="px-2.5 py-1 text-xs bg-white border border-slate-300 rounded-md text-slate-700 max-w-[230px]"
                      >
                        <option value="" disabled>
                          Attach to meal...
                        </option>
                        {scheduledEntries.map((entry) => (
                          <option key={entry.slotKey} value={entry.slotKey}>
                            {entry.label}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleRemoveWeeklySide(sideName)}
                      className="p-1.5 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                      aria-label={`Remove ${sideName}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Weekly Grocery List Modal */}
      {showGroceryModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900">
                    {ignorePantryForGrocery
                      ? 'Full Recipe Ingredients for This Week'
                      : 'Missing Ingredients for This Week'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {ignorePantryForGrocery
                      ? 'Ignoring pantry, freezer, and fridge stock — showing full quantities from scheduled recipes.'
                      : 'Already subtracted items stocked in your pantry, freezer, and fridge.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGroceryModal(false)}
                  className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg"
                  role="group"
                  aria-label="Grocery list pantry mode"
                >
                  <button
                    type="button"
                    aria-pressed={!ignorePantryForGrocery}
                    onClick={() => {
                      setIgnorePantryForGrocery(false);
                      setExportedSheet(null);
                      setSheetsError(null);
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                      !ignorePantryForGrocery
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Subtract Pantry ({shoppingList.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={ignorePantryForGrocery}
                    onClick={() => {
                      setIgnorePantryForGrocery(true);
                      setExportedSheet(null);
                      setSheetsError(null);
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                      ignorePantryForGrocery
                        ? 'bg-emerald-800 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Ignore Pantry · Full Quantities ({fullShoppingList.length})
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {exportedSheet && (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-emerald-950 truncate">
                      Exported &ldquo;{exportedSheet.title}&rdquo;
                    </p>
                    <p className="text-xs text-emerald-800 mt-0.5 tabular-nums">
                      {exportedSheet.itemCount}{' '}
                      {exportedSheet.itemCount === 1 ? 'item' : 'items'} added with Ingredient, Amount, Measurements, and checkbox columns.
                    </p>
                  </div>
                  <a
                    href={exportedSheet.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Open Sheet
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              {sheetsError && (
                <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-red-800">{sheetsError}</p>
                  {sheetsNeedsReconnect && (
                    <button
                      type="button"
                      disabled={exportingSheet}
                      onClick={() => void handleExportGroceryToSheets(true)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Reconnect Google Sheets
                    </button>
                  )}
                </div>
              )}

              {displayedGroceryList.length === 0 ? (
                <div className="py-8 text-center">
                  <p className="text-sm font-medium text-emerald-800">
                    {ignorePantryForGrocery
                      ? 'No recipe ingredients are scheduled for this week yet.'
                      : "All required ingredients for this week's scheduled meals are already in stock."}
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {displayedGroceryList.map((item) => (
                    <li
                      key={`${item.normalizedName}-${item.unit.toLowerCase()}`}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <p className="text-sm font-medium text-slate-900">
                          {item.name}{' '}
                          <span className="font-mono text-xs text-slate-500 tabular-nums">
                            ({item.quantity} {item.unit})
                          </span>
                        </p>
                        <p className="text-xs text-slate-500 truncate max-w-sm">
                          For: {item.usedInRecipes.join(', ')}
                          {ignorePantryForGrocery && item.inStockQuantity > 0
                            ? ` · In stock: ${item.inStockQuantity} ${item.inStockUnit}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickBuyToInventory(
                              item.name,
                              item.quantity,
                              item.unit,
                              'pantry'
                            )
                          }
                          className="px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md cursor-pointer whitespace-nowrap"
                        >
                          + Pantry
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickBuyToInventory(
                              item.name,
                              item.quantity,
                              item.unit,
                              'fridge'
                            )
                          }
                          className="px-2.5 py-1 text-xs font-medium text-sky-800 bg-sky-50 hover:bg-sky-100 rounded-md cursor-pointer whitespace-nowrap"
                        >
                          + Fridge
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickBuyToInventory(
                              item.name,
                              item.quantity,
                              item.unit,
                              'freezer'
                            )
                          }
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                        >
                          + Freezer
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {displayedGroceryList.length > 0 && (
              <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  Columns: Ingredient · Amount · Measurements · Checkboxes
                </p>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleDownloadGroceryCsv}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download CSV
                  </button>
                  <button
                    type="button"
                    disabled={exportingSheet}
                    onClick={() => void handleExportGroceryToSheets(false)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    {exportingSheet
                      ? 'Exporting to Sheets...'
                      : 'Export to Google Sheets'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Export Weekly Calendar Modal */}
      {showCalendarExportModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  Export Weekly Calendar
                </h2>
                <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                  {formatWeekRange(weekStart)} · {filledCount}{' '}
                  {filledCount === 1 ? 'meal' : 'meals'} scheduled
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCalendarExportModal(false)}
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
                aria-label="Close export modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {icsFeedback && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
                  {icsFeedback}
                </div>
              )}

              {exportedCalendarSheet && (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-emerald-950 truncate">
                      Exported &ldquo;{exportedCalendarSheet.title}&rdquo;
                    </p>
                    <p className="text-xs text-emerald-800 mt-0.5 tabular-nums">
                      7-day weekly calendar grid created in Google Sheets.
                    </p>
                  </div>
                  <a
                    href={exportedCalendarSheet.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Open Sheet
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              {calendarSheetError && (
                <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-red-800">{calendarSheetError}</p>
                  {calendarSheetNeedsReconnect && (
                    <button
                      type="button"
                      disabled={exportingCalendarSheet}
                      onClick={() => void handleExportCalendarToSheets(true)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Reconnect Google Sheets
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-3">
                <div className="p-4 border border-slate-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      Calendar File (.ics)
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Import directly into Apple Calendar, Google Calendar, or Outlook with meal times, sides, and ingredients.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={filledCount === 0}
                    onClick={handleDownloadCalendarIcs}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-40 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download .ics
                  </button>
                </div>

                <div className="p-4 border border-slate-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      Google Sheets Weekly Grid
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Creates a formatted 7-column calendar table ({orderedDays[0].short}–{orderedDays[6].short}) with meals, sides, and notes.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={exportingCalendarSheet}
                    onClick={() => void handleExportCalendarToSheets(false)}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-800" />
                    {exportingCalendarSheet ? 'Exporting...' : 'Export to Sheets'}
                  </button>
                </div>

                <div className="p-4 border border-slate-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      Print / Save as PDF
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Opens a clean landscape 7-column weekly calendar ready for your fridge or PDF export.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handlePrintCalendar}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5 text-slate-700" />
                    Print / PDF
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <RecipeDetailModal
        recipe={activeSelected}
        onClose={() => setSelectedRecipe(null)}
        onEdit={(r) => {
          setSelectedRecipe(null);
          setEditingRecipe(r);
          setRecipeModalOpen(true);
        }}
      />

      <RecipeModal
        isOpen={recipeModalOpen}
        initialRecipe={editingRecipe}
        onClose={() => {
          setRecipeModalOpen(false);
          setEditingRecipe(null);
        }}
        onSave={async (input) => {
          if (editingRecipe) {
            await updateRecipe(editingRecipe.id, input);
          }
        }}
      />
    </div>

    {/* Print / PDF 7-Column Weekly Calendar */}
    <section className="hidden print:block space-y-4 text-slate-900">
      <div className="flex items-baseline justify-between border-b-2 border-slate-800 pb-2">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Weekly Meal Calendar
          </h1>
          <p className="text-xs text-slate-600 tabular-nums mt-0.5">
            {formatWeekRange(weekStart)} · Shelf &amp; Skillet
          </p>
        </div>
        <span className="text-xs text-slate-600 tabular-nums">
          {filledCount} {filledCount === 1 ? 'meal' : 'meals'} scheduled
        </span>
      </div>

      <table className="w-full border-collapse table-fixed text-left">
        <thead>
          <tr>
            <th className="w-24 border border-slate-300 bg-slate-100 px-2.5 py-2 text-xs font-bold text-slate-700">
              Meal
            </th>
            {orderedDays.map((day) => {
              const dateLabel = formatDayDate(weekStart, day.key, weekStartsOn);
              return (
                <th
                  key={day.key}
                  className="border border-slate-300 bg-emerald-50 px-2.5 py-2 text-center"
                >
                  <div className="text-xs font-bold text-slate-900">{day.label}</div>
                  {dateLabel && (
                    <div className="text-[11px] font-medium text-slate-600 tabular-nums">
                      {dateLabel}
                    </div>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {calendarExportRowTypes.map((mealType) => (
            <tr key={mealType}>
              <th className="border border-slate-300 bg-slate-50 px-2.5 py-3 text-xs font-bold text-slate-800 align-top">
                {SLOT_LABELS[mealType]}
              </th>
              {orderedDays.map((day) => {
                const slot = slots[getSlotKey(day.key, mealType)];
                const isEnabled = getEffectiveSlotsForDay(criteria, day.key).includes(
                  mealType
                );
                return (
                  <td
                    key={day.key}
                    className="border border-slate-300 px-2.5 py-2.5 align-top text-xs"
                  >
                    {slot ? (
                      <div className="space-y-1">
                        <p className="font-semibold text-slate-900 leading-snug">
                          {slot.title}
                        </p>
                        {slot.sides && (
                          <p className="text-[11px] text-slate-700 leading-snug">
                            <span className="font-medium">Sides:</span> {slot.sides}
                          </p>
                        )}
                        {slot.customNote && (
                          <p className="text-[11px] text-slate-600 leading-snug">
                            {slot.customNote}
                          </p>
                        )}
                        {slot.prepMinutes > 0 && (
                          <p className="text-[10px] text-slate-500 tabular-nums">
                            {slot.prepMinutes} min
                          </p>
                        )}
                      </div>
                    ) : !isEnabled && mealType !== 'dinner' ? (
                      <span className="text-[11px] text-slate-400">Skipped</span>
                    ) : (
                      <span className="text-[11px] text-slate-300">&mdash;</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {weeklySides.length > 0 && (
        <div className="border border-slate-300 rounded-md px-3 py-2 text-xs">
          <span className="font-bold text-slate-800">Weekly Sides: </span>
          <span className="text-slate-700">{weeklySides.join(' · ')}</span>
        </div>
      )}
    </section>
    </>
  );
}
