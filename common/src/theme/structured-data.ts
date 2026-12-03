import { renderMarkdown } from './markdown';

import type { ResolvedGalleryData, ResolvedImage } from './types';

/** Maximum number of media items listed in the structured data to keep the HTML small for large galleries */
export const STRUCTURED_DATA_MAX_ITEMS = 100;

/** A JSON-LD object (schema.org vocabulary) */
export type JsonLdObject = Record<string, unknown>;

/**
 * Converts HTML produced by the markdown renderer to plain text.
 * Tags are removed and the basic entities emitted by the renderer are decoded.
 */
function htmlToPlainText(html: string): string {
  return html
    .replaceAll(/<[^>]*>/g, ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/**
 * Converts a Markdown caption or description to plain text.
 * @param markdown - Markdown text
 * @returns Plain text without markup
 */
export async function markdownToPlainText(markdown: string | undefined): Promise<string> {
  if (!markdown) return '';
  return htmlToPlainText(await renderMarkdown(markdown));
}

function isAbsoluteHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Returns the base URL used to resolve relative gallery paths.
 * Mirrors the gallery page behaviour: a URL whose last segment has no file extension is treated as a directory.
 */
function getBaseUrl(pageUrl: string | undefined): URL | undefined {
  if (!pageUrl || !isAbsoluteHttpUrl(pageUrl)) return undefined;

  const base = new URL(pageUrl);
  const lastSegment = base.pathname.split('/').pop() || '';
  if (!base.pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(lastSegment)) {
    base.pathname += '/';
  }
  base.search = '';
  base.hash = '';
  return base;
}

/**
 * Resolves a gallery path to an absolute URL.
 * Returns undefined when the path is relative and no base URL is known, so no invalid relative URLs are emitted.
 */
function toAbsoluteUrl(value: string | undefined, base?: URL): string | undefined {
  if (!value) return undefined;
  if (isAbsoluteHttpUrl(value)) return value;
  if (!base) return undefined;

  try {
    const resolved = new URL(value, base);
    return resolved.protocol === 'http:' || resolved.protocol === 'https:' ? resolved.href : undefined;
  } catch {
    return undefined;
  }
}

async function buildMediaObject(image: ResolvedImage, base: URL | undefined): Promise<JsonLdObject | undefined> {
  const contentUrl = toAbsoluteUrl(image.imagePath, base);
  if (!contentUrl) return undefined;

  const caption = await markdownToPlainText(image.alt);
  const thumbnailUrl = image.thumbnailPath === image.imagePath ? undefined : toAbsoluteUrl(image.thumbnailPath, base);

  return {
    '@type': image.type === 'video' ? 'VideoObject' : 'ImageObject',
    name: caption || image.filename,
    ...(caption && { caption }),
    contentUrl,
    ...(thumbnailUrl && { thumbnailUrl }),
    ...(image.width > 0 && { width: image.width }),
    ...(image.height > 0 && { height: image.height }),
  };
}

/**
 * Builds schema.org `ImageGallery` structured data (JSON-LD) for a resolved gallery.
 *
 * Relative media paths are resolved against the gallery URL (`url`, `metadata.canonicalUrl` or `metadata.ogUrl`).
 * When no absolute gallery URL is known, relative URLs are omitted rather than emitted as invalid values.
 * At most {@link STRUCTURED_DATA_MAX_ITEMS} media items are listed; `numberOfItems` reports the full count.
 *
 * @param gallery - Resolved gallery data
 * @returns The JSON-LD object, or undefined when structured data is disabled via `metadata.structuredData: false`
 */
export async function buildImageGalleryStructuredData(gallery: ResolvedGalleryData): Promise<JsonLdObject | undefined> {
  const { metadata } = gallery;
  if (metadata?.structuredData === false) return undefined;

  const pageUrl = metadata?.canonicalUrl || gallery.url || metadata?.ogUrl;
  const base = getBaseUrl(pageUrl);
  const url = toAbsoluteUrl(pageUrl);
  const description = htmlToPlainText(gallery.hero.parsedDescription || '');
  const image = toAbsoluteUrl(metadata?.image, base);

  const allMedia = gallery.sections.flatMap((section) => section.images);
  const mediaObjects: JsonLdObject[] = [];
  let numberOfItems = 0;
  for (const media of allMedia) {
    // Only build objects up to the cap, but count every media item that has a usable URL
    if (mediaObjects.length < STRUCTURED_DATA_MAX_ITEMS) {
      const mediaObject = await buildMediaObject(media, base);
      if (mediaObject) {
        mediaObjects.push(mediaObject);
        numberOfItems += 1;
      }
    } else if (toAbsoluteUrl(media.imagePath, base)) {
      numberOfItems += 1;
    }
  }

  return {
    '@context': 'https://schema.org',
    '@type': 'ImageGallery',
    name: gallery.title,
    ...(description && { description }),
    ...(url && { url }),
    ...(metadata?.language && { inLanguage: metadata.language }),
    ...(metadata?.author && { author: { '@type': 'Person', name: metadata.author } }),
    ...(metadata?.keywords && { keywords: metadata.keywords }),
    ...(image && { image }),
    ...(mediaObjects.length > 0 && {
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems,
        itemListElement: mediaObjects,
      },
    }),
  };
}

/**
 * Serializes JSON-LD for embedding in a `<script type="application/ld+json">` element.
 * Characters that could end the script element or break JavaScript parsing (`<`, `>`, `&`, U+2028, U+2029)
 * are escaped as JSON unicode escapes, which keeps the JSON value identical.
 *
 * @param data - The JSON-LD data
 * @returns A string safe to place inside a script element
 */
export function serializeJsonLd(data: unknown): string {
  return (JSON.stringify(data) ?? 'null')
    .replaceAll('<', String.raw`\u003c`)
    .replaceAll('>', String.raw`\u003e`)
    .replaceAll('&', String.raw`\u0026`)
    .replaceAll('\u2028', String.raw`\u2028`)
    .replaceAll('\u2029', String.raw`\u2029`);
}
