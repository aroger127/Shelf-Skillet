import { getOrderedDays } from './plannerEngine';
import type {
  MealPlanSlot,
  PlannerMealSlotType,
  Recipe,
  WeekStartDay,
} from '../types/kitchen';

const MEAL_TIME_WINDOWS: Record<
  PlannerMealSlotType,
  { label: string; startHour: number; defaultMinutes: number }
> = {
  breakfast: { label: 'Breakfast', startHour: 8, defaultMinutes: 30 },
  lunch: { label: 'Lunch', startHour: 12, defaultMinutes: 45 },
  dinner: { label: 'Dinner', startHour: 18, defaultMinutes: 60 },
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatIcsLocalDateTime(date: Date): string {
  return (
    `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}` +
    `T${pad2(date.getHours())}${pad2(date.getMinutes())}00`
  );
}

function formatIcsUtcStamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function foldIcsLine(line: string): string {
  const maxChars = 72;
  if (line.length <= maxChars) return line;
  const parts: string[] = [line.slice(0, maxChars)];
  let idx = maxChars;
  while (idx < line.length) {
    parts.push(' ' + line.slice(idx, idx + maxChars - 1));
    idx += maxChars - 1;
  }
  return parts.join('\r\n');
}

export function buildMealPlanIcs(params: {
  weekStart: string;
  weekLabel: string;
  weekStartsOn: WeekStartDay;
  slots: Record<string, MealPlanSlot>;
  recipes: Recipe[];
  weeklySides?: string[];
}): { content: string; eventCount: number } {
  const { weekStart, weekLabel, weekStartsOn, slots, recipes, weeklySides = [] } = params;
  const orderedDays = getOrderedDays(weekStartsOn);
  const recipeMap = new Map(recipes.map((r) => [r.id, r]));
  const baseDate = new Date(weekStart + 'T00:00:00');
  const dtStamp = formatIcsUtcStamp(new Date());

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Shelf & Skillet//Weekly Meal Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    foldIcsLine(`X-WR-CALNAME:${escapeIcsText(`Meal Plan (${weekLabel})`)}`),
  ];

  let eventCount = 0;

  orderedDays.forEach((day, dayOffset) => {
    const dayDate = new Date(baseDate);
    dayDate.setDate(baseDate.getDate() + dayOffset);

    (['breakfast', 'lunch', 'dinner'] as PlannerMealSlotType[]).forEach((mealType) => {
      const slotKey = `${day.key}_${mealType}`;
      const slot = slots[slotKey];
      if (!slot) return;

      const timing = MEAL_TIME_WINDOWS[mealType];
      const start = new Date(
        dayDate.getFullYear(),
        dayDate.getMonth(),
        dayDate.getDate(),
        timing.startHour,
        0,
        0
      );
      const durationMinutes =
        slot.prepMinutes > 0
          ? Math.max(15, Math.min(180, slot.prepMinutes))
          : timing.defaultMinutes;
      const end = new Date(start.getTime() + durationMinutes * 60_000);

      const descParts: string[] = [];
      if (slot.sides) {
        descParts.push(`Sides: ${slot.sides}`);
      }
      if (slot.customNote) {
        descParts.push(`Notes: ${slot.customNote}`);
      }
      if (slot.prepMinutes > 0) {
        descParts.push(`Time: ${slot.prepMinutes} min`);
      }

      const recipe =
        slot.kind !== 'manual' && slot.recipeId !== '__manual__'
          ? recipeMap.get(slot.recipeId)
          : undefined;
      if (recipe && recipe.ingredients.length > 0) {
        const ingList = recipe.ingredients
          .map((i) => `- ${i.quantity} ${i.unit} ${i.name}`)
          .join('\n');
        descParts.push(`Ingredients:\n${ingList}`);
      }

      if (mealType === 'dinner' && weeklySides.length > 0) {
        descParts.push(`Weekly Family Sides: ${weeklySides.join(', ')}`);
      }

      const summary = `${timing.label}: ${slot.title}`;
      const uid = `shelf-skillet-${weekStart}-${day.key}-${mealType}@shelfandskillet.app`;

      lines.push('BEGIN:VEVENT');
      lines.push(foldIcsLine(`UID:${uid}`));
      lines.push(`DTSTAMP:${dtStamp}`);
      lines.push(`DTSTART:${formatIcsLocalDateTime(start)}`);
      lines.push(`DTEND:${formatIcsLocalDateTime(end)}`);
      lines.push(foldIcsLine(`SUMMARY:${escapeIcsText(summary)}`));
      if (descParts.length > 0) {
        lines.push(foldIcsLine(`DESCRIPTION:${escapeIcsText(descParts.join('\n\n'))}`));
      }
      lines.push('END:VEVENT');
      eventCount += 1;
    });
  });

  lines.push('END:VCALENDAR');
  return { content: lines.join('\r\n') + '\r\n', eventCount };
}

export function downloadMealPlanIcs(params: {
  weekStart: string;
  weekLabel: string;
  weekStartsOn: WeekStartDay;
  slots: Record<string, MealPlanSlot>;
  recipes: Recipe[];
  weeklySides?: string[];
}): number {
  const { content, eventCount } = buildMealPlanIcs(params);
  if (eventCount === 0) {
    throw new Error('No meals are scheduled for this week yet.');
  }
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `meal-plan-${params.weekStart}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return eventCount;
}
