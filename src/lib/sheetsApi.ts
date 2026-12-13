import type { ShoppingListItem } from '../types/kitchen';

const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';

export class SheetsAuthError extends Error {
  constructor(
    message = 'Google Sheets permission is required. Please reconnect your Google account and try again.'
  ) {
    super(message);
    this.name = 'SheetsAuthError';
  }
}

export interface ExportedGrocerySheet {
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  itemCount: number;
}

async function sheetsFetch(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401 || res.status === 403) {
    const errBody = await res.text().catch(() => '');
    if (
      res.status === 401 ||
      errBody.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT') ||
      errBody.includes('insufficient authentication scopes')
    ) {
      throw new SheetsAuthError();
    }
    throw new Error(
      `Google Sheets access denied (${res.status}): ${errBody.slice(0, 200) || res.statusText}`
    );
  }

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(
      `Google Sheets request failed (${res.status}): ${errBody.slice(0, 200) || res.statusText}`
    );
  }

  return res;
}

export async function exportGroceryListToGoogleSheets(
  accessToken: string,
  items: ShoppingListItem[],
  weekLabel: string
): Promise<ExportedGrocerySheet> {
  if (items.length === 0) {
    throw new Error('Your weekly grocery list is empty.');
  }

  const sheetTitle = `Grocery List (${weekLabel})`.slice(0, 100);

  // 1. Create a new spreadsheet and read back its generated spreadsheetId and sheetId
  const createRes = await sheetsFetch(SHEETS_API, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title: sheetTitle,
      },
      sheets: [
        {
          properties: {
            title: 'Grocery List',
            gridProperties: {
              frozenRowCount: 1,
            },
          },
        },
      ],
    }),
  });

  const created = (await createRes.json()) as {
    spreadsheetId?: string;
    spreadsheetUrl?: string;
    sheets?: { properties?: { sheetId?: number } }[];
  };

  const spreadsheetId = created.spreadsheetId;
  const spreadsheetUrl =
    created.spreadsheetUrl ||
    (spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` : '');
  const sheetId = created.sheets?.[0]?.properties?.sheetId;

  if (!spreadsheetId || typeof sheetId !== 'number') {
    throw new Error('Google Sheets did not return valid spreadsheet metadata.');
  }

  // 2. Populate header + rows, format header, apply native checkboxes, and auto-resize columns
  const rowValues = [
    {
      values: [
        { userEnteredValue: { stringValue: 'Ingredient' } },
        { userEnteredValue: { stringValue: 'Amount' } },
        { userEnteredValue: { stringValue: 'Measurements' } },
        { userEnteredValue: { stringValue: 'Got It' } },
      ],
    },
    ...items.map((item) => ({
      values: [
        { userEnteredValue: { stringValue: item.name } },
        { userEnteredValue: { numberValue: item.quantity } },
        { userEnteredValue: { stringValue: item.unit || 'pcs' } },
        { userEnteredValue: { boolValue: false } },
      ],
    })),
  ];

  await sheetsFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            updateCells: {
              range: {
                sheetId,
                startRowIndex: 0,
                endRowIndex: items.length + 1,
                startColumnIndex: 0,
                endColumnIndex: 4,
              },
              rows: rowValues,
              fields: 'userEnteredValue',
            },
          },
          {
            setDataValidation: {
              range: {
                sheetId,
                startRowIndex: 1,
                endRowIndex: items.length + 1,
                startColumnIndex: 3,
                endColumnIndex: 4,
              },
              rule: {
                condition: {
                  type: 'BOOLEAN',
                },
                showCustomUi: true,
              },
            },
          },
          {
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: 0,
                endRowIndex: 1,
                startColumnIndex: 0,
                endColumnIndex: 4,
              },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.945, green: 0.961, blue: 0.976 },
                  textFormat: { bold: true },
                },
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat)',
            },
          },
          {
            autoResizeDimensions: {
              dimensions: {
                sheetId,
                dimension: 'COLUMNS',
                startIndex: 0,
                endIndex: 4,
              },
            },
          },
        ],
      }),
    }
  );

  return {
    spreadsheetId,
    spreadsheetUrl,
    title: sheetTitle,
    itemCount: items.length,
  };
}

export interface MealCalendarExportDay {
  key: string;
  label: string;
  dateLabel: string;
}

export interface ExportedMealCalendarSheet {
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  mealCount: number;
}

export async function exportMealPlanToGoogleSheets(params: {
  accessToken: string;
  weekLabel: string;
  days: MealCalendarExportDay[];
  mealRows: {
    mealType: 'breakfast' | 'lunch' | 'dinner';
    label: string;
    cells: string[];
  }[];
  weeklySides: string[];
  mealCount: number;
}): Promise<ExportedMealCalendarSheet> {
  const { accessToken, weekLabel, days, mealRows, weeklySides, mealCount } = params;
  const sheetTitle = `Weekly Meal Calendar (${weekLabel})`.slice(0, 100);

  const createRes = await sheetsFetch(SHEETS_API, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title: sheetTitle,
      },
      sheets: [
        {
          properties: {
            title: 'Weekly Calendar',
            gridProperties: {
              frozenRowCount: 1,
              frozenColumnCount: 1,
            },
          },
        },
      ],
    }),
  });

  const created = (await createRes.json()) as {
    spreadsheetId?: string;
    spreadsheetUrl?: string;
    sheets?: { properties?: { sheetId?: number } }[];
  };

  const spreadsheetId = created.spreadsheetId;
  const spreadsheetUrl =
    created.spreadsheetUrl ||
    (spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` : '');
  const sheetId = created.sheets?.[0]?.properties?.sheetId;

  if (!spreadsheetId || typeof sheetId !== 'number') {
    throw new Error('Google Sheets did not return valid spreadsheet metadata.');
  }

  const headerRow = {
    values: [
      { userEnteredValue: { stringValue: 'Meal' } },
      ...days.map((d) => ({
        userEnteredValue: {
          stringValue: d.dateLabel ? `${d.label}\n${d.dateLabel}` : d.label,
        },
      })),
    ],
  };

  const bodyRows = mealRows.map((row) => ({
    values: [
      { userEnteredValue: { stringValue: row.label } },
      ...row.cells.map((cellText) => ({
        userEnteredValue: { stringValue: cellText },
      })),
    ],
  }));

  const allRows = [headerRow, ...bodyRows];
  if (weeklySides.length > 0) {
    allRows.push({
      values: [
        { userEnteredValue: { stringValue: 'Weekly Sides' } },
        { userEnteredValue: { stringValue: weeklySides.join(' · ') } },
        ...days.slice(1).map(() => ({ userEnteredValue: { stringValue: '' } })),
      ],
    });
  }

  const totalRows = allRows.length;
  const totalCols = days.length + 1;
  const borderStyle = {
    style: 'SOLID',
    width: 1,
    color: { red: 0.82, green: 0.85, blue: 0.88 },
  };

  const requests: Record<string, unknown>[] = [
    {
      updateCells: {
        range: {
          sheetId,
          startRowIndex: 0,
          endRowIndex: totalRows,
          startColumnIndex: 0,
          endColumnIndex: totalCols,
        },
        rows: allRows,
        fields: 'userEnteredValue',
      },
    },
    {
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 0,
          endRowIndex: totalRows,
          startColumnIndex: 0,
          endColumnIndex: totalCols,
        },
        cell: {
          userEnteredFormat: {
            wrapStrategy: 'WRAP',
            verticalAlignment: 'TOP',
          },
        },
        fields: 'userEnteredFormat(wrapStrategy,verticalAlignment)',
      },
    },
    {
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: totalCols,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.918, green: 0.953, blue: 0.933 },
            textFormat: { bold: true },
            horizontalAlignment: 'CENTER',
            verticalAlignment: 'MIDDLE',
          },
        },
        fields:
          'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)',
      },
    },
    {
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 1,
          endRowIndex: totalRows,
          startColumnIndex: 0,
          endColumnIndex: 1,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.973, green: 0.98, blue: 0.988 },
            textFormat: { bold: true },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat)',
      },
    },
    {
      updateBorders: {
        range: {
          sheetId,
          startRowIndex: 0,
          endRowIndex: totalRows,
          startColumnIndex: 0,
          endColumnIndex: totalCols,
        },
        top: borderStyle,
        bottom: borderStyle,
        left: borderStyle,
        right: borderStyle,
        innerHorizontal: borderStyle,
        innerVertical: borderStyle,
      },
    },
    {
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: 'COLUMNS',
          startIndex: 0,
          endIndex: 1,
        },
        properties: { pixelSize: 115 },
        fields: 'pixelSize',
      },
    },
    {
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: 'COLUMNS',
          startIndex: 1,
          endIndex: totalCols,
        },
        properties: { pixelSize: 185 },
        fields: 'pixelSize',
      },
    },
    {
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: 'ROWS',
          startIndex: 1,
          endIndex: 1 + mealRows.length,
        },
        properties: { pixelSize: 96 },
        fields: 'pixelSize',
      },
    },
  ];

  if (weeklySides.length > 0) {
    requests.push({
      mergeCells: {
        range: {
          sheetId,
          startRowIndex: totalRows - 1,
          endRowIndex: totalRows,
          startColumnIndex: 1,
          endColumnIndex: totalCols,
        },
        mergeType: 'MERGE_ALL',
      },
    });
  }

  await sheetsFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ requests }),
    }
  );

  return {
    spreadsheetId,
    spreadsheetUrl,
    title: sheetTitle,
    mealCount,
  };
}
