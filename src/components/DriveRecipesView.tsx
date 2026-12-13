import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FileText,
  Folder,
  FolderSearch,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import { useKitchen } from '../context/KitchenContext';
import {
  DriveAuthExpiredError,
  exportRecipeToDriveFolder,
  findRecipesFolders,
  isSupportedRecipeDriveFile,
  listDriveFolderContents,
  parseRecipeFromDriveFile,
  searchAllDriveFolders,
  type DriveFileItem,
} from '../lib/driveApi';
import type { Recipe } from '../types/kitchen';
import { GoogleSignInButton } from './GoogleSignInButton';

const FOLDER_MIME = 'application/vnd.google-apps.folder';

export function DriveRecipesView({
  onOpenRecipes,
}: {
  onOpenRecipes: () => void;
}) {
  const {
    recipes,
    driveAccessToken,
    connectGoogleDrive,
    clearDriveToken,
    addRecipe,
  } = useKitchen();

  const [connecting, setConnecting] = useState(false);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  const [recipesFolders, setRecipesFolders] = useState<DriveFileItem[]>([]);
  const [allFolders, setAllFolders] = useState<DriveFileItem[]>([]);
  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string; name: string }[]>([]);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [folderSearch, setFolderSearch] = useState('');
  const [showFolderPicker, setShowFolderPicker] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [importingIds, setImportingIds] = useState<Record<string, boolean>>({});
  const [importedTitles, setImportedTitles] = useState<Record<string, string>>({});
  const [batchImporting, setBatchImporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Export recipe to Drive folder (with mandatory confirmation dialog)
  const [showExportModal, setShowExportModal] = useState(false);
  const [recipeToExportId, setRecipeToExportId] = useState('');
  const [confirmExportRecipe, setConfirmExportRecipe] = useState<Recipe | null>(null);
  const [exporting, setExporting] = useState(false);

  const currentFolder = breadcrumbs[breadcrumbs.length - 1] || null;

  const existingRecipeTitles = useMemo(
    () => new Set(recipes.map((r) => r.title.toLowerCase().trim())),
    [recipes]
  );

  const openFolder = useCallback(
    async (folder: { id: string; name: string }, token: string, replaceTrail = false) => {
      setLoadingFiles(true);
      setDriveError(null);
      setSelectedIds({});
      try {
        const items = await listDriveFolderContents(token, folder.id);
        setFiles(items);
        setBreadcrumbs((prev) => {
          if (replaceTrail) return [folder];
          const existingIdx = prev.findIndex((b) => b.id === folder.id);
          if (existingIdx >= 0) return prev.slice(0, existingIdx + 1);
          return [...prev, folder];
        });
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          clearDriveToken();
        }
        setDriveError(
          err instanceof Error ? err.message : 'Unable to list folder contents.'
        );
      } finally {
        setLoadingFiles(false);
      }
    },
    [clearDriveToken]
  );

  const loadRecipesFolders = useCallback(
    async (token: string) => {
      setLoadingFolders(true);
      setDriveError(null);
      try {
        const found = await findRecipesFolders(token, 'Recipes');
        setRecipesFolders(found);
        if (found.length > 0) {
          await openFolder({ id: found[0].id, name: found[0].name }, token, true);
        } else {
          const all = await searchAllDriveFolders(token, '');
          setAllFolders(all);
          setShowFolderPicker(true);
        }
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          clearDriveToken();
        }
        setDriveError(
          err instanceof Error ? err.message : 'Unable to search Google Drive.'
        );
      } finally {
        setLoadingFolders(false);
      }
    },
    [clearDriveToken, openFolder]
  );

  useEffect(() => {
    if (driveAccessToken && breadcrumbs.length === 0 && !loadingFolders) {
      void loadRecipesFolders(driveAccessToken);
    }
  }, [driveAccessToken, breadcrumbs.length, loadingFolders, loadRecipesFolders]);

  const handleConnect = async () => {
    setConnecting(true);
    setDriveError(null);
    try {
      const token = await connectGoogleDrive();
      if (token) {
        await loadRecipesFolders(token);
      }
    } finally {
      setConnecting(false);
    }
  };

  const handleBrowseAllFolders = async () => {
    if (!driveAccessToken) return;
    setLoadingFolders(true);
    setDriveError(null);
    try {
      const list = await searchAllDriveFolders(driveAccessToken, folderSearch);
      setAllFolders(list);
      setShowFolderPicker(true);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearDriveToken();
      }
      setDriveError(err instanceof Error ? err.message : 'Unable to list folders.');
    } finally {
      setLoadingFolders(false);
    }
  };

  const handleImportSingle = async (file: DriveFileItem) => {
    if (!driveAccessToken) return;
    setImportingIds((prev) => ({ ...prev, [file.id]: true }));
    setDriveError(null);
    try {
      const parsed = await parseRecipeFromDriveFile(driveAccessToken, file);
      await addRecipe(parsed);
      setImportedTitles((prev) => ({ ...prev, [file.id]: parsed.title }));
      setStatusMessage(`Imported "${parsed.title}" into Recipes.`);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearDriveToken();
      }
      setDriveError(
        err instanceof Error ? err.message : `Failed to import "${file.name}".`
      );
    } finally {
      setImportingIds((prev) => ({ ...prev, [file.id]: false }));
    }
  };

  const handleImportSelected = async () => {
    if (!driveAccessToken) return;
    const targets = files.filter(
      (f) => selectedIds[f.id] && isSupportedRecipeDriveFile(f)
    );
    if (targets.length === 0) return;

    setBatchImporting(true);
    setDriveError(null);
    let successCount = 0;
    for (let idx = 0; idx < targets.length; idx++) {
      const file = targets[idx];
      if (idx > 0) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
      setImportingIds((prev) => ({ ...prev, [file.id]: true }));
      try {
        const parsed = await parseRecipeFromDriveFile(driveAccessToken, file);
        await addRecipe(parsed);
        setImportedTitles((prev) => ({ ...prev, [file.id]: parsed.title }));
        setSelectedIds((prev) => ({ ...prev, [file.id]: false }));
        successCount += 1;
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          clearDriveToken();
          setDriveError(err.message);
          break;
        }
        setDriveError(
          err instanceof Error ? err.message : `Failed to import "${file.name}".`
        );
      } finally {
        setImportingIds((prev) => ({ ...prev, [file.id]: false }));
      }
    }
    setBatchImporting(false);
    if (successCount > 0) {
      setStatusMessage(
        `Imported ${successCount} recipe${successCount === 1 ? '' : 's'} from Google Drive.`
      );
    }
  };

  const handleConfirmExport = async () => {
    if (!driveAccessToken || !currentFolder || !confirmExportRecipe) return;
    setExporting(true);
    setDriveError(null);
    try {
      const created = await exportRecipeToDriveFolder(
        driveAccessToken,
        currentFolder.id,
        confirmExportRecipe
      );
      setConfirmExportRecipe(null);
      setShowExportModal(false);
      setStatusMessage(
        `Saved "${created.name}" as a Google Doc inside "${currentFolder.name}".`
      );
      await openFolder(currentFolder, driveAccessToken, false);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearDriveToken();
      }
      setDriveError(
        err instanceof Error ? err.message : 'Unable to save recipe to Google Drive.'
      );
    } finally {
      setExporting(false);
    }
  };

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => f.name.toLowerCase().includes(q));
  }, [files, searchQuery]);

  const selectedCount = files.filter((f) => selectedIds[f.id]).length;

  const formatFileKind = (f: DriveFileItem) => {
    if (f.mimeType === FOLDER_MIME) return 'Folder';
    if (f.mimeType === 'application/vnd.google-apps.document') return 'Google Doc';
    if (f.mimeType === 'application/vnd.google-apps.spreadsheet') return 'Google Sheet';
    if (f.mimeType === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'))
      return 'PDF';
    return 'Text File';
  };

  if (!driveAccessToken) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Google Drive &ldquo;Recipes&rdquo; Folder
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Connect your Google Drive account to browse your family&apos;s Recipes folder and import Google Docs or PDFs directly into Shelf &amp; Skillet.
          </p>
        </div>

        {driveError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
            {driveError}
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-10 max-w-xl">
          <FolderSearch className="w-8 h-8 text-emerald-800 mb-3" />
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Connect Google Drive to view your Recipes folder
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 mb-6 leading-relaxed">
            Once connected, Shelf &amp; Skillet automatically locates your &ldquo;Recipes&rdquo; folder (including folders shared with your family), reads Google Docs and PDFs, and extracts structured ingredients for pantry matching and weekly meal planning.
          </p>
          <GoogleSignInButton
            label={connecting ? 'Connecting...' : 'Sign in with Google'}
            onClick={() => void handleConnect()}
            disabled={connecting}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Google Drive &ldquo;Recipes&rdquo;
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Browse your family&apos;s Google Drive folder, import Docs or PDFs into your meal library, or save recipes back to Drive.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleBrowseAllFolders()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <FolderSearch className="w-3.5 h-3.5" />
            Switch Folder
          </button>

          {currentFolder && recipes.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setRecipeToExportId(recipes[0]?.id || '');
                setShowExportModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <UploadCloud className="w-3.5 h-3.5 text-emerald-800" />
              Save Recipe to Drive
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              currentFolder
                ? void openFolder(currentFolder, driveAccessToken, false)
                : void loadRecipesFolders(driveAccessToken)
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-900 flex items-center justify-between gap-4">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={onOpenRecipes}
            className="text-xs font-semibold text-emerald-800 underline cursor-pointer whitespace-nowrap"
          >
            Open Recipes
          </button>
        </div>
      )}

      {driveError && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
          {driveError}
        </div>
      )}

      {/* Multiple Recipes folders selector or Folder Picker */}
      {(recipesFolders.length > 1 || showFolderPicker) && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              {recipesFolders.length === 0
                ? 'No folder named "Recipes" found — choose a Drive folder'
                : 'Select a Google Drive Folder'}
            </h2>
            {showFolderPicker && (
              <button
                type="button"
                onClick={() => setShowFolderPicker(false)}
                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Close Picker
              </button>
            )}
          </div>

          {recipesFolders.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {recipesFolders.map((rf) => (
                <button
                  key={rf.id}
                  type="button"
                  onClick={() =>
                    void openFolder({ id: rf.id, name: rf.name }, driveAccessToken, true)
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    breadcrumbs[0]?.id === rf.id
                      ? 'bg-emerald-800 text-white border-emerald-800'
                      : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Folder className="w-3.5 h-3.5" />
                  {rf.name}
                  {rf.owners?.[0]?.displayName ? ` (${rf.owners[0].displayName})` : ''}
                </button>
              ))}
            </div>
          )}

          {showFolderPicker && (
            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <div className="flex gap-2">
                <input
                  type="search"
                  value={folderSearch}
                  onChange={(e) => setFolderSearch(e.target.value)}
                  placeholder="Search folder name..."
                  className="flex-1 px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                />
                <button
                  type="button"
                  onClick={() => void handleBrowseAllFolders()}
                  className="px-3.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg cursor-pointer"
                >
                  Search
                </button>
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {allFolders.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500">No folders found.</p>
                ) : (
                  allFolders.map((folder) => (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={() => {
                        setShowFolderPicker(false);
                        void openFolder(
                          { id: folder.id, name: folder.name },
                          driveAccessToken,
                          true
                        );
                      }}
                      className="w-full px-3.5 py-2 text-left text-sm text-slate-800 hover:bg-slate-50 flex items-center justify-between cursor-pointer"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Folder className="w-4 h-4 text-slate-400 shrink-0" />
                        {folder.name}
                      </span>
                      <span className="text-xs text-slate-400 shrink-0">
                        {folder.owners?.[0]?.displayName || 'Drive'}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Breadcrumbs, Search & Batch Import Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label="Folder path">
          {breadcrumbs.map((crumb, idx) => (
            <span key={crumb.id} className="inline-flex items-center gap-1">
              {idx > 0 && <ChevronRight className="w-4 h-4 text-slate-400" />}
              <button
                type="button"
                onClick={() => void openFolder(crumb, driveAccessToken, false)}
                className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                  idx === breadcrumbs.length - 1
                    ? 'font-semibold text-slate-900 bg-slate-100'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {crumb.name}
              </button>
            </span>
          ))}
        </nav>

        <div className="flex flex-wrap items-center gap-2.5">
          {selectedCount > 0 && (
            <button
              type="button"
              disabled={batchImporting}
              onClick={() => void handleImportSelected()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap tabular-nums"
            >
              {batchImporting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Importing Selected...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Import {selectedCount} Selected
                </>
              )}
            </button>
          )}

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter files in folder..."
              className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
            />
          </div>
        </div>
      </div>

      {/* Folder Contents Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loadingFolders || loadingFiles ? (
          <div className="p-10 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-800" />
            Loading Google Drive files...
          </div>
        ) : filteredFiles.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            {currentFolder
              ? `No files found inside "${currentFolder.name}".`
              : 'Select a Google Drive folder above to view recipes.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 w-10">
                    <span className="sr-only">Select</span>
                  </th>
                  <th className="py-3 px-4">File / Subfolder</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Modified</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredFiles.map((file) => {
                  const isFolder = file.mimeType === FOLDER_MIME;
                  const supported = isSupportedRecipeDriveFile(file);
                  const isImporting = Boolean(importingIds[file.id]);
                  const importedTitle = importedTitles[file.id];
                  const baseTitle = file.name.replace(/\.[^.]+$/, '').toLowerCase().trim();
                  const alreadySaved =
                    Boolean(importedTitle) || existingRecipeTitles.has(baseTitle);

                  return (
                    <tr key={file.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        {supported ? (
                          <input
                            type="checkbox"
                            aria-label={`Select ${file.name}`}
                            checked={Boolean(selectedIds[file.id])}
                            onChange={(e) =>
                              setSelectedIds((prev) => ({
                                ...prev,
                                [file.id]: e.target.checked,
                              }))
                            }
                            className="rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
                          />
                        ) : null}
                      </td>
                      <td className="py-3 px-4">
                        {isFolder ? (
                          <button
                            type="button"
                            onClick={() =>
                              void openFolder(
                                { id: file.id, name: file.name },
                                driveAccessToken,
                                false
                              )
                            }
                            className="inline-flex items-center gap-2 font-medium text-slate-900 hover:text-emerald-800 cursor-pointer"
                          >
                            <Folder className="w-4 h-4 text-amber-600 shrink-0" />
                            {file.name}
                          </button>
                        ) : (
                          <div className="flex items-center gap-2">
                            <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                            <span className="font-medium text-slate-900">{file.name}</span>
                            {file.webViewLink && (
                              <a
                                href={file.webViewLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-slate-400 hover:text-slate-700"
                                aria-label={`Open ${file.name} in Google Drive`}
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {formatFileKind(file)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 tabular-nums">
                        {file.modifiedTime
                          ? new Date(file.modifiedTime).toLocaleDateString()
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {isFolder ? (
                          <button
                            type="button"
                            onClick={() =>
                              void openFolder(
                                { id: file.id, name: file.name },
                                driveAccessToken,
                                false
                              )
                            }
                            className="px-3 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                          >
                            Open Folder
                          </button>
                        ) : !supported ? (
                          <span className="text-xs text-slate-400">Unsupported type</span>
                        ) : isImporting ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Reading...
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-2.5">
                            {alreadySaved && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                In Library
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleImportSingle(file)}
                              className="px-3 py-1 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {alreadySaved ? 'Re-Import' : 'Import Recipe'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Export Recipe Picker Modal */}
      {showExportModal && currentFolder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Save Recipe to Google Drive
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowExportModal(false);
                  setConfirmExportRecipe(null);
                }}
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!confirmExportRecipe ? (
              <div className="p-6 space-y-4">
                <p className="text-sm text-slate-600">
                  Choose a recipe from your Shelf &amp; Skillet library to save as a Google Doc in{' '}
                  <span className="font-semibold text-slate-900">
                    {currentFolder.name}
                  </span>
                  .
                </p>
                <div>
                  <label
                    htmlFor="export-recipe-select"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Recipe
                  </label>
                  <select
                    id="export-recipe-select"
                    value={recipeToExportId}
                    onChange={(e) => setRecipeToExportId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {recipes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="pt-2 flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setShowExportModal(false)}
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const chosen = recipes.find((r) => r.id === recipeToExportId);
                      if (chosen) setConfirmExportRecipe(chosen);
                    }}
                    className="px-4 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
                  >
                    Continue
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-6 space-y-4">
                <h3 className="text-sm font-semibold text-slate-900">
                  Confirm Google Drive Upload
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Are you sure you want to create a new Google Doc named{' '}
                  <span className="font-semibold text-slate-900">
                    &ldquo;{confirmExportRecipe.title}&rdquo;
                  </span>{' '}
                  inside your Google Drive folder{' '}
                  <span className="font-semibold text-slate-900">
                    &ldquo;{currentFolder.name}&rdquo;
                  </span>
                  ?
                </p>
                <div className="pt-2 flex justify-end gap-3">
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => setConfirmExportRecipe(null)}
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleConfirmExport()}
                    className="px-4 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    {exporting ? 'Saving to Drive...' : 'Confirm & Save to Drive'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
