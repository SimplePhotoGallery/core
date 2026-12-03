import fs from 'node:fs';
import path from 'node:path';

import type { GalleryData } from '@simple-photo-gallery/common';
import type { ConsolaInstance } from 'consola';

/** Caption files larger than this are ignored to keep gallery.json and the HTML small */
export const CAPTION_FILE_MAX_BYTES = 64 * 1024;

/** File extension of Markdown caption files */
export const CAPTION_FILE_EXTENSION = '.md';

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
 * Returns the candidate caption file paths for a media file, most specific first.
 * Candidates that would point outside the media directory are dropped.
 * @param mediaDir - Directory containing the original media files
 * @param filename - Media filename as stored in gallery.json
 * @returns Candidate paths: `<filename>.md` and `<basename>.md`
 */
export function getCaptionFileCandidates(mediaDir: string, filename: string): string[] {
  const resolvedMediaDir = path.resolve(mediaDir);
  const parsed = path.parse(filename);
  const candidates = [
    `${filename}${CAPTION_FILE_EXTENSION}`,
    path.join(parsed.dir, `${parsed.name}${CAPTION_FILE_EXTENSION}`),
  ];

  return candidates
    .map((candidate) => path.resolve(resolvedMediaDir, candidate))
    .filter((candidate) => {
      const relativePath = path.relative(resolvedMediaDir, candidate);
      return relativePath !== '' && !relativePath.startsWith('..') && !path.isAbsolute(relativePath);
    });
}

/**
 * Finds the Markdown caption file for a media file. `<filename>.md` wins over `<basename>.md`.
 * @param mediaDir - Directory containing the original media files
 * @param filename - Media filename as stored in gallery.json
 * @returns Path to the caption file, or undefined when there is none
 */
export function findCaptionFilePath(mediaDir: string, filename: string): string | undefined {
  for (const candidate of getCaptionFileCandidates(mediaDir, filename)) {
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
 * Extracts the caption from the contents of a caption file.
 *
 * The Markdown body is the caption. An optional leading `---` frontmatter block is removed. Its
 * single-line `caption` or `alt` key takes precedence over the body; other keys are ignored.
 *
 * @param content - Raw file contents
 * @param captionFilePath - Path of the caption file, used in log messages
 * @param ui - ConsolaInstance for logging
 * @returns The caption, or undefined when the caption file has no caption text
 */
export function parseCaptionFileContent(content: string, captionFilePath: string, ui: ConsolaInstance): string | undefined {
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
        ui.warn(`Ignoring unsupported frontmatter line in ${captionFilePath}: ${line.trim()}`);
      }
    }
  }

  const caption = frontmatterCaption ?? body.trim();
  return caption === '' ? undefined : caption;
}

/**
 * Reads the caption from a caption file.
 * @param captionFilePath - Path to the caption file
 * @param ui - ConsolaInstance for logging
 * @returns The caption, or undefined when the file is empty, too large or unreadable
 */
export function readCaptionFile(captionFilePath: string, ui: ConsolaInstance): string | undefined {
  try {
    const { size } = fs.statSync(captionFilePath);
    if (size > CAPTION_FILE_MAX_BYTES) {
      ui.warn(`Ignoring caption file ${captionFilePath}: larger than ${CAPTION_FILE_MAX_BYTES / 1024} KB`);
      return undefined;
    }

    return parseCaptionFileContent(fs.readFileSync(captionFilePath, 'utf8'), captionFilePath, ui);
  } catch (error) {
    ui.warn(`Could not read caption file ${captionFilePath}`);
    ui.debug(error);
    return undefined;
  }
}

/**
 * Applies captions from Markdown caption files to the media in a gallery.
 *
 * A Markdown caption replaces the `alt` stored in gallery.json, including one extracted from EXIF.
 * Media without a caption file, or with an empty one, keep their current caption.
 *
 * @param galleryData - Gallery data to update in place
 * @param mediaDir - Directory containing the original media files
 * @param ui - ConsolaInstance for logging
 * @returns Number of media files whose caption changed
 */
export function applyMarkdownCaptions(galleryData: GalleryData, mediaDir: string, ui: ConsolaInstance): number {
  const mediaFiles = galleryData.sections.flatMap((section) => section.images);
  const captionFileUsers = new Map<string, string[]>();
  let updated = 0;

  for (const mediaFile of mediaFiles) {
    const captionFilePath = findCaptionFilePath(mediaDir, mediaFile.filename);
    if (!captionFilePath) continue;

    captionFileUsers.set(captionFilePath, [...(captionFileUsers.get(captionFilePath) ?? []), mediaFile.filename]);

    const caption = readCaptionFile(captionFilePath, ui);
    if (caption !== undefined && caption !== mediaFile.alt) {
      mediaFile.alt = caption;
      updated += 1;
      ui.debug(`  Caption for ${mediaFile.filename} updated from ${path.basename(captionFilePath)}`);
    }
  }

  for (const [captionFilePath, filenames] of captionFileUsers) {
    if (filenames.length > 1) {
      ui.warn(
        `Caption file ${path.basename(captionFilePath)} is used for ${filenames.length} media files (${filenames.join(
          ', ',
        )}). Name it after the full filename, e.g. ${filenames[0]}${CAPTION_FILE_EXTENSION}, to target one file.`,
      );
    }
  }

  if (updated > 0) {
    ui.info(`Updated ${updated} ${updated === 1 ? 'caption' : 'captions'} from Markdown caption files`);
  }

  return updated;
}
