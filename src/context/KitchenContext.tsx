import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { STARTER_INVENTORY, STARTER_RECIPES } from '../data/starterKitchen';
import {
  auth,
  basicGoogleProvider,
  db,
  getCachedDriveAccessToken,
  googleProvider,
  handleFirestoreError,
  OperationType,
  setCachedDriveAccessToken,
} from '../lib/firebase';
import {
  DEFAULT_CRITERIA,
  findMatchingInventoryItem,
  normalizeIngredientName,
} from '../lib/plannerEngine';
import type {
  Household,
  HouseholdInvitePreview,
  HouseholdMember,
  InventoryItem,
  InventoryItemInput,
  MealPlan,
  MealPlanSlot,
  RandomizerCriteria,
  Recipe,
  RecipeInput,
  Season,
  WeekStartDay,
} from '../types/kitchen';

interface KitchenContextValue {
  user: User | null;
  authReady: boolean;
  dataLoading: boolean;
  household: Household | null;
  householdMembers: HouseholdMember[];
  pendingInvite: HouseholdInvitePreview | null;
  pendingInviteError: string | null;
  recipes: Recipe[];
  inventory: InventoryItem[];
  mealPlans: Record<string, MealPlan>;
  authError: string | null;
  driveAccessToken: string | null;
  loginWithGoogle: () => Promise<void>;
  connectGoogleDrive: () => Promise<string | null>;
  clearDriveToken: () => void;
  logout: () => Promise<void>;
  addRecipe: (input: RecipeInput) => Promise<string>;
  updateRecipe: (id: string, input: RecipeInput) => Promise<void>;
  deleteRecipe: (id: string) => Promise<void>;
  toggleRecipeFavorite: (recipe: Recipe) => Promise<void>;
  updateRecipeSeasons: (recipe: Recipe, seasons: Season[]) => Promise<void>;
  logRecipeEaten: (recipe: Recipe, deductInventory: boolean) => Promise<void>;
  addInventoryItem: (input: InventoryItemInput) => Promise<string>;
  updateInventoryItem: (id: string, input: InventoryItemInput) => Promise<void>;
  adjustInventoryQuantity: (item: InventoryItem, delta: number) => Promise<void>;
  deleteInventoryItem: (id: string) => Promise<void>;
  saveMealPlan: (
    weekStart: string,
    slots: Record<string, MealPlanSlot>,
    criteria?: RandomizerCriteria,
    weeklySides?: string[]
  ) => Promise<void>;
  weekStartsOn: WeekStartDay;
  setWeekStartsOn: (startDay: WeekStartDay) => Promise<void>;
  loadStarterKitchen: () => Promise<void>;
  lookupInviteCode: (codeOrLink: string) => Promise<HouseholdInvitePreview>;
  joinHouseholdByCode: (codeOrLink: string) => Promise<HouseholdInvitePreview>;
  dismissPendingInvite: () => Promise<void>;
  clearPendingInviteError: () => void;
  renameHousehold: (name: string) => Promise<void>;
  regenerateInviteCode: () => Promise<string>;
  removeHouseholdMember: (memberUid: string) => Promise<void>;
  leaveCurrentHousehold: () => Promise<void>;
}

const WEEK_START_STORAGE_KEY = 'shelf_skillet_week_starts_on';
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const KitchenContext = createContext<KitchenContextValue | null>(null);

function generateSafeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function generateInviteCode(length = 8): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < length; i++) {
    code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return code;
}

export function extractInviteCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('://') || trimmed.includes('?join=') || trimmed.includes('&join=')) {
      const url = trimmed.startsWith('http')
        ? new URL(trimmed)
        : new URL(trimmed, 'https://placeholder.local');
      const joinParam = url.searchParams.get('join');
      if (joinParam) {
        return joinParam.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 16);
      }
    }
  } catch {
    // Fall through to raw cleanup
  }
  return trimmed.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 16);
}

export function buildHouseholdInviteLink(inviteCode: string): string {
  if (typeof window === 'undefined') return `?join=${inviteCode}`;
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('join', inviteCode);
  return url.toString();
}

function readUrlJoinParam(): string {
  if (typeof window === 'undefined') return '';
  try {
    const code = new URLSearchParams(window.location.search).get('join') || '';
    return extractInviteCode(code);
  } catch {
    return '';
  }
}

function clearUrlJoinParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('join')) {
      url.searchParams.delete('join');
      window.history.replaceState({}, '', url.toString());
    }
  } catch {
    // Ignore history API restrictions
  }
}

function formatAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';

  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the Google sign-in window. Allow pop-ups for this site or open this link directly in Safari or Chrome, then try again.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Sign-in did not finish. On iPhone, if you saw a "missing initial state" error, open this link directly in Safari (not an in-app browser or Private Browsing) and ensure Prevent Cross-Site Tracking is turned off under Settings > Safari.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This web address is not authorized for Google Sign-In in Firebase Authentication.';
  }
  if (code === 'auth/operation-not-supported-in-this-environment') {
    return 'This browser environment blocks Google sign-in pop-ups. Please open the link in Safari or Chrome.';
  }
  return error instanceof Error ? error.message : 'Unable to sign in.';
}

