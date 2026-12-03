import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

jest.mock('node:child_process', () => ({
  spawnSync: jest.fn(),
}));

import { LogLevels } from 'consola';

import { build } from '../src/modules/build';
import { resolveTargetSectionIndex } from '../src/modules/build/sections';

import type { BuildOptions } from '../src/modules/build/types';
import type { GallerySection } from '@simple-photo-gallery/common';
import type { ConsolaInstance } from 'consola';

const spawnSyncMock = spawnSync as jest.MockedFunction<typeof spawnSync>;

function createMockUI(): ConsolaInstance {
  return {
    info: jest.fn(),
    start: jest.fn(),
    success: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    box: jest.fn(),
    prompt: jest.fn(),
    level: LogLevels.info,
  } as unknown as ConsolaInstance;
}

function section(title?: string, filenames: string[] = []): GallerySection {
  return {
    ...(title === undefined ? {} : { title }),
    images: filenames.map((filename) => ({ type: 'image' as const, filename, width: 10, height: 10 })),
  };
}

describe('resolveTargetSectionIndex', () => {
  const sections = [section('Tokyo'), section(), section('Kyoto'), section('Osaka')];

  test('matches a section by exact title', () => {
    expect(resolveTargetSectionIndex(sections, 'Kyoto')).toBe(2);
  });

  test('ignores surrounding whitespace in the selector and the titles', () => {
    expect(resolveTargetSectionIndex([section('  Tokyo  '), section('Kyoto')], ' Tokyo ')).toBe(0);
  });

  test('falls back to a case-insensitive title match', () => {
    expect(resolveTargetSectionIndex(sections, 'osaka')).toBe(3);
  });

  test('prefers an exact title match over case-insensitive matches', () => {
    expect(resolveTargetSectionIndex([section('kyoto'), section('Kyoto')], 'Kyoto')).toBe(1);
  });

  test('matches a 1-based section number, including untitled sections', () => {
    expect(resolveTargetSectionIndex(sections, '1')).toBe(0);
    expect(resolveTargetSectionIndex(sections, '2')).toBe(1);
    expect(resolveTargetSectionIndex(sections, '4')).toBe(3);
  });

  test('accepts a numeric title that refers to the same section as its number', () => {
    expect(resolveTargetSectionIndex([section('Intro'), section('2')], '2')).toBe(1);
  });

  test('rejects an empty selector', () => {
    expect(() => resolveTargetSectionIndex(sections, '   ')).toThrow('needs a section title or a section number');
  });

  test('rejects a missing title and lists the available sections', () => {
    expect(() => resolveTargetSectionIndex(sections, 'Nara')).toThrow(
      'No section titled "Nara" in gallery.json. Available sections: 1 ("Tokyo"), 2 (untitled), 3 ("Kyoto"), 4 ("Osaka").',
    );
  });

  test('rejects section numbers that are out of range', () => {
    expect(() => resolveTargetSectionIndex(sections, '0')).toThrow('Section number 0 does not exist');
    expect(() => resolveTargetSectionIndex(sections, '5')).toThrow(
      'Section number 5 does not exist. gallery.json has 4 sections: 1 ("Tokyo")',
    );
  });

  test('rejects titles that match several sections', () => {
    expect(() => resolveTargetSectionIndex([section('Day 1'), section('Day 2'), section('Day 1')], 'Day 1')).toThrow(
      'Section "Day 1" is ambiguous: it matches sections 1 ("Day 1"), 3 ("Day 1")',
    );
    expect(() => resolveTargetSectionIndex([section('day 1'), section('DAY 1')], 'Day 1')).toThrow('is ambiguous');
  });

  test('rejects a numeric selector that matches one section title and another section number', () => {
    expect(() => resolveTargetSectionIndex([section('Intro'), section('Beach'), section('2')], '2')).toThrow(
      'it matches the title of section 3 ("2") and the number of section 2 ("Beach")',
    );
  });

  test('rejects any selector when the gallery has no sections', () => {
    expect(() => resolveTargetSectionIndex([], 'Tokyo')).toThrow('gallery.json has no sections');
  });
});

