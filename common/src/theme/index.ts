// Types
export type { ResolvedGalleryData, ResolvedHero, ResolvedImage, ResolvedSection, ResolvedSubGallery } from './types';

// Theme config
export type { ResolvedThumbnailConfig, ThemeConfig, ThumbnailConfig, ThumbnailFormat } from './config';
export {
  DEFAULT_THUMBNAIL_CONFIG,
  extractThumbnailConfigFromGallery,
  getThumbnailExtension,
  mergeThumbnailConfig,
  THUMBNAIL_FORMATS,
  ThemeConfigSchema,
  ThumbnailConfigSchema,
} from './config';

// Constants
export { LANDSCAPE_SIZES, PORTRAIT_SIZES } from './constants';

// Markdown
export { renderMarkdown } from './markdown';

// Path utilities
export {
  buildHeroSrcset,
  getPhotoPath,
  getRelativePath,
  getSubgalleryThumbnailPath,
  getThumbnailPath,
  joinUrl,
  toUrlPath,
} from './paths';

// Gallery loading
export type { LoadGalleryDataOptions } from './loader';
export { loadGalleryData, loadThemeConfig } from './loader';

// Data resolution
export type { ResolveGalleryDataOptions } from './resolver';
export { resolveGalleryData } from './resolver';

// Structured data
export type { JsonLdObject } from './structured-data';
export {
  buildImageGalleryStructuredData,
  markdownToPlainText,
  serializeJsonLd,
  STRUCTURED_DATA_MAX_ITEMS,
} from './structured-data';

// Astro integration
export { preventEmptyContentFiles } from './astro';
