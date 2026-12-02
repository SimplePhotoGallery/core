import sharp from 'sharp';

import type { Dimensions, ImageWithMetadata } from '../types';
import type { Buffer } from 'node:buffer';
import type { FormatEnum, Metadata, Sharp } from 'sharp';

/** An image source accepted by Sharp: a file path or the image file contents in a Buffer */
export type ImageSource = string | Buffer;

/**
 * Loads an image and auto-rotates it based on EXIF orientation.
 * @param image - Path to the image file or its contents as a Buffer
 * @returns Promise resolving to Sharp image instance
 */
export async function loadImage(image: ImageSource): Promise<Sharp> {
  return sharp(image).rotate();
}

/**
 * Loads an image and its metadata, auto-rotating it based on EXIF orientation and swapping dimensions if needed.
 * @param source - Path to the image file or its contents as a Buffer
 * @returns Promise resolving to ImageWithMetadata object containing Sharp image instance and metadata
 */
export async function loadImageWithMetadata(source: ImageSource): Promise<ImageWithMetadata> {
  const image = sharp(source);
  const metadata = await image.metadata();

  // Auto-rotate based on EXIF orientation
  image.rotate();

  // EXIF orientation values 5, 6, 7, 8 require dimension swap after rotation
  const needsDimensionSwap = metadata.orientation && metadata.orientation >= 5 && metadata.orientation <= 8;

  // Update metadata with swapped dimensions if needed
  if (needsDimensionSwap) {
    const originalWidth = metadata.width;
    metadata.width = metadata.height;
    metadata.height = originalWidth;
  }

  return { image, metadata };
}

type ImageOutputFormat = keyof FormatEnum | 'avif' | 'jpg';

function encodeImage(image: Sharp, format: ImageOutputFormat, options?: { quality?: number; effort?: number }): Sharp {
  if (format === 'avif') return image.avif(options);
  return image.toFormat(format === 'jpg' ? 'jpeg' : format, options);
}

/** Encoding options for generated thumbnails */
export interface ImageEncodeOptions {
  /** Output format (defaults to 'avif') */
  format?: ImageOutputFormat;
  /** Output quality (1-100); when omitted Sharp's per-format default is used */
  quality?: number;
  /** Encoder effort; higher is slower but smaller. Ignored for formats without an effort setting */
  effort?: number;
}

/** Maximum effort value supported by the WebP encoder (AVIF supports up to 9) */
const WEBP_MAX_EFFORT = 6;

/**
 * Builds the Sharp output options for a thumbnail format, including only the values that were provided so
 * unspecified options fall back to Sharp's defaults. The effort value is clamped for WebP, which supports
 * a smaller range than AVIF, and dropped for JPEG, which has no effort setting.
 * @param format - Output format
 * @param quality - Optional output quality
 * @param effort - Optional encoder effort
 * @returns Sharp format options object
 */
function buildFormatOptions(
  format: ImageOutputFormat,
  quality?: number,
  effort?: number,
): { quality?: number; effort?: number } {
  const options: { quality?: number; effort?: number } = {};

  if (quality !== undefined) {
    options.quality = quality;
  }

  if (effort !== undefined && format !== 'jpeg' && format !== 'jpg') {
    options.effort = format === 'webp' ? Math.min(effort, WEBP_MAX_EFFORT) : effort;
  }

  return options;
}

/**
 * Utility function to resize and save thumbnail using Sharp. The functions avoids upscaling the image and only reduces the size if necessary.
 * @param image - Sharp image instance
 * @param outputPath - Path where thumbnail should be saved
 * @param width - Target width for thumbnail
 * @param height - Target height for thumbnail
 * @param options - Encoding options (format, quality, effort)
 */
export async function resizeImage(
  image: Sharp,
  outputPath: string,
  width: number,
  height: number,
  options: ImageEncodeOptions = {},
): Promise<void> {
  const { format = 'avif', quality, effort } = options;

  // Resize the image without enlarging it
  const resized = image.resize(width, height, { withoutEnlargement: true });
  await encodeImage(resized, format, buildFormatOptions(format, quality, effort)).toFile(outputPath);
}

/**
 * Crops and resizes an image to a target aspect ratio, avoiding upscaling the image.
 * @param image - Sharp image instance
 * @param outputPath - Path where the image should be saved
 * @param width - Target width for the image
 * @param height - Target height for the image
 */
export async function cropAndResizeImage(
  image: Sharp,
  outputPath: string,
  width: number,
  height: number,
  format: ImageOutputFormat = 'avif',
): Promise<void> {
  // Apply resize with cover fit and without enlargement
  const resized = image.resize(width, height, {
    fit: 'cover',
    withoutEnlargement: true,
  });
  await encodeImage(resized, format).toFile(outputPath);
}

/** Type for how thumbnail size should be applied */
export type ThumbnailSizeDimension = 'auto' | 'width' | 'height';

/**
 * Creates regular and retina thumbnails for an image while maintaining aspect ratio
 * @param image - Sharp image instance
 * @param metadata - Image metadata containing dimensions
 * @param outputPath - Path where thumbnail should be saved
 * @param outputPathRetina - Path where retina thumbnail should be saved
 * @param size - Target size for the thumbnail
 * @param sizeDimension - How to apply the size: 'auto' (longer edge), 'width', or 'height'
 * @param encodeOptions - Encoding options (format, quality, effort)
 * @returns Promise resolving to thumbnail dimensions
 */
export async function createImageThumbnails(
  image: Sharp,
  metadata: Metadata,
  outputPath: string,
  outputPathRetina: string,
  size: number,
  sizeDimension: ThumbnailSizeDimension = 'auto',
  encodeOptions: ImageEncodeOptions = {},
): Promise<Dimensions> {
  // Get the original dimensions
  const originalWidth = metadata.width || 0;
  const originalHeight = metadata.height || 0;

  if (originalWidth === 0 || originalHeight === 0) {
    throw new Error('Invalid image dimensions');
  }

  // Calculate the new size maintaining aspect ratio
  const aspectRatio = originalWidth / originalHeight;

  let width: number;
  let height: number;

  if (sizeDimension === 'width') {
    // Apply size to width, calculate height from aspect ratio
    width = size;
    height = Math.round(size / aspectRatio);
  } else if (sizeDimension === 'height') {
    // Apply size to height, calculate width from aspect ratio
    width = Math.round(size * aspectRatio);
    height = size;
  } else {
    // 'auto': Apply size to longer edge (original behavior)
    if (originalWidth > originalHeight) {
      width = size;
      height = Math.round(size / aspectRatio);
    } else {
      width = Math.round(size * aspectRatio);
      height = size;
    }
  }

  // Resize the image and create the thumbnails
  await resizeImage(image, outputPath, width, height, encodeOptions);
  await resizeImage(image, outputPathRetina, width * 2, height * 2, encodeOptions);

  // Return the dimensions of the thumbnail
  return { width, height };
}
