import { auth } from './firebase';
import type { Recipe, RecipeInput } from '../types/kitchen';

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  owners?: { displayName?: string }[];
}

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Your Google Drive session expired. Please reconnect.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const DOC_MIME = 'application/vnd.google-apps.document';
const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';

async function driveFetch(url: string, accessToken: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new DriveAuthExpiredError();
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Google Drive request failed (${res.status}): ${errText.slice(0, 200) || res.statusText}`
    );
  }
  return res;
}

export async function findRecipesFolders(
  accessToken: string,
  folderName = 'Recipes'
): Promise<DriveFileItem[]> {
  const escaped = folderName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = `name = '${escaped}' and mimeType = '${FOLDER_MIME}' and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink,owners(displayName))',
    orderBy: 'modifiedTime desc',
    pageSize: '25',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const res = await driveFetch(`${DRIVE_API}/files?${params.toString()}`, accessToken);
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files || [];
}

export async function searchAllDriveFolders(
  accessToken: string,
  queryText = ''
): Promise<DriveFileItem[]> {
  const trimmed = queryText.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = trimmed
    ? `name contains '${trimmed}' and mimeType = '${FOLDER_MIME}' and trashed = false`
    : `mimeType = '${FOLDER_MIME}' and trashed = false`;

  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink,owners(displayName))',
    orderBy: 'name',
    pageSize: '50',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const res = await driveFetch(`${DRIVE_API}/files?${params.toString()}`, accessToken);
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files || [];
}

export async function listDriveFolderContents(
  accessToken: string,
  folderId: string
): Promise<DriveFileItem[]> {
  const safeId = folderId.replace(/'/g, '');
  const q = `'${safeId}' in parents and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,modifiedTime,size,webViewLink,owners(displayName))',
    orderBy: 'folder,name',
    pageSize: '100',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const res = await driveFetch(`${DRIVE_API}/files?${params.toString()}`, accessToken);
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files || [];
}

export function isSupportedRecipeDriveFile(file: DriveFileItem): boolean {
  if (file.mimeType === FOLDER_MIME) return false;
  if (
    file.mimeType === DOC_MIME ||
    file.mimeType === SHEET_MIME ||
    file.mimeType === 'application/pdf' ||
    file.mimeType.startsWith('text/')
  ) {
    return true;
  }
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.pdf') ||
    lower.endsWith('.txt') ||
    lower.endsWith('.md') ||
    lower.endsWith('.html')
  );
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function parseRecipeFromDriveFile(
  accessToken: string,
  file: DriveFileItem
): Promise<RecipeInput> {
  let parsePayload: Record<string, unknown>;

  if (file.mimeType === DOC_MIME) {
    const res = await driveFetch(
      `${DRIVE_API}/files/${encodeURIComponent(file.id)}/export?mimeType=text%2Fplain`,
      accessToken
    );
    const text = await res.text();
    parsePayload = { mode: 'text', text: `File title: ${file.name}\n\n${text}` };
  } else if (file.mimeType === SHEET_MIME) {
    const res = await driveFetch(
      `${DRIVE_API}/files/${encodeURIComponent(file.id)}/export?mimeType=text%2Fcsv`,
      accessToken
    );
    const text = await res.text();
    parsePayload = { mode: 'text', text: `File title: ${file.name}\n\n${text}` };
  } else if (
    file.mimeType === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf')
  ) {
    const res = await driveFetch(
      `${DRIVE_API}/files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`,
      accessToken
    );
    const buf = await res.arrayBuffer();
    if (buf.byteLength > 10 * 1024 * 1024) {
      throw new Error(`"${file.name}" exceeds the 10 MB PDF limit.`);
    }
    parsePayload = {
      mode: 'pdf',
      mimeType: 'application/pdf',
      fileBase64: arrayBufferToBase64(buf),
    };
  } else {
    const res = await driveFetch(
      `${DRIVE_API}/files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`,
      accessToken
    );
    const text = await res.text();
    parsePayload = { mode: 'text', text: `File title: ${file.name}\n\n${text}` };
  }

  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) {
    throw new Error('Please sign in to extract recipes.');
  }

  const parseRes = await fetch('/api/parse-recipe', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(parsePayload),
  });

  const data = (await parseRes.json()) as {
    error?: string;
    recipe?: Omit<RecipeInput, 'imageUrl' | 'timesEaten' | 'isFavorite'>;
  };

  if (!parseRes.ok || !data.recipe) {
    throw new Error(data.error || `Could not extract recipe from "${file.name}".`);
  }

  const notePrefix = `Imported from Google Drive: ${file.name}`;
  return {
    ...data.recipe,
    notes: data.recipe.notes ? `${data.recipe.notes}\n${notePrefix}` : notePrefix,
    imageUrl: '',
    timesEaten: 0,
    isFavorite: false,
  };
}

export async function exportRecipeToDriveFolder(
  accessToken: string,
  folderId: string,
  recipe: Recipe
): Promise<DriveFileItem> {
  const seasonsText =
    recipe.seasons && recipe.seasons.length > 0 && recipe.seasons.length < 4
      ? recipe.seasons
          .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
          .join(', ')
      : 'Year-round';
  const lines: string[] = [
    recipe.title,
    `Seasons: ${seasonsText} | Cuisine: ${recipe.cuisine} | Servings: ${recipe.servings}`,
    `Prep: ${recipe.prepMinutes} min | Cook: ${recipe.cookMinutes} min`,
    '',
    'Ingredients:',
    ...recipe.ingredients.map(
      (i) => `- ${i.quantity} ${i.unit} ${i.name}${i.optional ? ' (optional)' : ''}`
    ),
    '',
    'Method:',
    ...(recipe.steps.length > 0
      ? recipe.steps.map((s, idx) => `${idx + 1}. ${s}`)
      : ['Simple assembly meal.']),
  ];
  if (recipe.notes) {
    lines.push('', 'Notes:', recipe.notes);
  }

  const metadata = {
    name: recipe.title,
    mimeType: DOC_MIME,
    parents: [folderId],
  };

  const boundary = '-------shelf_skillet_boundary_' + Date.now();
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: text/plain; charset=UTF-8\r\n\r\n` +
    `${lines.join('\n')}\r\n` +
    `--${boundary}--`;

  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,webViewLink',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary="${boundary}"`,
      },
      body,
    }
  );

  return (await res.json()) as DriveFileItem;
}
