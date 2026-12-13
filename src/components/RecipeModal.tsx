import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useKitchen } from '../context/KitchenContext';
import {
  DriveAuthExpiredError,
  findRecipesFolders,
  isSupportedRecipeDriveFile,
  listDriveFolderContents,
  parseRecipeFromDriveFile,
  type DriveFileItem,
} from '../lib/driveApi';
import { auth } from '../lib/firebase';
import { compressRecipeArtwork } from '../lib/imageUtils';
import { SEASON_OPTIONS } from '../lib/plannerEngine';
import type {
  EffortLevel,
  MealType,
  Recipe,
  RecipeIngredient,
  RecipeInput,
  Season,
} from '../types/kitchen';
import { GoogleSignInButton } from './GoogleSignInButton';

interface RecipeModalProps {
  isOpen: boolean;
  initialRecipe?: Recipe | null;
  initialImportOpen?: boolean;
  onClose: () => void;
  onSave: (input: RecipeInput) => Promise<void>;
}

type ImportTab = 'text' | 'url' | 'pdf' | 'drive';

const MEAL_TYPE_OPTIONS: { value: MealType; label: string }[] = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'dinner', label: 'Dinner' },
  { value: 'snack', label: 'Snack' },
];

const PROTEIN_OPTIONS = [
  'chicken',
  'fish',
  'beef',
  'pork',
  'eggs',
  'vegetarian',
  'vegan',
  'other',
];

const CURATED_IMAGES = [
  { label: 'No Photo (Typographic Card)', value: '' },
  {
    label: 'Pan-Seared Salmon & Asparagus',
    value: '/src/assets/images/recipe_roast_salmon_1796054205620.jpg',
  },
  {
    label: 'Tomato Basil Rigatoni',
    value: '/src/assets/images/recipe_tomato_pasta_1796054206290.jpg',
  },
  {
    label: 'Sesame Broccoli & Egg Rice Bowl',
    value: '/src/assets/images/recipe_miso_bowl_1796054206014.jpg',
  },
  {
    label: 'Cast-Iron Herb Chicken & Potatoes',
    value: '/src/assets/images/recipe_herb_chicken_1796054206162.jpg',
  },
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read the selected PDF file.'));
    reader.readAsDataURL(file);
  });
}

