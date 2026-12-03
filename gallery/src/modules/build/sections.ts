import type { GallerySection } from '@simple-photo-gallery/common';

/**
 * Describes a section for error messages, e.g. `2 ("Tokyo")` or `3 (untitled)`.
 * @param section - Gallery section
 * @param index - Zero-based section index
 * @returns Human-readable section description using the 1-based section number
 */
function describeSection(section: GallerySection, index: number): string {
  const title = section.title?.trim();
  return `${index + 1} (${title ? `"${title}"` : 'untitled'})`;
}

/**
 * Lists the sections of a gallery for error messages.
 * @param sections - Gallery sections
 * @returns Comma-separated list of section descriptions
 */
function listSections(sections: GallerySection[]): string {
  return sections.map((section, index) => describeSection(section, index)).join(', ');
}

/**
 * Finds the sections whose title matches the selector. Exact (case-sensitive) matches take
 * precedence; if there are none, a case-insensitive comparison is used.
 * @param sections - Gallery sections
 * @param selector - Trimmed section selector
 * @returns Zero-based indexes of the matching sections
 */
function findSectionsByTitle(sections: GallerySection[], selector: string): number[] {
  const titles = sections.map((section) => section.title?.trim() ?? '');
  const exactMatches = titles.flatMap((title, index) => (title === selector ? [index] : []));
  if (exactMatches.length > 0) {
    return exactMatches;
  }

  const lowerSelector = selector.toLocaleLowerCase();
  return titles.flatMap((title, index) => (title && title.toLocaleLowerCase() === lowerSelector ? [index] : []));
}

/**
 * Resolves the `--section` build option to the section that should receive newly scanned media files.
 *
 * The selector can be a section title (exact match first, then case-insensitive) or a 1-based section
 * number. Errors are thrown when the selector is empty, matches no section, matches several sections,
 * or matches a section title and a different section number at the same time.
 *
 * @param sections - Gallery sections from gallery.json
 * @param selector - Section title or 1-based section number
 * @returns Zero-based index of the target section
 */
export function resolveTargetSectionIndex(sections: GallerySection[], selector: string): number {
  const trimmedSelector = selector.trim();

  if (!trimmedSelector) {
    throw new Error('The --section option needs a section title or a section number (starting at 1).');
  }

  if (sections.length === 0) {
    throw new Error(
      `Cannot add new files to section "${trimmedSelector}" because gallery.json has no sections. ` +
        'Add the section to gallery.json first or run the build without --section.',
    );
  }

  const titleMatches = findSectionsByTitle(sections, trimmedSelector);
  const sectionNumber = /^\d+$/.test(trimmedSelector) ? Number.parseInt(trimmedSelector, 10) : undefined;
  const numberMatch =
    sectionNumber !== undefined && sectionNumber >= 1 && sectionNumber <= sections.length ? sectionNumber - 1 : undefined;

  if (titleMatches.length > 1) {
    throw new Error(
      `Section "${trimmedSelector}" is ambiguous: it matches sections ${titleMatches
        .map((index) => describeSection(sections[index], index))
        .join(', ')}. Give the sections unique titles in gallery.json or pass a section number instead.`,
    );
  }

  if (titleMatches.length === 1) {
    const [titleMatch] = titleMatches;

    if (numberMatch !== undefined && numberMatch !== titleMatch) {
      throw new Error(
        `Section "${trimmedSelector}" is ambiguous: it matches the title of section ${describeSection(
          sections[titleMatch],
          titleMatch,
        )} and the number of section ${describeSection(sections[numberMatch], numberMatch)}. ` +
          'Rename the section in gallery.json so its title is not a number.',
      );
    }

    return titleMatch;
  }

  if (numberMatch !== undefined) {
    return numberMatch;
  }

  if (sectionNumber !== undefined) {
    throw new Error(
      `Section number ${sectionNumber} does not exist. gallery.json has ${sections.length} ${
        sections.length === 1 ? 'section' : 'sections'
      }: ${listSections(sections)}.`,
    );
  }

  throw new Error(`No section titled "${trimmedSelector}" in gallery.json. Available sections: ${listSections(sections)}.`);
}
