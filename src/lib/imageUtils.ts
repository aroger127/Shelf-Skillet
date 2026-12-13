export const MAX_ARTWORK_DATA_URL_LENGTH = 250_000;
const MAX_SOURCE_FILE_BYTES = 25 * 1024 * 1024;

function hasImageExtension(fileName: string): boolean {
  return /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(fileName);
}

interface DecodedImage {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, targetW: number, targetH: number) => void;
  cleanup: () => void;
}

async function decodeImageFile(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, targetW, targetH) => ctx.drawImage(bitmap, 0, 0, targetW, targetH),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall back to HTMLImageElement decoding below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode the selected image file.'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, targetW, targetH) => ctx.drawImage(img, 0, 0, targetW, targetH),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export async function compressRecipeArtwork(file: File): Promise<string> {
  if (!file.type.startsWith('image/') && !hasImageExtension(file.name)) {
    throw new Error('Please choose an image file (JPG, PNG, or WebP).');
  }
  if (file.size === 0) {
    throw new Error('The selected image file is empty.');
  }
  if (file.size > MAX_SOURCE_FILE_BYTES) {
    throw new Error('Image file must be 25 MB or smaller.');
  }

  const decoded = await decodeImageFile(file);
  try {
    if (!decoded.width || !decoded.height) {
      throw new Error('Could not read the image dimensions.');
    }

    const attempts: { maxDim: number; quality: number }[] = [
      { maxDim: 800, quality: 0.82 },
      { maxDim: 800, quality: 0.72 },
      { maxDim: 800, quality: 0.6 },
      { maxDim: 640, quality: 0.72 },
      { maxDim: 640, quality: 0.56 },
      { maxDim: 480, quality: 0.58 },
    ];

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas is unavailable for image processing.');
    }

    for (const attempt of attempts) {
      const scale = Math.min(1, attempt.maxDim / Math.max(decoded.width, decoded.height));
      const targetW = Math.max(1, Math.round(decoded.width * scale));
      const targetH = Math.max(1, Math.round(decoded.height * scale));

      canvas.width = targetW;
      canvas.height = targetH;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      decoded.draw(ctx, targetW, targetH);

      const dataUrl = canvas.toDataURL('image/jpeg', attempt.quality);
      if (dataUrl.length <= MAX_ARTWORK_DATA_URL_LENGTH) {
        return dataUrl;
      }
    }

    throw new Error('Image could not be compressed small enough. Try a simpler or smaller photo.');
  } finally {
    decoded.cleanup();
  }
}