function sanitizeRecipeInput(input: RecipeInput) {
  const cleanIngredients = (Array.isArray(input.ingredients) ? input.ingredients : [])
    .slice(0, 40)
    .filter((ing) => ing && String(ing.name || '').trim().length > 0)
    .map((ing) => ({
      name: String(ing.name || '').trim().slice(0, 100),
      quantity: Math.max(0, Math.min(10000, Number(ing.quantity) || 0)),
      unit: (String(ing.unit || 'pcs').trim() || 'pcs').slice(0, 30),
      optional: Boolean(ing.optional),
    }));

  const cleanSteps = (Array.isArray(input.steps) ? input.steps : [])
    .slice(0, 30)
    .map((s) => String(s || '').trim().slice(0, 600))
    .filter((s) => s.length > 0);

  const cleanTags = (Array.isArray(input.tags) ? input.tags : [])
    .slice(0, 10)
    .map((t) => String(t || '').trim().slice(0, 40))
    .filter((t) => t.length > 0);

  const allowedMeals = new Set(['breakfast', 'lunch', 'dinner', 'snack']);
  const rawMeals = Array.isArray(input.mealTypes) ? input.mealTypes : [];
  const mealTypes = rawMeals
    .filter((m) => allowedMeals.has(String(m)))
    .slice(0, 4);

  const rawImageUrl = String(input.imageUrl || '').trim();
  let safeImageUrl = '';
  if (
    rawImageUrl.length <= 300 &&
    /^\/src\/assets\/images\/[a-zA-Z0-9_.-]+$/.test(rawImageUrl)
  ) {
    safeImageUrl = rawImageUrl;
  } else if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(rawImageUrl)) {
    if (rawImageUrl.length > 260000) {
      throw new Error('Card artwork image is too large to save. Please choose a smaller photo.');
    }
    safeImageUrl = rawImageUrl;
  }

  const allowedSeasons = new Set<Season>(['spring', 'summer', 'fall', 'winter']);
  const rawSeasons = Array.isArray(input.seasons) ? input.seasons : [];
  const seasons: Season[] = [];
  for (const s of rawSeasons) {
    const val = String(s || '').toLowerCase().trim() as Season;
    if (allowedSeasons.has(val) && !seasons.includes(val)) {
      seasons.push(val);
    }
    if (seasons.length >= 4) break;
  }

  return {
    title: String(input.title || 'Untitled Recipe').trim().slice(0, 120) || 'Untitled Recipe',
    kind: 'recipe' as const,
    seasons,
    mealTypes: mealTypes.length > 0 ? mealTypes : ['dinner'],
    cuisine: (String(input.cuisine || 'Everyday').trim() || 'Everyday').slice(0, 40),
    prepMinutes: Math.max(0, Math.min(1440, Math.round(Number(input.prepMinutes) || 0))),
    cookMinutes: Math.max(0, Math.min(1440, Math.round(Number(input.cookMinutes) || 0))),
    servings: Math.max(1, Math.min(24, Math.round(Number(input.servings) || 2))),
    proteinType: (String(input.proteinType || 'other').trim() || 'other').slice(0, 40),
    effort:
      input.effort === 'quick' || input.effort === 'project'
        ? input.effort
        : ('moderate' as const),
    tags: cleanTags,
    ingredients: cleanIngredients,
    steps: cleanSteps,
    notes: String(input.notes || '').trim().slice(0, 1000),
    imageUrl: safeImageUrl,
    timesEaten: Math.max(0, Math.min(10000, Math.round(Number(input.timesEaten) || 0))),
    isFavorite: Boolean(input.isFavorite),
  };
}

function sanitizeInventoryInput(input: InventoryItemInput) {
  const name = String(input.name || 'Item').trim().slice(0, 100) || 'Item';
  const normalizedName = normalizeIngredientName(name).slice(0, 100) || name.toLowerCase();
  return {
    name,
    normalizedName,
    location:
      input.location === 'freezer' || input.location === 'fridge'
        ? input.location
        : ('pantry' as const),
    category: (String(input.category || 'Other').trim() || 'Other').slice(0, 50),
    quantity: Math.max(0, Math.min(100000, Number(input.quantity) || 0)),
    unit: (String(input.unit || 'pcs').trim() || 'pcs').slice(0, 30),
    expiresOn: String(input.expiresOn || '').trim().slice(0, 20),
    lowStockThreshold: Math.max(
      0,
      Math.min(1000, Number(input.lowStockThreshold) || 0)
    ),
    notes: String(input.notes || '').trim().slice(0, 300),
  };
}

function sanitizeSlots(slots: Record<string, MealPlanSlot>): Record<string, MealPlanSlot> {
  const cleanSlots: Record<string, MealPlanSlot> = {};
  for (const [k, v] of Object.entries(slots || {}).slice(0, 28)) {
    if (!v) continue;
    const cleanTitle = String(v.title || '').trim().slice(0, 120);
    const isManual = v.kind === 'manual' || !v.recipeId || v.recipeId === '__manual__';
    if (isManual ? cleanTitle.length > 0 : Boolean(v.recipeId)) {
      const cleanSides = String(v.sides || '').trim().slice(0, 180);
      cleanSlots[k] = {
        recipeId: isManual ? '__manual__' : String(v.recipeId).slice(0, 128),
        title: cleanTitle || 'Planned Meal',
        kind: isManual ? 'manual' : v.kind === 'routine' ? 'routine' : 'recipe',
        proteinType: String(v.proteinType || 'other').slice(0, 40),
        prepMinutes: Math.max(0, Math.min(1440, Number(v.prepMinutes) || 0)),
        locked: Boolean(v.locked),
        customNote: String(v.customNote || '').trim().slice(0, 200),
        ...(cleanSides ? { sides: cleanSides } : {}),
      };
    }
  }
  return cleanSlots;
}