export function RecipeModal({
  isOpen,
  initialRecipe,
  initialImportOpen = false,
  onClose,
  onSave,
}: RecipeModalProps) {
  const [title, setTitle] = useState('');
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [mealTypes, setMealTypes] = useState<MealType[]>(['dinner']);
  const [cuisine, setCuisine] = useState('Everyday');
  const [prepMinutes, setPrepMinutes] = useState(10);
  const [cookMinutes, setCookMinutes] = useState(20);
  const [servings, setServings] = useState(2);
  const [proteinType, setProteinType] = useState('chicken');
  const [effort, setEffort] = useState<EffortLevel>('quick');
  const [tagsText, setTagsText] = useState('');
  const [ingredients, setIngredients] = useState<RecipeIngredient[]>([
    { name: '', quantity: 1, unit: 'pcs', optional: false },
  ]);
  const [steps, setSteps] = useState<string[]>(['']);
  const [notes, setNotes] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [artworkProcessing, setArtworkProcessing] = useState(false);
  const [artworkError, setArtworkError] = useState<string | null>(null);
  const artworkInputRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const { driveAccessToken, connectGoogleDrive, clearDriveToken } = useKitchen();

  // Import panel state
  const [showImporter, setShowImporter] = useState(false);
  const [importTab, setImportTab] = useState<ImportTab>('text');
  const [importText, setImportText] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importPdfFile, setImportPdfFile] = useState<File | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [selectedDriveFileId, setSelectedDriveFileId] = useState('');
  const [loadingDriveList, setLoadingDriveList] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setImportError(null);
    setImportNotice(null);
    setArtworkProcessing(false);
    setArtworkError(null);
    setShowImporter(Boolean(initialImportOpen && !initialRecipe));
    setImportTab('text');
    setImportText('');
    setImportUrl('');
    setImportPdfFile(null);
    setSelectedDriveFileId('');

    if (initialRecipe) {
      setTitle(initialRecipe.title);
      setSeasons(Array.isArray(initialRecipe.seasons) ? initialRecipe.seasons : []);
      setMealTypes(initialRecipe.mealTypes.length ? initialRecipe.mealTypes : ['dinner']);
      setCuisine(initialRecipe.cuisine || 'Everyday');
      setPrepMinutes(initialRecipe.prepMinutes);
      setCookMinutes(initialRecipe.cookMinutes);
      setServings(initialRecipe.servings);
      setProteinType(initialRecipe.proteinType || 'other');
      setEffort(initialRecipe.effort || 'moderate');
      setTagsText(initialRecipe.tags.join(', '));
      setIngredients(
        initialRecipe.ingredients.length > 0
          ? initialRecipe.ingredients
          : [{ name: '', quantity: 1, unit: 'pcs', optional: false }]
      );
      setSteps(initialRecipe.steps.length > 0 ? initialRecipe.steps : ['']);
      setNotes(initialRecipe.notes || '');
      setImageUrl(initialRecipe.imageUrl || '');
    } else {
      setTitle('');
      setSeasons([]);
      setMealTypes(['dinner']);
      setCuisine('Everyday');
      setPrepMinutes(10);
      setCookMinutes(20);
      setServings(2);
      setProteinType('chicken');
      setEffort('quick');
      setTagsText('');
      setIngredients([{ name: '', quantity: 1, unit: 'pcs', optional: false }]);
      setSteps(['']);
      setNotes('');
      setImageUrl('');
    }
  }, [isOpen, initialRecipe, initialImportOpen]);

  if (!isOpen) return null;

  const loadDriveRecipeFiles = async (token: string) => {
    setLoadingDriveList(true);
    setImportError(null);
    try {
      const folders = await findRecipesFolders(token, 'Recipes');
      if (folders.length === 0) {
        setDriveFiles([]);
        setImportError('No folder named "Recipes" found in Google Drive. Use the Drive "Recipes" sidebar tab to browse all folders.');
        return;
      }
      const items = await listDriveFolderContents(token, folders[0].id);
      const supported = items.filter(isSupportedRecipeDriveFile);
      setDriveFiles(supported);
      if (supported.length > 0) {
        setSelectedDriveFileId(supported[0].id);
      }
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearDriveToken();
      }
      setImportError(
        err instanceof Error ? err.message : 'Unable to load Google Drive files.'
      );
    } finally {
      setLoadingDriveList(false);
    }
  };

  const handleExtractRecipe = async () => {
    setImportError(null);
    setImportNotice(null);

    if (importTab === 'drive') {
      if (!driveAccessToken) {
        setImportError('Connect Google Drive first.');
        return;
      }
      const chosenFile = driveFiles.find((f) => f.id === selectedDriveFileId);
      if (!chosenFile) {
        setImportError('Select a file from your Recipes folder.');
        return;
      }
      setExtracting(true);
      try {
        const parsed = await parseRecipeFromDriveFile(driveAccessToken, chosenFile);
        setTitle(parsed.title);
        setSeasons(Array.isArray(parsed.seasons) ? parsed.seasons : []);
        setMealTypes(parsed.mealTypes.length ? parsed.mealTypes : ['dinner']);
        setCuisine(parsed.cuisine || 'Everyday');
        setPrepMinutes(parsed.prepMinutes);
        setCookMinutes(parsed.cookMinutes);
        setServings(parsed.servings);
        setProteinType(parsed.proteinType || 'other');
        setEffort(parsed.effort || 'moderate');
        setTagsText(parsed.tags.join(', '));
        setIngredients(
          parsed.ingredients.length > 0
            ? parsed.ingredients
            : [{ name: '', quantity: 1, unit: 'pcs', optional: false }]
        );
        setSteps(parsed.steps.length > 0 ? parsed.steps : ['']);
        setNotes(parsed.notes || '');
        setImportNotice('Recipe details extracted from Google Drive. Review and click Save Entry.');
        setShowImporter(false);
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          clearDriveToken();
        }
        setImportError(
          err instanceof Error ? err.message : 'Unable to read recipe from Google Drive.'
        );
      } finally {
        setExtracting(false);
      }
      return;
    }

    let payload: Record<string, unknown>;
    if (importTab === 'text') {
      if (!importText.trim()) {
        setImportError('Paste recipe text before extracting.');
        return;
      }
      payload = { mode: 'text', text: importText.trim() };
    } else if (importTab === 'url') {
      if (!importUrl.trim()) {
        setImportError('Enter a recipe web URL starting with https:// or http://.');
        return;
      }
      payload = { mode: 'url', url: importUrl.trim() };
    } else {
      if (!importPdfFile) {
        setImportError('Select a .pdf file to read.');
        return;
      }
      if (importPdfFile.size > 10 * 1024 * 1024) {
        setImportError('PDF file must be 10 MB or smaller.');
        return;
      }
      const fileBase64 = await fileToBase64(importPdfFile);
      payload = {
        mode: 'pdf',
        mimeType: 'application/pdf',
        fileBase64,
      };
    }

    setExtracting(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        throw new Error('Please sign in to extract recipes.');
      }

      const resp = await fetch('/api/parse-recipe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      });

      const data = (await resp.json()) as {
        error?: string;
        recipe?: {
          title: string;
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
        };
      };

      if (!resp.ok || !data.recipe) {
        throw new Error(data.error || 'Could not extract recipe from that source.');
      }

      const r = data.recipe;
      setTitle(r.title);
      setSeasons(Array.isArray(r.seasons) ? r.seasons : []);
      setMealTypes(r.mealTypes.length ? r.mealTypes : ['dinner']);
      setCuisine(r.cuisine || 'Everyday');
      setPrepMinutes(r.prepMinutes);
      setCookMinutes(r.cookMinutes);
      setServings(r.servings);
      setProteinType(r.proteinType || 'other');
      setEffort(r.effort || 'moderate');
      setTagsText(r.tags.join(', '));
      setIngredients(
        r.ingredients.length > 0
          ? r.ingredients
          : [{ name: '', quantity: 1, unit: 'pcs', optional: false }]
      );
      setSteps(r.steps.length > 0 ? r.steps : ['']);
      setNotes(
        importTab === 'url' && importUrl.trim()
          ? [r.notes, `Source: ${importUrl.trim()}`].filter(Boolean).join('\n')
          : r.notes || ''
      );

      setImportNotice('Recipe details extracted below. Review and click Save Entry.');
      setShowImporter(false);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Unable to read recipe from that source.'
      );
    } finally {
      setExtracting(false);
    }
  };

  const toggleMealType = (mt: MealType) => {
    setMealTypes((prev) => {
      if (prev.includes(mt)) {
        return prev.length > 1 ? prev.filter((x) => x !== mt) : prev;
      }
      return [...prev, mt];
    });
  };

  const toggleSeason = (season: Season) => {
    setSeasons((prev) =>
      prev.includes(season) ? prev.filter((s) => s !== season) : [...prev, season]
    );
  };

  const handleAddIngredient = () => {
    if (ingredients.length >= 40) return;
    setIngredients((prev) => [
      ...prev,
      { name: '', quantity: 1, unit: 'pcs', optional: false },
    ]);
  };

  const handleIngredientChange = (
    idx: number,
    patch: Partial<RecipeIngredient>
  ) => {
    setIngredients((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const handleRemoveIngredient = (idx: number) => {
    setIngredients((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleArtworkFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setArtworkError(null);
    setArtworkProcessing(true);
    try {
      const dataUrl = await compressRecipeArtwork(file);
      setImageUrl(dataUrl);
    } catch (err) {
      setArtworkError(
        err instanceof Error ? err.message : 'Could not load that image file.'
      );
    } finally {
      setArtworkProcessing(false);
    }
  };

  const isPresetArtwork = CURATED_IMAGES.some((img) => img.value === imageUrl);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('Please enter a title for this recipe.');
      return;
    }
    const validIngredients = ingredients.filter((i) => i.name.trim().length > 0);
    if (validIngredients.length === 0) {
      setFormError('Add at least one ingredient so pantry matching can track it.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const parsedTags = tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10);

      await onSave({
        title: title.trim(),
        kind: 'recipe',
        seasons,
        mealTypes,
        cuisine: cuisine.trim() || 'Everyday',
        prepMinutes: Number(prepMinutes) || 0,
        cookMinutes: Number(cookMinutes) || 0,
        servings: Math.max(1, Number(servings) || 2),
        proteinType,
        effort,
        tags: parsedTags,
        ingredients: validIngredients,
        steps: steps.map((s) => s.trim()).filter(Boolean),
        notes: notes.trim(),
        imageUrl,
        timesEaten: initialRecipe?.timesEaten ?? 0,
        isFavorite: initialRecipe?.isFavorite ?? false,
      });
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recipe-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 id="recipe-modal-title" className="font-display text-lg font-semibold text-slate-900">
            {initialRecipe ? 'Edit Recipe' : 'Add Recipe'}
          </h2>
          <div className="flex items-center gap-2">
            {!initialRecipe && (
              <button
                type="button"
                onClick={() => setShowImporter((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  showImporter
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-800" />
                {showImporter ? 'Hide Importer' : 'Import Text / URL / PDF'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Close dialog"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Smart Recipe Importer Panel */}
          {showImporter && !initialRecipe && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Read Recipe From Source
                  </h3>
                  <p className="text-xs text-slate-500">
                    Automatically extracts ingredients, measurements, times, and steps into the form below.
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setImportTab('text');
                      setImportError(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      importTab === 'text'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Paste Text
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImportTab('url');
                      setImportError(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      importTab === 'url'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    Web URL
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImportTab('pdf');
                      setImportError(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      importTab === 'pdf'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    PDF File
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImportTab('drive');
                      setImportError(null);
                      if (driveAccessToken && driveFiles.length === 0) {
                        void loadDriveRecipeFiles(driveAccessToken);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      importTab === 'drive'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Google Drive
                  </button>
                </div>
              </div>

              {importTab === 'text' && (
                <textarea
                  rows={4}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="Paste any recipe text, ingredient list, or cooking instructions here..."
                  className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                />
              )}

              {importTab === 'url' && (
                <input
                  type="url"
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                  placeholder="https://example.com/recipes/lemon-herb-chicken"
                  className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                />
              )}

              {importTab === 'pdf' && (
                <label className="block border border-dashed border-slate-300 bg-white rounded-lg p-4 text-center cursor-pointer hover:border-emerald-700 transition-colors">
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => setImportPdfFile(e.target.files?.[0] || null)}
                    className="sr-only"
                  />
                  <Upload className="w-5 h-5 text-slate-400 mx-auto mb-1.5" />
                  <p className="text-sm font-medium text-slate-800">
                    {importPdfFile ? importPdfFile.name : 'Choose a .pdf recipe file'}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {importPdfFile
                      ? `${(importPdfFile.size / 1024).toFixed(0)} KB · Ready to read`
                      : 'Supports cookbook scans and recipe PDFs up to 10 MB'}
                  </p>
                </label>
              )}

              {importTab === 'drive' && (
                <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                  {!driveAccessToken ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-xs text-slate-600">
                        Sign in to access your Google Drive &ldquo;Recipes&rdquo; folder.
                      </p>
                      <GoogleSignInButton
                        label="Connect Google Drive"
                        onClick={async () => {
                          const token = await connectGoogleDrive();
                          if (token) {
                            await loadDriveRecipeFiles(token);
                          }
                        }}
                      />
                    </div>
                  ) : loadingDriveList ? (
                    <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-800" />
                      Searching your &ldquo;Recipes&rdquo; folder...
                    </div>
                  ) : driveFiles.length === 0 ? (
                    <p className="text-xs text-slate-500 py-1">
                      No supported Docs, PDFs, or text files found in the root of &ldquo;Recipes&rdquo;. Use the Drive &ldquo;Recipes&rdquo; tab in the sidebar to browse subfolders.
                    </p>
                  ) : (
                    <select
                      aria-label="Choose a Google Drive recipe file"
                      value={selectedDriveFileId}
                      onChange={(e) => setSelectedDriveFileId(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      {driveFiles.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {importError && (
                <p className="text-xs text-red-700 font-medium">{importError}</p>
              )}

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  disabled={extracting}
                  onClick={() => void handleExtractRecipe()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  {extracting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Reading Recipe...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      Extract Recipe Details
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {importNotice && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-900">
              {importNotice}
            </div>
          )}

          {formError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
              {formError}
            </div>
          )}

          {/* Seasons (Optional multi-select) */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <label className="block text-xs font-medium text-slate-600">
                Seasons (Optional · Select multiple)
              </label>
              <span className="text-[11px] text-slate-400">
                {seasons.length === 0 || seasons.length === 4
                  ? 'Year-round (any season)'
                  : 'Matches selected seasons'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {SEASON_OPTIONS.map((opt) => {
                const active = seasons.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleSeason(opt.value)}
                    className={`px-3.5 py-1.5 text-sm font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-emerald-800 text-white border-emerald-800'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="recipe-title" className="block text-xs font-medium text-slate-700 mb-1.5">
                Title
              </label>
              <input
                id="recipe-title"
                type="text"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Crispy Skillet Salmon & Asparagus"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-800"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Meal Slots
              </span>
              <div className="flex flex-wrap gap-1.5">
                {MEAL_TYPE_OPTIONS.map((opt) => {
                  const active = mealTypes.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleMealType(opt.value)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-emerald-800 text-white border-emerald-800'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="recipe-protein" className="block text-xs font-medium text-slate-700 mb-1.5">
                Primary Protein / Diet Category
              </label>
              <select
                id="recipe-protein"
                value={proteinType}
                onChange={(e) => setProteinType(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-800"
              >
                {PROTEIN_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p.charAt(0).toUpperCase() + p.slice(1)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="recipe-cuisine" className="block text-xs font-medium text-slate-700 mb-1.5">
                Cuisine / Style
              </label>
              <input
                id="recipe-cuisine"
                type="text"
                maxLength={40}
                value={cuisine}
                onChange={(e) => setCuisine(e.target.value)}
                placeholder="Italian, Everyday, Coastal..."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-800"
              />
            </div>

            <div>
              <label htmlFor="recipe-effort" className="block text-xs font-medium text-slate-700 mb-1.5">
                Effort Level
              </label>
              <select
                id="recipe-effort"
                value={effort}
                onChange={(e) => setEffort(e.target.value as EffortLevel)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-800"
              >
                <option value="quick">Quick (minimal dishes)</option>
                <option value="moderate">Moderate (standard weeknight)</option>
                <option value="project">Weekend / Batch Project</option>
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:col-span-2">
              <div>
                <label htmlFor="prep-min" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Prep (min)
                </label>
                <input
                  id="prep-min"
                  type="number"
                  min={0}
                  max={1440}
                  value={prepMinutes}
                  onChange={(e) => setPrepMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                />
              </div>
              <div>
                <label htmlFor="cook-min" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Cook (min)
                </label>
                <input
                  id="cook-min"
                  type="number"
                  min={0}
                  max={1440}
                  value={cookMinutes}
                  onChange={(e) => setCookMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                />
              </div>
              <div>
                <label htmlFor="servings" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Servings
                </label>
                <input
                  id="servings"
                  type="number"
                  min={1}
                  max={24}
                  value={servings}
                  onChange={(e) => setServings(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                />
              </div>
            </div>
          </div>

          {/* Ingredients */}
          <div className="pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Ingredients</h3>
                <p className="text-xs text-slate-500">
                  Used to match against your pantry &amp; freezer stock.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddIngredient}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Ingredient
              </button>
            </div>

            <div className="space-y-2">
              {ingredients.map((ing, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    placeholder="Ingredient name (e.g. Salmon fillets)"
                    maxLength={100}
                    value={ing.name}
                    onChange={(e) => handleIngredientChange(idx, { name: e.target.value })}
                    className="col-span-5 px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                  />
                  <input
                    type="number"
                    step="0.25"
                    min={0}
                    max={10000}
                    value={ing.quantity}
                    onChange={(e) =>
                      handleIngredientChange(idx, { quantity: Number(e.target.value) })
                    }
                    className="col-span-2 px-2.5 py-1.5 text-sm tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                  />
                  <input
                    type="text"
                    placeholder="unit"
                    maxLength={30}
                    value={ing.unit}
                    onChange={(e) => handleIngredientChange(idx, { unit: e.target.value })}
                    className="col-span-2 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                  />
                  <label className="col-span-2 flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={ing.optional}
                      onChange={(e) =>
                        handleIngredientChange(idx, { optional: e.target.checked })
                      }
                      className="rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
                    />
                    Opt.
                  </label>
                  <button
                    type="button"
                    onClick={() => handleRemoveIngredient(idx)}
                    disabled={ingredients.length <= 1}
                    className="col-span-1 p-1.5 text-slate-400 hover:text-red-700 disabled:opacity-30 cursor-pointer"
                    aria-label="Remove ingredient"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Steps */}
          <div className="pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Preparation Steps
              </h3>
              <button
                type="button"
                onClick={() => steps.length < 30 && setSteps((prev) => [...prev, ''])}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Step
              </button>
            </div>
            <div className="space-y-2">
              {steps.map((step, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <span className="text-xs font-mono text-slate-400 pt-2.5 w-5 text-right tabular-nums">
                    {idx + 1}.
                  </span>
                  <textarea
                    rows={2}
                    maxLength={600}
                    value={step}
                    onChange={(e) =>
                      setSteps((prev) =>
                        prev.map((s, i) => (i === idx ? e.target.value : s))
                      )
                    }
                    placeholder="Describe this step..."
                    className="flex-1 px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setSteps((prev) =>
                        prev.length > 1 ? prev.filter((_, i) => i !== idx) : ['']
                      )
                    }
                    className="p-2 text-slate-400 hover:text-red-700 cursor-pointer"
                    aria-label="Remove step"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Cover Photo & Notes */}
          <div className="pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="recipe-image" className="block text-xs font-medium text-slate-700 mb-2">
                Card Artwork
              </label>
              <div className="flex flex-col sm:flex-row sm:items-start gap-4 p-3 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="w-32 aspect-[4/3] rounded-lg border border-slate-200 bg-white overflow-hidden shrink-0 flex items-center justify-center">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt="Recipe card artwork preview"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-slate-400 px-2 text-center">
                      <ImageIcon className="w-5 h-5" />
                      <span className="text-[11px] leading-tight">No photo</span>
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-2.5">
                  <input
                    ref={artworkInputRef}
                    id="recipe-artwork-upload"
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleArtworkFileChange(e)}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => artworkInputRef.current?.click()}
                      disabled={artworkProcessing}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {artworkProcessing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      {artworkProcessing ? 'Processing...' : 'Upload from Computer'}
                    </button>
                    {imageUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setImageUrl('');
                          setArtworkError(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 bg-white border border-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <select
                      id="recipe-image"
                      value={isPresetArtwork ? imageUrl : '__custom__'}
                      onChange={(e) => {
                        const next = e.target.value;
                        if (next !== '__custom__') {
                          setImageUrl(next);
                          setArtworkError(null);
                        }
                      }}
                      className="w-full sm:max-w-xs px-3 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-emerald-800"
                    >
                      {!isPresetArtwork && (
                        <option value="__custom__" disabled>
                          Uploaded photo from computer
                        </option>
                      )}
                      {CURATED_IMAGES.map((img) => (
                        <option key={img.value} value={img.value}>
                          {img.label}
                        </option>
                      ))}
                    </select>
                    <span className="text-xs text-slate-500">
                      JPG, PNG, or WebP from your computer, or a preset photo.
                    </span>
                  </div>

                  {artworkError && (
                    <p className="text-xs text-red-700">{artworkError}</p>
                  )}
                </div>
              </div>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="recipe-tags" className="block text-xs font-medium text-slate-700 mb-1.5">
                Tags (comma separated)
              </label>
              <input
                id="recipe-tags"
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="one-pan, high-protein, freezer-friendly"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="recipe-notes" className="block text-xs font-medium text-slate-700 mb-1.5">
                Kitchen Notes
              </label>
              <textarea
                id="recipe-notes"
                rows={2}
                maxLength={1000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Substitutions, freezer tips, or family preferences..."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              {submitting ? 'Saving...' : initialRecipe ? 'Save Changes' : 'Save Entry'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
