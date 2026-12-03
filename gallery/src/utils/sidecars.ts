import fs from 'node:fs';
import path from 'node:path';

import type { GalleryData } from '@simple-photo-gallery/common';
import type { ConsolaInstance } from 'consola';

/** Sidecar files larger than this are ignored to keep gallery.json and the HTML small */
export const SIDECAR_MAX_BYTES = 64 * 1024;

/** File extension of caption sidecar files */
export const SIDECAR_EXTENSION = '.md';

/** Frontmatter keys that can hold the caption instead of the Markdown body */
const CAPTION_FRONTMATTER_KEYS = new Set(['caption', 'alt']);

/**
 * Checks that a path stays inside a directory after resolving symlinks.
 * @param directory - Directory that must contain the file
 * @param filePath - Path to check
 * @returns true when the real path of the file is inside the real path of the directory
 */
function isInsideDirectory(directory: string, filePath: string): boolean {
  try {
    const realDirectory = fs.realpathSync(directory);
    const realFile = fs.realpathSync(filePath);
    const relativePath = path.relative(realDirectory, realFile);

    return relativePath !== '' && !relativePath.startsWith('..') && !path.isAbsolute(relativePath);
  } catch {
    return false;
  }
}

/**
 * Returns the candidate sidecar paths for a media file, most specific first.
 * Candidates that would point outside the media directory are dropped.
 * @param mediaDir - Directory containing the original media files
 * @param filename - Media filename as stored in gallery.json
 * @returns Candidate paths: `<filename>.md` and `<basename>.md`
 */
export function getSidecarCandidates(mediaDir: string, filename: string): string[] {
  const resolvedMediaDir = path.resolve(mediaDir);
  const parsed = path.parse(filename);
  const candidates = [`${filename}${SIDECAR_EXTENSION}`, path.join(parsed.dir, `${parsed.name}${SIDECAR_EXTENSION}`)];

  return candidates
    .map((candidate) => path.resolve(resolvedMediaDir, candidate))
    .filter((candidate) => {
      const relativePath = path.relative(resolvedMediaDir, candidate);
      return relativePath !== '' && !relativePath.startsWith('..') && !path.isAbsolute(relativePath);
    });
}

/**
 * Finds the sidecar file for a media file. `<filename>.md` wins over `<basename>.md`.
 * @param mediaDir - Directory containing the original media files
 * @param filename - Media filename as stored in gallery.json
 * @returns Path to the sidecar file, or undefined when there is none
 */
export function findSidecarPath(mediaDir: string, filename: string): string | undefined {
  for (const candidate of getSidecarCandidates(mediaDir, filename)) {
    let stats: fs.Stats;
    try {
      stats = fs.statSync(candidate);
    } catch {
      continue;
    }

    if (stats.isFile() && isInsideDirectory(mediaDir, candidate)) {
      return candidate;
    }
  }

  return undefined;
}

/**
 * Removes a single pair of matching quotes around a frontmatter value.
 * @param value - Raw frontmatter value
 * @returns Value without surrounding quotes
 */
function unquote(value: string): string {
  const first = value.charAt(0);
  if (value.length >= 2 && (first === '"' || first === "'") && value.endsWith(first)) {
    return value.slice(1, -1);
  }

  return value;
}

/**
 * Extracts the caption from the contents of a sidecar file.
 *
 * The Markdown body is the caption. An optional leading `---` frontmatter block is removed. Its
 * single-line `caption` or `alt` key takes precedence over the body; other keys are ignored.
 *
 * @param content - Raw file contents
 * @param sidecarPath - Path of the sidecar, used in log messages
 * @param ui - ConsolaInstance for logging
 * @returns The caption, or undefined when the sidecar has no caption text
 */
export function parseSidecarContent(content: string, sidecarPath: string, ui: ConsolaInstance): string | undefined {
  let body = content.replace(/^\uFEFF/, '').replaceAll(/\r\n?/g, '\n');
  let frontmatterCaption: string | undefined;

  const frontmatter = /^---[ \t]*\n([\s\S]*?)\n?---[ \t]*(?:\n|$)/.exec(body);
  if (frontmatter) {
    body = body.slice(frontmatter[0].length);

    for (const line of frontmatter[1].split('\n')) {
      if (line.trim() === '' || line.trimStart().startsWith('#')) continue;

      const match = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line);
      if (match && CAPTION_FRONTMATTER_KEYS.has(match[1].toLowerCase())) {
        const value = unquote(match[2].trim()).trim();
        if (value) frontmatterCaption = value;
      } else {
        ui.warn(`Ignoring unsupported frontmatter line in ${sidecarPath}: ${line.trim()}`);
      }
    }
  }

  const caption = frontmatterCaption ?? body.trim();
  return caption === '' ? undefined : caption;
}

/**
 * Reads the caption from a sidecar file.
 * @param sidecarPath - Path to the sidecar file
 * @param ui - ConsolaInstance for logging
 * @returns The caption, or undefined when the file is empty, too large or unreadable
 */
export function readSidecarCaption(sidecarPath: string, ui: ConsolaInstance): string | undefined {
  try {
    const { size } = fs.statSync(sidecarPath);
    if (size > SIDECAR_MAX_BYTES) {
      ui.warn(`Ignoring sidecar ${sidecarPath}: larger than ${SIDECAR_MAX_BYTES / 1024} KB`);
      return undefined;
    }

    return parseSidecarContent(fs.readFileSync(sidecarPath, 'utf8'), sidecarPath, ui);
  } catch (error) {
    ui.warn(`Could not read sidecar ${sidecarPath}`);
    ui.debug(error);
    return undefined;
  }
}

/**
 * Applies captions from Markdown sidecar files to the media in a gallery.
 *
 * A sidecar caption replaces the `alt` stored in gallery.json, including one extracted from EXIF.
 * Media without a sidecar, or with an empty sidecar, keep their current caption.
 *
 * @param galleryData - Gallery data to update in place
 * @param mediaDir - Directory containing the original media files
 * @param ui - ConsolaInstance for logging
 * @returns Number of media files whose caption changed
 */
export function applySidecarCaptions(galleryData: GalleryData, mediaDir: string, ui: ConsolaInstance): number {
  const mediaFiles = galleryData.sections.flatMap((section) => section.images);
  const sidecarUsers = new Map<string, string[]>();
  let updated = 0;

  for (const mediaFile of mediaFiles) {
    const sidecarPath = findSidecarPath(mediaDir, mediaFile.filename);
    if (!sidecarPath) continue;

    sidecarUsers.set(sidecarPath, [...(sidecarUsers.get(sidecarPath) ?? []), mediaFile.filename]);

    const caption = readSidecarCaption(sidecarPath, ui);
    if (caption !== undefined && caption !== mediaFile.alt) {
      mediaFile.alt = caption;
      updated += 1;
      ui.debug(`  Caption for ${mediaFile.filename} updated from ${path.basename(sidecarPath)}`);
    }
  }

  for (const [sidecarPath, filenames] of sidecarUsers) {
    if (filenames.length > 1) {
      ui.warn(
        `Sidecar ${path.basename(sidecarPath)} is used for ${filenames.length} media files (${filenames.join(
          ', ',
        )}). Name it after the full filename, e.g. ${filenames[0]}${SIDECAR_EXTENSION}, to target one file.`,
      );
    }
  }

  if (updated > 0) {
    ui.info(`Updated ${updated} ${updated === 1 ? 'caption' : 'captions'} from sidecar files`);
  }

  return updated;
}