function sanitizeCriteria(raw?: RandomizerCriteria): RandomizerCriteria | undefined {
  if (!raw) return undefined;
  const validSlotTypes = new Set(['breakfast', 'lunch', 'dinner']);
  const validDays = new Set(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
  const baseActive = (raw.activeSlots || DEFAULT_CRITERIA.activeSlots).filter((s) =>
    validSlotTypes.has(s)
  );
  const sanitized: RandomizerCriteria = {
    activeSlots: baseActive.length > 0 ? baseActive : ['dinner'],
    pantryPriority:
      raw.pantryPriority === 'strict' || raw.pantryPriority === 'any'
        ? raw.pantryPriority
        : 'balanced',
    seasonalMode:
      raw.seasonalMode === 'prefer' || raw.seasonalMode === 'only'
        ? raw.seasonalMode
        : 'off',
    avoidBackToBackProtein: Boolean(raw.avoidBackToBackProtein),
    prioritizeExpiring: Boolean(raw.prioritizeExpiring),
    avoidWeekRepeats: Boolean(raw.avoidWeekRepeats),
  };
  if (raw.daySlots && typeof raw.daySlots === 'object') {
    const cleanedDaySlots: Record<string, ('breakfast' | 'lunch' | 'dinner')[]> = {};
    for (const [dayKey, slotList] of Object.entries(raw.daySlots)) {
      if (validDays.has(dayKey) && Array.isArray(slotList)) {
        const filtered = slotList.filter((s): s is 'breakfast' | 'lunch' | 'dinner' =>
          validSlotTypes.has(s)
        );
        cleanedDaySlots[dayKey] = filtered.length > 0 ? filtered : ['dinner'];
      }
    }
    if (Object.keys(cleanedDaySlots).length > 0) {
      sanitized.daySlots = cleanedDaySlots;
    }
  }
  return sanitized;
}

function sanitizeWeeklySides(raw?: string[]): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of raw) {
    const trimmed = String(item || '').trim().slice(0, 120);
    if (trimmed && !seen.has(trimmed.toLowerCase())) {
      seen.add(trimmed.toLowerCase());
      cleaned.push(trimmed);
    }
    if (cleaned.length >= 25) break;
  }
  return cleaned;
}

function defaultHouseholdName(targetUser: User): string {
  const first = (targetUser.displayName || '').trim().split(/\s+/)[0];
  if (first) {
    return `${first}'s Kitchen`.slice(0, 80);
  }
  return 'Family Kitchen';
}