describe('build --section', () => {
  let tempDir: string;
  let themeDir: string;

  function createThemeStub(): string {
    const dir = path.join(tempDir, 'theme');
    const astroDir = path.join(dir, 'node_modules', 'astro');
    mkdirSync(astroDir, { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'test-theme', version: '1.0.0', type: 'module' }));
    writeFileSync(path.join(astroDir, 'package.json'), JSON.stringify({ name: 'astro', bin: { astro: 'astro.js' } }));
    writeFileSync(path.join(astroDir, 'astro.js'), '');
    return dir;
  }

  function galleryJsonPath(): string {
    return path.join(tempDir, 'photos', 'gallery', 'gallery.json');
  }

  function createGallery(sections: GallerySection[], photos: string[]): void {
    const photosDir = path.join(tempDir, 'photos');
    mkdirSync(path.join(photosDir, 'gallery'), { recursive: true });
    for (const photo of photos) {
      writeFileSync(path.join(photosDir, photo), 'photo');
    }

    writeFileSync(
      galleryJsonPath(),
      JSON.stringify(
        {
          title: 'Trip',
          description: 'A trip',
          headerImage: 'a.jpg',
          metadata: { image: '/gallery/images/card.jpg' },
          sections,
          subGalleries: { title: 'Sub Galleries', galleries: [] },
        },
        null,
        2,
      ),
    );
  }

  function readSections(): Array<{ title?: string; filenames: string[] }> {
    const data = JSON.parse(readFileSync(galleryJsonPath(), 'utf8')) as { sections: GallerySection[] };
    return data.sections.map((item) => ({
      title: item.title,
      filenames: item.images.map((image) => image.filename),
    }));
  }

  function options(overrides: Partial<BuildOptions> = {}): BuildOptions {
    return {
      gallery: path.join(tempDir, 'photos'),
      recursive: false,
      scan: true,
      prune: false,
      thumbnails: false,
      yes: false,
      theme: themeDir,
      ...overrides,
    };
  }

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'spg-build-section-'));
    themeDir = createThemeStub();
    spawnSyncMock.mockReset();
    spawnSyncMock.mockImplementation((_command, _args, spawnOptions) => {
      const outputDir = (spawnOptions as { env?: Record<string, string | undefined> }).env?.GALLERY_OUTPUT_DIR;
      mkdirSync(path.join(outputDir!, '_build'), { recursive: true });
      writeFileSync(path.join(outputDir!, '_build', 'index.html'), '<html></html>');
      return { status: 0, signal: null, stdout: '', stderr: '' } as ReturnType<typeof spawnSync>;
    });
  });

  afterEach(() => {
    if (existsSync(tempDir)) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('appends new files to the last section by default', async () => {
    createGallery([section('Tokyo', ['a.jpg']), section('Kyoto', ['b.jpg'])], ['a.jpg', 'b.jpg', 'c.jpg']);

    await build(options(), createMockUI());

    expect(readSections()).toEqual([
      { title: 'Tokyo', filenames: ['a.jpg'] },
      { title: 'Kyoto', filenames: ['b.jpg', 'c.jpg'] },
    ]);
  });

  test('appends new files to the section selected by title', async () => {
    createGallery(
      [section('Tokyo', ['a.jpg']), section('Kyoto', ['b.jpg'])],
      ['a.jpg', 'b.jpg', 'tokyo-2.jpg', 'tokyo-1.mp4'],
    );
    const ui = createMockUI();

    await build(options({ section: 'Tokyo' }), ui);

    expect(readSections()).toEqual([
      { title: 'Tokyo', filenames: ['a.jpg', 'tokyo-1.mp4', 'tokyo-2.jpg'] },
      { title: 'Kyoto', filenames: ['b.jpg'] },
    ]);
    expect(ui.success).toHaveBeenCalledWith('Added 2 new files to gallery.json in section 1 ("Tokyo")');
  });

  test('appends new files to the section selected by number', async () => {
    createGallery([section(undefined, ['a.jpg']), section('Kyoto', ['b.jpg'])], ['a.jpg', 'b.jpg', 'c.jpg']);
    const ui = createMockUI();

    await build(options({ section: '1' }), ui);

    expect(readSections()).toEqual([
      { title: undefined, filenames: ['a.jpg', 'c.jpg'] },
      { title: 'Kyoto', filenames: ['b.jpg'] },
    ]);
    expect(ui.success).toHaveBeenCalledWith('Added 1 new file to gallery.json in section 1');
  });

  test('fails without changing gallery.json when the section is missing', async () => {
    createGallery([section('Tokyo', ['a.jpg'])], ['a.jpg', 'b.jpg']);
    const before = readFileSync(galleryJsonPath(), 'utf8');
    const ui = createMockUI();

    await expect(build(options({ section: 'Nara' }), ui)).rejects.toThrow('No section titled "Nara" in gallery.json');

    expect(readFileSync(galleryJsonPath(), 'utf8')).toBe(before);
    expect(ui.error).toHaveBeenCalledWith(expect.stringContaining('No section titled "Nara"'));
    expect(spawnSyncMock).not.toHaveBeenCalled();
  });

  test('fails without changing gallery.json when the section title is ambiguous', async () => {
    createGallery([section('Day', ['a.jpg']), section('Day', ['b.jpg'])], ['a.jpg', 'b.jpg', 'c.jpg']);
    const before = readFileSync(galleryJsonPath(), 'utf8');

    await expect(build(options({ section: 'Day' }), createMockUI())).rejects.toThrow('Section "Day" is ambiguous');

    expect(readFileSync(galleryJsonPath(), 'utf8')).toBe(before);
  });

  test('does not require the section to exist when there are no new files', async () => {
    createGallery([section('Tokyo', ['a.jpg'])], ['a.jpg']);

    await build(options({ section: 'Nara' }), createMockUI());

    expect(readSections()).toEqual([{ title: 'Tokyo', filenames: ['a.jpg'] }]);
    expect(existsSync(path.join(tempDir, 'photos', 'index.html'))).toBe(true);
  });

  test('rejects --section together with --no-scan', async () => {
    createGallery([section('Tokyo', ['a.jpg'])], ['a.jpg', 'b.jpg']);

    await expect(build(options({ scan: false, section: 'Tokyo' }), createMockUI())).rejects.toThrow(
      'The --section option only applies to newly scanned files',
    );
    expect(spawnSyncMock).not.toHaveBeenCalled();
  });
});