export function KitchenProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeHouseholdId, setActiveHouseholdId] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(() =>
    getCachedDriveAccessToken()
  );

  const [household, setHousehold] = useState<Household | null>(null);
  const [householdMembers, setHouseholdMembers] = useState<HouseholdMember[]>([]);
  const [pendingInvite, setPendingInvite] = useState<HouseholdInvitePreview | null>(null);
  const [pendingInviteError, setPendingInviteError] = useState<string | null>(null);

  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [mealPlans, setMealPlans] = useState<Record<string, MealPlan>>({});
  const [weekStartsOn, setWeekStartsOnState] = useState<WeekStartDay>(() => {
    try {
      const cached = window.localStorage.getItem(WEEK_START_STORAGE_KEY);
      return cached === 'sun' ? 'sun' : 'mon';
    } catch {
      return 'mon';
    }
  });

  const initialJoinCodeRef = useRef<string>(readUrlJoinParam());

  const createHouseholdForUser = useCallback(
    async (targetUser: User, migrateLegacyData: boolean, preferredWeekStart: WeekStartDay): Promise<string> => {
      const hhId = generateSafeDocId('hh');
      const inviteCode = generateInviteCode(8);
      const hhName = defaultHouseholdName(targetUser);
      const ownerDisplay = (targetUser.displayName || 'Kitchen Owner').slice(0, 100);

      const batch = writeBatch(db);
      batch.set(doc(db, 'households', hhId), {
        ownerId: targetUser.uid,
        name: hhName,
        inviteCode,
        weekStartsOn: preferredWeekStart,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'households', hhId, 'members', targetUser.uid), {
        uid: targetUser.uid,
        householdId: hhId,
        role: 'owner',
        displayName: ownerDisplay,
        joinedInviteCode: 'OWNER',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'householdInvites', inviteCode), {
        householdId: hhId,
        householdName: hhName,
        ownerId: targetUser.uid,
        inviteCode,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', targetUser.uid), {
        householdId: hhId,
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `households/${hhId}`);
      }

      if (migrateLegacyData) {
        try {
          const [recSnap, invSnap, planSnap] = await Promise.all([
            getDocs(
              query(
                collection(db, 'users', targetUser.uid, 'recipes'),
                where('ownerId', '==', targetUser.uid)
              )
            ),
            getDocs(
              query(
                collection(db, 'users', targetUser.uid, 'inventory'),
                where('ownerId', '==', targetUser.uid)
              )
            ),
            getDocs(
              query(
                collection(db, 'users', targetUser.uid, 'mealPlans'),
                where('ownerId', '==', targetUser.uid)
              )
            ),
          ]);

          const ops: Array<{ pathSegments: [string, string, string]; data: DocumentData }> = [];

          for (const d of recSnap.docs) {
            const raw = d.data() as RecipeInput;
            ops.push({
              pathSegments: ['recipes', d.id, hhId],
              data: {
                ownerId: targetUser.uid,
                householdId: hhId,
                ...sanitizeRecipeInput(raw),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
            });
          }

          for (const d of invSnap.docs) {
            const raw = d.data() as InventoryItemInput;
            ops.push({
              pathSegments: ['inventory', d.id, hhId],
              data: {
                ownerId: targetUser.uid,
                householdId: hhId,
                ...sanitizeInventoryInput(raw),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
            });
          }

          for (const d of planSnap.docs) {
            const raw = d.data() as Partial<MealPlan>;
            const weekId = String(raw.weekStart || d.id).replace(/[^a-zA-Z0-9_-]/g, '');
            if (weekId.length < 8 || weekId.length > 20) continue;
            ops.push({
              pathSegments: ['mealPlans', d.id, hhId],
              data: {
                ownerId: targetUser.uid,
                householdId: hhId,
                weekStart: weekId,
                slots: sanitizeSlots(raw.slots || {}),
                criteria: sanitizeCriteria(raw.criteria) || DEFAULT_CRITERIA,
                weeklySides: sanitizeWeeklySides(raw.weeklySides) ?? [],
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
            });
          }

          const CHUNK_SIZE = 400;
          for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
            const chunk = ops.slice(i, i + CHUNK_SIZE);
            const migBatch = writeBatch(db);
            for (const entry of chunk) {
              const [subCol, docId, targetHhId] = entry.pathSegments;
              migBatch.set(doc(db, 'households', targetHhId, subCol, docId), entry.data);
            }
            await migBatch.commit();
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, `households/${hhId}/migration`);
        }
      }

      return hhId;
    },
    []
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setCachedDriveAccessToken(null);
        setDriveAccessToken(null);
        setActiveHouseholdId(null);
        setHousehold(null);
        setHouseholdMembers([]);
        setPendingInvite(null);
        setRecipes([]);
        setInventory([]);
        setMealPlans({});
        setDataLoading(false);
        return;
      }

      setDataLoading(true);
      const userDocPath = `users/${nextUser.uid}`;
      const userDocRef = doc(db, 'users', nextUser.uid);

      try {
        const snap = await getDoc(userDocRef);
        let currentWeekStart: WeekStartDay = weekStartsOn;
        let resolvedHouseholdId = '';

        if (!snap.exists()) {
          await setDoc(userDocRef, {
            ownerId: nextUser.uid,
            displayName: (nextUser.displayName || 'Home Kitchen').slice(0, 100),
            weekStartsOn: currentWeekStart,
            householdId: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const data = snap.data();
          const pref = data?.weekStartsOn;
          if (pref === 'sun' || pref === 'mon') {
            currentWeekStart = pref;
            setWeekStartsOnState(pref);
            try {
              window.localStorage.setItem(WEEK_START_STORAGE_KEY, pref);
            } catch {
              // Ignore storage restrictions
            }
          }
          if (typeof data?.householdId === 'string' && data.householdId.trim()) {
            resolvedHouseholdId = data.householdId.trim();
          }
        }

        // Verify user is still an approved member of resolvedHouseholdId
        if (resolvedHouseholdId) {
          const memberSnap = await getDoc(
            doc(db, 'households', resolvedHouseholdId, 'members', nextUser.uid)
          );
          if (!memberSnap.exists()) {
            resolvedHouseholdId = '';
            await updateDoc(userDocRef, {
              householdId: '',
              updatedAt: serverTimestamp(),
            });
          }
        }

        // Check URL invite code (?join=...)
        const urlCode = initialJoinCodeRef.current || readUrlJoinParam();
        let hasBlockingInvitePrompt = false;

        if (urlCode && /^[A-Z0-9]{6,16}$/.test(urlCode)) {
          try {
            const inviteSnap = await getDoc(doc(db, 'householdInvites', urlCode));
            if (inviteSnap.exists()) {
              const invData = inviteSnap.data() as {
                householdId?: string;
                householdName?: string;
                active?: boolean;
              };
              if (invData.active && invData.householdId) {
                if (invData.householdId === resolvedHouseholdId) {
                  clearUrlJoinParam();
                  initialJoinCodeRef.current = '';
                } else {
                  setPendingInvite({
                    inviteCode: urlCode,
                    householdId: invData.householdId,
                    householdName: invData.householdName || 'Family Kitchen',
                    active: true,
                  });
                  hasBlockingInvitePrompt = !resolvedHouseholdId;
                }
              } else {
                setPendingInviteError('That household invite link is no longer active.');
                clearUrlJoinParam();
                initialJoinCodeRef.current = '';
              }
            } else {
              setPendingInviteError('That household invite link is invalid or expired.');
              clearUrlJoinParam();
              initialJoinCodeRef.current = '';
            }
          } catch {
            setPendingInviteError('Could not verify that invite link right now.');
            clearUrlJoinParam();
            initialJoinCodeRef.current = '';
          }
        } else if (urlCode) {
          clearUrlJoinParam();
          initialJoinCodeRef.current = '';
        }

        // If user has no active household and isn't deciding on a pending invite,
        // automatically provision a household and migrate any legacy personal data.
        if (!resolvedHouseholdId && !hasBlockingInvitePrompt) {
          resolvedHouseholdId = await createHouseholdForUser(
            nextUser,
            true,
            currentWeekStart
          );
        }

        setActiveHouseholdId(resolvedHouseholdId || null);
        if (!resolvedHouseholdId) {
          setDataLoading(false);
        }
      } catch (error) {
        setDataLoading(false);
        handleFirestoreError(error, OperationType.WRITE, userDocPath);
      }
    });

    return () => unsub();
  }, [createHouseholdForUser]);

  useEffect(() => {
    if (!user || !activeHouseholdId) return;

    let householdLoaded = false;
    let membersLoaded = false;
    let recipesLoaded = false;
    let inventoryLoaded = false;
    let plansLoaded = false;
    let recoveringFromRemoval = false;

    const checkDone = () => {
      if (
        householdLoaded &&
        membersLoaded &&
        recipesLoaded &&
        inventoryLoaded &&
        plansLoaded
      ) {
        setDataLoading(false);
      }
    };

    const handleHouseholdAccessError = async (
      error: unknown,
      op: OperationType,
      path: string
    ) => {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code || '')
          : '';
      if (code === 'permission-denied' && !recoveringFromRemoval) {
        recoveringFromRemoval = true;
        try {
          const memberSnap = await getDoc(
            doc(db, 'households', activeHouseholdId, 'members', user.uid)
          );
          if (!memberSnap.exists()) {
            const newHhId = await createHouseholdForUser(user, false, weekStartsOn);
            setActiveHouseholdId(newHhId);
            return;
          }
        } catch {
          // Fall through to structured error handler
        }
      }
      handleFirestoreError(error, op, path);
    };

    const hhPath = `households/${activeHouseholdId}`;
    const unsubHousehold = onSnapshot(
      doc(db, 'households', activeHouseholdId),
      (snap) => {
        if (snap.exists()) {
          setHousehold({
            ...(snap.data() as Omit<Household, 'id'>),
            id: snap.id,
          });
        } else {
          setHousehold(null);
        }
        householdLoaded = true;
        checkDone();
      },
      (error) => {
        void handleHouseholdAccessError(error, OperationType.GET, hhPath);
      }
    );

    const membersPath = `households/${activeHouseholdId}/members`;
    const membersQ = query(
      collection(db, 'households', activeHouseholdId, 'members'),
      where('householdId', '==', activeHouseholdId)
    );
    const unsubMembers = onSnapshot(
      membersQ,
      (snap) => {
        const list: HouseholdMember[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<HouseholdMember, 'id'>),
          id: d.id,
        }));
        list.sort((a, b) => {
          if (a.role !== b.role) return a.role === 'owner' ? -1 : 1;
          return a.displayName.localeCompare(b.displayName);
        });
        setHouseholdMembers(list);
        membersLoaded = true;
        checkDone();
      },
      (error) => {
        void handleHouseholdAccessError(error, OperationType.LIST, membersPath);
      }
    );

    const recipesPath = `households/${activeHouseholdId}/recipes`;
    const recipesQ = query(
      collection(db, 'households', activeHouseholdId, 'recipes'),
      where('householdId', '==', activeHouseholdId)
    );
    const unsubRecipes = onSnapshot(
      recipesQ,
      (snap) => {
        const list: Recipe[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<Recipe, 'id'>),
          id: d.id,
        }));
        list.sort((a, b) => a.title.localeCompare(b.title));
        setRecipes(list);
        recipesLoaded = true;
        checkDone();
      },
      (error) => {
        void handleHouseholdAccessError(error, OperationType.LIST, recipesPath);
      }
    );

    const inventoryPath = `households/${activeHouseholdId}/inventory`;
    const inventoryQ = query(
      collection(db, 'households', activeHouseholdId, 'inventory'),
      where('householdId', '==', activeHouseholdId)
    );
    const unsubInventory = onSnapshot(
      inventoryQ,
      (snap) => {
        const list: InventoryItem[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<InventoryItem, 'id'>),
          id: d.id,
        }));
        list.sort((a, b) => a.name.localeCompare(b.name));
        setInventory(list);
        inventoryLoaded = true;
        checkDone();
      },
      (error) => {
        void handleHouseholdAccessError(error, OperationType.LIST, inventoryPath);
      }
    );

    const plansPath = `households/${activeHouseholdId}/mealPlans`;
    const plansQ = query(
      collection(db, 'households', activeHouseholdId, 'mealPlans'),
      where('householdId', '==', activeHouseholdId)
    );
    const unsubPlans = onSnapshot(
      plansQ,
      (snap) => {
        const next: Record<string, MealPlan> = {};
        for (const d of snap.docs) {
          next[d.id] = { ...(d.data() as Omit<MealPlan, 'id'>), id: d.id };
        }
        setMealPlans(next);
        plansLoaded = true;
        checkDone();
      },
      (error) => {
        void handleHouseholdAccessError(error, OperationType.LIST, plansPath);
      }
    );

    const userDocRef = doc(db, 'users', user.uid);
    const unsubProfile = onSnapshot(
      userDocRef,
      (snap) => {
        const data = snap.data();
        const pref = data?.weekStartsOn;
        if (pref === 'sun' || pref === 'mon') {
          setWeekStartsOnState(pref);
          try {
            window.localStorage.setItem(WEEK_START_STORAGE_KEY, pref);
          } catch {
            // Ignore storage restrictions
          }
        }
        const remoteHhId =
          typeof data?.householdId === 'string' ? data.householdId.trim() : '';
        if (remoteHhId && remoteHhId !== activeHouseholdId) {
          setActiveHouseholdId(remoteHhId);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
      }
    );

    return () => {
      unsubHousehold();
      unsubMembers();
      unsubRecipes();
      unsubInventory();
      unsubPlans();
      unsubProfile();
    };
  }, [user, activeHouseholdId, createHouseholdForUser, weekStartsOn]);

  const loginWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, basicGoogleProvider);
    } catch (error) {
      setAuthError(formatAuthError(error));
    }
  }, []);

  const connectGoogleDrive = useCallback(async (): Promise<string | null> => {
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      const token = cred?.accessToken || null;
      if (!token) {
        throw new Error('Google Drive permission token was not returned.');
      }
      setCachedDriveAccessToken(token);
      setDriveAccessToken(token);
      return token;
    } catch (error) {
      setAuthError(formatAuthError(error));
      return null;
    }
  }, []);

  const clearDriveToken = useCallback(() => {
    setCachedDriveAccessToken(null);
    setDriveAccessToken(null);
  }, []);

  const logout = useCallback(async () => {
    setCachedDriveAccessToken(null);
    setDriveAccessToken(null);
    await signOut(auth);
  }, []);

  const lookupInviteCode = useCallback(
    async (codeOrLink: string): Promise<HouseholdInvitePreview> => {
      if (!user) throw new Error('Please sign in first.');
      const code = extractInviteCode(codeOrLink);
      if (!/^[A-Z0-9]{6,16}$/.test(code)) {
        throw new Error('Enter a valid 6–16 character household invite code or link.');
      }
      const snap = await getDoc(doc(db, 'householdInvites', code));
      if (!snap.exists()) {
        throw new Error('No household matched that invite code. Check with your family member for the latest code.');
      }
      const data = snap.data() as {
        householdId?: string;
        householdName?: string;
        active?: boolean;
      };
      if (!data.active || !data.householdId) {
        throw new Error('That invite code is no longer active.');
      }
      return {
        inviteCode: code,
        householdId: data.householdId,
        householdName: data.householdName || 'Family Kitchen',
        active: true,
      };
    },
    [user]
  );

  const joinHouseholdByCode = useCallback(
    async (codeOrLink: string): Promise<HouseholdInvitePreview> => {
      if (!user) throw new Error('Please sign in first.');
      const preview = await lookupInviteCode(codeOrLink);
      if (preview.householdId === activeHouseholdId) {
        clearUrlJoinParam();
        initialJoinCodeRef.current = '';
        setPendingInvite(null);
        return preview;
      }

      const memberRef = doc(db, 'households', preview.householdId, 'members', user.uid);
      const userRef = doc(db, 'users', user.uid);
      const existingMemberSnap = await getDoc(memberRef);

      try {
        if (existingMemberSnap.exists()) {
          await updateDoc(userRef, {
            householdId: preview.householdId,
            updatedAt: serverTimestamp(),
          });
        } else {
          const batch = writeBatch(db);
          batch.set(memberRef, {
            uid: user.uid,
            householdId: preview.householdId,
            role: 'member',
            displayName: (user.displayName || 'Family Member').slice(0, 100),
            joinedInviteCode: preview.inviteCode,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.update(userRef, {
            householdId: preview.householdId,
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : '';
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
          throw new Error(
            'That invite code could not be verified—it may have been regenerated by the household owner.'
          );
        }
        handleFirestoreError(error, OperationType.WRITE, `households/${preview.householdId}/members/${user.uid}`);
      }

      clearUrlJoinParam();
      initialJoinCodeRef.current = '';
      setPendingInvite(null);
      setPendingInviteError(null);
      setDataLoading(true);
      setActiveHouseholdId(preview.householdId);
      return preview;
    },
    [user, activeHouseholdId, lookupInviteCode]
  );

  const dismissPendingInvite = useCallback(async () => {
    clearUrlJoinParam();
    initialJoinCodeRef.current = '';
    setPendingInvite(null);
    setPendingInviteError(null);

    if (user && !activeHouseholdId) {
      setDataLoading(true);
      const hhId = await createHouseholdForUser(user, true, weekStartsOn);
      setActiveHouseholdId(hhId);
    }
  }, [user, activeHouseholdId, createHouseholdForUser, weekStartsOn]);

  const clearPendingInviteError = useCallback(() => {
    setPendingInviteError(null);
  }, []);

  const renameHousehold = useCallback(
    async (name: string) => {
      if (!user || !household) throw new Error('Not authenticated');
      if (household.ownerId !== user.uid) {
        throw new Error('Only the household owner can rename this kitchen.');
      }
      const trimmed = name.trim().slice(0, 80);
      if (!trimmed) throw new Error('Household name cannot be empty.');
      const path = `households/${household.id}`;
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'households', household.id), {
          name: trimmed,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'householdInvites', household.inviteCode), {
          householdName: trimmed,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, household]
  );

  const regenerateInviteCode = useCallback(async (): Promise<string> => {
    if (!user || !household) throw new Error('Not authenticated');
    if (household.ownerId !== user.uid) {
      throw new Error('Only the household owner can regenerate the invite code.');
    }
    const newCode = generateInviteCode(8);
    const oldCode = household.inviteCode;
    const path = `households/${household.id}`;
    try {
      const batch = writeBatch(db);
      if (oldCode && oldCode !== newCode) {
        batch.delete(doc(db, 'householdInvites', oldCode));
      }
      batch.set(doc(db, 'householdInvites', newCode), {
        householdId: household.id,
        householdName: household.name,
        ownerId: user.uid,
        inviteCode: newCode,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'households', household.id), {
        inviteCode: newCode,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return newCode;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }, [user, household]);

  const removeHouseholdMember = useCallback(
    async (memberUid: string) => {
      if (!user || !household) throw new Error('Not authenticated');
      if (household.ownerId !== user.uid) {
        throw new Error('Only the household owner can remove members.');
      }
      if (memberUid === user.uid) {
        throw new Error('Owners cannot remove themselves from their household.');
      }
      const path = `households/${household.id}/members/${memberUid}`;
      try {
        await deleteDoc(doc(db, 'households', household.id, 'members', memberUid));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [user, household]
  );

  const leaveCurrentHousehold = useCallback(async () => {
    if (!user || !household) throw new Error('Not authenticated');
    if (household.ownerId === user.uid) {
      throw new Error('Owners cannot leave their own household. You can join another household with an invite code.');
    }
    const memberPath = `households/${household.id}/members/${user.uid}`;
    setDataLoading(true);
    try {
      await deleteDoc(doc(db, 'households', household.id, 'members', user.uid));
      const newHhId = await createHouseholdForUser(user, false, weekStartsOn);
      setActiveHouseholdId(newHhId);
    } catch (error) {
      setDataLoading(false);
      handleFirestoreError(error, OperationType.DELETE, memberPath);
    }
  }, [user, household, createHouseholdForUser, weekStartsOn]);

  const addRecipe = useCallback(
    async (input: RecipeInput): Promise<string> => {
      if (!user || !activeHouseholdId) throw new Error('Not authenticated');
      const id = generateSafeDocId('rec');
      const path = `households/${activeHouseholdId}/recipes/${id}`;
      try {
        await setDoc(doc(db, 'households', activeHouseholdId, 'recipes', id), {
          ownerId: user.uid,
          householdId: activeHouseholdId,
          ...sanitizeRecipeInput(input),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return id;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [user, activeHouseholdId]
  );

  const updateRecipe = useCallback(
    async (id: string, input: RecipeInput) => {
      if (!user || !activeHouseholdId) throw new Error('Not authenticated');
      const path = `households/${activeHouseholdId}/recipes/${id}`;
      try {
        await updateDoc(doc(db, 'households', activeHouseholdId, 'recipes', id), {
          ...sanitizeRecipeInput(input),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, activeHouseholdId]
  );

  const deleteRecipe = useCallback(
    async (id: string) => {
      if (!user || !activeHouseholdId) throw new Error('Not authenticated');
      const path = `households/${activeHouseholdId}/recipes/${id}`;
      try {
        await deleteDoc(doc(db, 'households', activeHouseholdId, 'recipes', id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [user, activeHouseholdId]
  );

  const toggleRecipeFavorite = useCallback(
    async (recipe: Recipe) => {
      if (!user || !activeHouseholdId) throw new Error('Not authenticated');
      const path = `households/${activeHouseholdId}/recipes/${recipe.id}`;
      try {
        await updateDoc(doc(db, 'households', activeHouseholdId, 'recipes', recipe.id), {
          isFavorite: !recipe.isFavorite,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, activeHouseholdId]
  );

  const updateRecipeSeasons = useCallback(
    async (recipe: Recipe, seasons: Season[]) => {
      if (!user || !activeHouseholdId) throw new Error('Not authenticated');
      const path = `households/${activeHouseholdId}/recipes/${recipe.id}`;
      const allowedSeasons = new Set<Season>(['spring', 'summer', 'fall', 'winter']);
      const cleanSeasons: Season[] = [];
      for (const s of seasons) {
        if (allowedSeasons.has(s) && !cleanSeasons.includes(s)) {
          cleanSeasons.push(s);
        }
        if (cleanSeasons.length >= 4) break;
      }
      try {
        await updateDoc(doc(db, 'households', activeHouseholdId, 'recipes', recipe.id), {
          seasons: cleanSeasons,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, activeHouseholdId]
  );

  const logRecipeEaten = useCallback(
    async (recipe: Recipe, deductInventory: boolean) => {
      if (!user || !activeHouseholdId) throw new Error('Not authenticated');
      const recipePath = `households/${activeHouseholdId}/recipes/${recipe.id}`;
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'households', activeHouseholdId, 'recipes', recipe.id), {
          timesEaten: Math.min(10000, recipe.timesEaten + 1),
          updatedAt: serverTimestamp(),
        });

        if (deductInventory) {
          const updatedIds = new Set<string>();
          for (const ing of recipe.ingredients) {
            if (ing.optional) continue;
            const match = findMatchingInventoryItem(ing.name, inventory);
            if (match && !updatedIds.has(match.id) && match.quantity > 0) {
              updatedIds.add(match.id);
              const deductAmt =
                match.unit.toLowerCase() === ing.unit.toLowerCase()
                  ? ing.quantity
                  : Math.min(1, match.quantity);
              const nextQty = Math.max(0, Number((match.quantity - deductAmt).toFixed(2)));
              batch.update(doc(db, 'households', activeHouseholdId, 'inventory', match.id), {
                quantity: nextQty,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }

        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, recipePath);
      }
    },
    [user, activeHouseholdId, inventory]
  );

  const addInventoryItem = useCallback(
    async (input: InventoryItemInput): Promise<string> => {
      if (!user || !activeHouseholdId) throw new Error('Not authenticated');
      const id = generateSafeDocId('inv');
      const path = `households/${activeHouseholdId}/inventory/${id}`;
      try {
        await setDoc(doc(db, 'households', activeHouseholdId, 'inventory', id), {
          ownerId: user.uid,
          householdId: activeHouseholdId,
          ...sanitizeInventoryInput(input),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return id;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [user, activeHouseholdId]
  );

  const updateInventoryItem = useCallback(
    async (id: string, input: InventoryItemInput) => {
      if (!user || !activeHouseholdId) throw new Error('Not authenticated');
      const path = `households/${activeHouseholdId}/inventory/${id}`;
      try {
        await updateDoc(doc(db, 'households', activeHouseholdId, 'inventory', id), {
          ...sanitizeInventoryInput(input),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, activeHouseholdId]
  );

  const adjustInventoryQuantity = useCallback(
    async (item: InventoryItem, delta: number) => {
      if (!user || !activeHouseholdId) throw new Error('Not authenticated');
      const path = `households/${activeHouseholdId}/inventory/${item.id}`;
      const nextQty = Math.max(0, Math.min(100000, Number((item.quantity + delta).toFixed(2))));
      try {
        await updateDoc(doc(db, 'households', activeHouseholdId, 'inventory', item.id), {
          quantity: nextQty,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, activeHouseholdId]
  );

  const deleteInventoryItem = useCallback(
    async (id: string) => {
      if (!user || !activeHouseholdId) throw new Error('Not authenticated');
      const path = `households/${activeHouseholdId}/inventory/${id}`;
      try {
        await deleteDoc(doc(db, 'households', activeHouseholdId, 'inventory', id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [user, activeHouseholdId]
  );

  const saveMealPlan = useCallback(
    async (
      weekStart: string,
      slots: Record<string, MealPlanSlot>,
      criteria?: RandomizerCriteria,
      weeklySides?: string[]
    ) => {
      if (!user || !activeHouseholdId) throw new Error('Not authenticated');
      const safeWeekId = weekStart.replace(/[^a-zA-Z0-9_-]/g, '');
      const path = `households/${activeHouseholdId}/mealPlans/${safeWeekId}`;
      const existingPlan = mealPlans[safeWeekId];

      const cleanSlots = sanitizeSlots(slots);
      const sanitizedCriteria = sanitizeCriteria(criteria);
      const sanitizedSides = sanitizeWeeklySides(weeklySides);

      try {
        if (existingPlan) {
          const patch: Record<string, unknown> = {
            slots: cleanSlots,
            updatedAt: serverTimestamp(),
          };
          if (sanitizedCriteria) {
            patch.criteria = sanitizedCriteria;
          }
          if (sanitizedSides !== undefined) {
            patch.weeklySides = sanitizedSides;
          }
          await updateDoc(
            doc(db, 'households', activeHouseholdId, 'mealPlans', safeWeekId),
            patch
          );
        } else {
          await setDoc(
            doc(db, 'households', activeHouseholdId, 'mealPlans', safeWeekId),
            {
              ownerId: user.uid,
              householdId: activeHouseholdId,
              weekStart: safeWeekId,
              slots: cleanSlots,
              criteria: sanitizedCriteria || DEFAULT_CRITERIA,
              weeklySides: sanitizedSides ?? [],
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }
          );
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    },
    [user, activeHouseholdId, mealPlans]
  );

  const setWeekStartsOn = useCallback(
    async (startDay: WeekStartDay) => {
      const safeDay: WeekStartDay = startDay === 'sun' ? 'sun' : 'mon';
      setWeekStartsOnState(safeDay);
      try {
        window.localStorage.setItem(WEEK_START_STORAGE_KEY, safeDay);
      } catch {
        // Ignore storage restrictions
      }
      if (!user) return;
      const path = `users/${user.uid}`;
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          weekStartsOn: safeDay,
          updatedAt: serverTimestamp(),
        });
        if (household && household.ownerId === user.uid) {
          await updateDoc(doc(db, 'households', household.id), {
            weekStartsOn: safeDay,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, household]
  );

  const loadStarterKitchen = useCallback(async () => {
    if (!user || !activeHouseholdId) throw new Error('Not authenticated');
    const batchPath = `households/${activeHouseholdId}/starterBatch`;
    try {
      const batch = writeBatch(db);
      for (const rec of STARTER_RECIPES) {
        const id = generateSafeDocId('rec');
        batch.set(doc(db, 'households', activeHouseholdId, 'recipes', id), {
          ownerId: user.uid,
          householdId: activeHouseholdId,
          ...sanitizeRecipeInput(rec),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const inv of STARTER_INVENTORY) {
        const id = generateSafeDocId('inv');
        batch.set(doc(db, 'households', activeHouseholdId, 'inventory', id), {
          ownerId: user.uid,
          householdId: activeHouseholdId,
          ...sanitizeInventoryInput(inv),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, batchPath);
    }
  }, [user, activeHouseholdId]);

  return (
    <KitchenContext.Provider
      value={{
        user,
        authReady,
        dataLoading,
        household,
        householdMembers,
        pendingInvite,
        pendingInviteError,
        recipes,
        inventory,
        mealPlans,
        authError,
        driveAccessToken,
        loginWithGoogle,
        connectGoogleDrive,
        clearDriveToken,
        logout,
        addRecipe,
        updateRecipe,
        deleteRecipe,
        toggleRecipeFavorite,
        updateRecipeSeasons,
        logRecipeEaten,
        addInventoryItem,
        updateInventoryItem,
        adjustInventoryQuantity,
        deleteInventoryItem,
        saveMealPlan,
        weekStartsOn,
        setWeekStartsOn,
        loadStarterKitchen,
        lookupInviteCode,
        joinHouseholdByCode,
        dismissPendingInvite,
        clearPendingInviteError,
        renameHousehold,
        regenerateInviteCode,
        removeHouseholdMember,
        leaveCurrentHousehold,
      }}
    >
      {children}
    </KitchenContext.Provider>
  );
}

export function useKitchen() {
  const ctx = useContext(KitchenContext);
  if (!ctx) throw new Error('useKitchen must be used inside KitchenProvider');
  return ctx;
}
