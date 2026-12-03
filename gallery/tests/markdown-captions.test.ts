import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

// resolveThemeDir uses import.meta, which ts-jest cannot evaluate; the test galleries set no theme so it
// is never called, but the module is still imported by thumbnails/index.ts, so mock it.
jest.mock('../src/modules/build', () => ({
  resolveThemeDir: jest.fn().mockResolvedValue('/tmp/theme'),
}));

import { init, scanDirectory } from '../src/modules/init';
import { processGalleryThumbnails } from '../src/modules/thumbnails';
import {
  applyMarkdownCaptions,
  findCaptionFilePath,
  parseCaptionFileContent,
  readCaptionFile,
  CAPTION_FILE_MAX_BYTES,
} from '../src/utils/captions';

import type { GalleryData } from '@simple-photo-gallery/common';
import type { ConsolaInstance } from 'consola';

jest.setTimeout(240_000);

const imageFixtures = path.resolve(process.cwd(), 'tests', 'fixtures', 'images');
const singleFixtures = path.resolve(process.cwd(), 'tests', 'fixtures', 'single');
const modernThemePath = path.resolve(process.cwd(), '..', 'themes', 'modern');
const tsxPath = path.resolve(process.cwd(), '..', 'node_modules', '.bin', 'tsx');
const cliPath = path.resolve(process.cwd(), 'src', 'index.ts');

const EXIF_CAPTION = 'This is the Description field';
const DESCRIPTION_IMAGE = 'test_image_description.jpg';
const USER_COMMENT_IMAGE = 'test_image_user_comment.jpg';

const createMockUI = (): ConsolaInstance =>
  ({
    info: jest.fn(),
    start: jest.fn(),
    success: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    box: jest.fn(),
    warn: jest.fn(),
  }) as unknown as ConsolaInstance;

let tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
  tempDirs = [];
});

function galleryJsonPath(rootDir: string): string {
  return path.join(rootDir, 'gallery', 'gallery.json');
}

function readGallery(rootDir: string): GalleryData {
  return JSON.parse(readFileSync(galleryJsonPath(rootDir), 'utf8')) as GalleryData;
}

function writeGallery(rootDir: string, galleryData: GalleryData): void {
  writeFileSync(galleryJsonPath(rootDir), JSON.stringify(galleryData, null, 2));
}

function captionOf(rootDir: string, filename: string): string | undefined {
  return readGallery(rootDir)
    .sections.flatMap((section) => section.images)
    .find((image) => image.filename === filename)?.alt;
}

async function initGallery(rootDir: string, markdownCaptions: boolean): Promise<void> {
  await init({ photos: rootDir, recursive: false, default: true, force: true, markdownCaptions }, createMockUI());
}

function gallery(images: string[], markdownCaptions = true): GalleryData {
  return {
    title: 'Test',
    description: 'Test gallery',
    headerImage: images[0],
    metadata: {},
    markdownCaptions,
    sections: [{ images: images.map((filename) => ({ type: 'image', filename, width: 1, height: 1 })) }],
    subGalleries: { title: 'Sub', galleries: [] },
  } as GalleryData;
}

describe('parseCaptionFileContent', () => {
  test('uses the trimmed Markdown body and normalises line endings and BOM', () => {
    const ui = createMockUI();
    expect(parseCaptionFileContent('\uFEFF\r\n  Sunset at **Fuji**\r\n\r\nSecond line\r\n', 'a.md', ui)).toBe(
      'Sunset at **Fuji**\n\nSecond line',
    );
  });

  test('strips frontmatter and ignores unsupported keys with a warning', () => {
    const ui = createMockUI();
    expect(parseCaptionFileContent('---\ntitle: Ignored\n---\nThe caption\n', 'a.md', ui)).toBe('The caption');
    expect(ui.warn).toHaveBeenCalledWith(expect.stringContaining('title: Ignored'));
  });

  test('prefers a caption or alt frontmatter key over the body', () => {
    const ui = createMockUI();
    expect(parseCaptionFileContent('---\ncaption: "From *frontmatter*"\n---\nBody text', 'a.md', ui)).toBe(
      'From *frontmatter*',
    );
    expect(parseCaptionFileContent("---\nalt: 'Alt text'\n---\n", 'a.md', ui)).toBe('Alt text');
    expect(ui.warn).not.toHaveBeenCalled();
  });

  test('returns undefined for empty caption files', () => {
    const ui = createMockUI();
    expect(parseCaptionFileContent('', 'a.md', ui)).toBeUndefined();
    expect(parseCaptionFileContent(' \n\t\n', 'a.md', ui)).toBeUndefined();
    expect(parseCaptionFileContent('---\n---\n', 'a.md', ui)).toBeUndefined();
  });

  test('keeps a horizontal rule that does not open a frontmatter block', () => {
    expect(parseCaptionFileContent('---\nNo closing fence', 'a.md', createMockUI())).toBe('---\nNo closing fence');
  });
});

describe('findCaptionFilePath', () => {
  test('prefers <filename>.md over <basename>.md', () => {
    const dir = makeTempDir('spg-md-caption-find-');
    writeFileSync(path.join(dir, 'IMG_1.md'), 'basename');
    expect(findCaptionFilePath(dir, 'IMG_1.jpg')).toBe(path.join(dir, 'IMG_1.md'));

    writeFileSync(path.join(dir, 'IMG_1.jpg.md'), 'full name');
    expect(findCaptionFilePath(dir, 'IMG_1.jpg')).toBe(path.join(dir, 'IMG_1.jpg.md'));
  });

  test('ignores caption files outside the media directory', () => {
    const root = makeTempDir('spg-md-caption-traversal-');
    const mediaDir = path.join(root, 'photos');
    mkdirSync(mediaDir);
    writeFileSync(path.join(root, 'secret.jpg.md'), 'outside');
    writeFileSync(path.join(root, 'secret.md'), 'outside');

    expect(findCaptionFilePath(mediaDir, '../secret.jpg')).toBeUndefined();
    expect(findCaptionFilePath(mediaDir, path.join(root, 'secret.jpg'))).toBeUndefined();
  });

  (process.platform === 'win32' ? test.skip : test)('ignores symlinked caption files that point outside', () => {
    const root = makeTempDir('spg-md-caption-symlink-');
    const mediaDir = path.join(root, 'photos');
    mkdirSync(mediaDir);
    writeFileSync(path.join(root, 'outside.md'), 'outside');
    symlinkSync(path.join(root, 'outside.md'), path.join(mediaDir, 'photo.jpg.md'));

    expect(findCaptionFilePath(mediaDir, 'photo.jpg')).toBeUndefined();
  });

  test('ignores directories named like caption files', () => {
    const dir = makeTempDir('spg-md-caption-dir-');
    mkdirSync(path.join(dir, 'photo.jpg.md'));
    expect(findCaptionFilePath(dir, 'photo.jpg')).toBeUndefined();
  });
});

describe('readCaptionFile', () => {
  test('ignores files above the size limit', () => {
    const dir = makeTempDir('spg-md-caption-size-');
    const captionFilePath = path.join(dir, 'big.jpg.md');
    writeFileSync(captionFilePath, 'x'.repeat(CAPTION_FILE_MAX_BYTES + 1));
    const ui = createMockUI();

    expect(readCaptionFile(captionFilePath, ui)).toBeUndefined();
    expect(ui.warn).toHaveBeenCalledWith(expect.stringContaining('larger than'));
  });
});

describe('applyMarkdownCaptions', () => {
  test('applies a basename caption file to every media file that shares it and warns', () => {
    const dir = makeTempDir('spg-md-caption-shared-');
    writeFileSync(path.join(dir, 'IMG_1.md'), 'Shared caption');
    const data = gallery(['IMG_1.jpg', 'IMG_1.mov', 'IMG_2.jpg']);
    const ui = createMockUI();

    expect(applyMarkdownCaptions(data, dir, ui)).toBe(2);
    expect(data.sections[0].images.map((image) => image.alt)).toEqual(['Shared caption', 'Shared caption', undefined]);
    expect(ui.warn).toHaveBeenCalledWith(expect.stringContaining('IMG_1.jpg, IMG_1.mov'));
  });

  test('keeps the caption when the caption file is empty or missing', () => {
    const dir = makeTempDir('spg-md-caption-empty-');
    writeFileSync(path.join(dir, 'a.jpg.md'), '\n');
    const data = gallery(['a.jpg', 'b.jpg']);
    data.sections[0].images[0].alt = 'Manual';
    data.sections[0].images[1].alt = 'Also manual';

    expect(applyMarkdownCaptions(data, dir, createMockUI())).toBe(0);
    expect(data.sections[0].images.map((image) => image.alt)).toEqual(['Manual', 'Also manual']);
  });
});

describe('scanDirectory', () => {
  test('never treats Markdown caption files as media', async () => {
    const dir = makeTempDir('spg-md-caption-scan-');
    writeFileSync(path.join(dir, 'photo.jpg'), 'media');
    writeFileSync(path.join(dir, 'photo.jpg.md'), 'caption');
    writeFileSync(path.join(dir, 'photo.md'), 'caption');

    const { mediaFiles } = await scanDirectory(dir, createMockUI());
    expect(mediaFiles.map((file) => file.filename)).toEqual(['photo.jpg']);
  });
});

describe('Markdown captions during thumbnail processing', () => {
  function setupPhotos(): string {
    const dir = makeTempDir('spg-md-caption-thumbs-');
    copyFileSync(path.join(imageFixtures, DESCRIPTION_IMAGE), path.join(dir, DESCRIPTION_IMAGE));
    copyFileSync(path.join(imageFixtures, USER_COMMENT_IMAGE), path.join(dir, USER_COMMENT_IMAGE));
    return dir;
  }

  test('init --markdown-captions stores the opt-in flag, and it is omitted by default', async () => {
    const enabled = setupPhotos();
    await initGallery(enabled, true);
    expect(readGallery(enabled).markdownCaptions).toBe(true);

    const disabled = setupPhotos();
    await initGallery(disabled, false);
    expect(readGallery(disabled)).not.toHaveProperty('markdownCaptions');
  });

  test('ignores caption files unless enabled in gallery.json', async () => {
    const dir = setupPhotos();
    writeFileSync(path.join(dir, `${DESCRIPTION_IMAGE}.md`), 'Markdown caption');
    await initGallery(dir, false);

    await processGalleryThumbnails(dir, createMockUI());

    expect(captionOf(dir, DESCRIPTION_IMAGE)).toBe(EXIF_CAPTION);
  });

  test('Markdown caption wins over EXIF and manual captions, and updates without regenerating cached thumbnails', async () => {
    const dir = setupPhotos();
    writeFileSync(path.join(dir, `${DESCRIPTION_IMAGE}.md`), 'Markdown *caption*');
    await initGallery(dir, true);

    // A manual caption in gallery.json is replaced by the Markdown caption, while the other image keeps its EXIF caption.
    const data = readGallery(dir);
    data.sections[0].images[0].alt = 'Manual caption';
    writeGallery(dir, data);

    await processGalleryThumbnails(dir, createMockUI());
    expect(captionOf(dir, DESCRIPTION_IMAGE)).toBe('Markdown *caption*');
    expect(captionOf(dir, USER_COMMENT_IMAGE)).toBe('This is the User Comment field');

    const thumbnail = readGallery(dir).sections[0].images[0].thumbnail!;
    const thumbnailPath = path.join(dir, 'gallery', 'images', thumbnail.path);
    const thumbnailMtime = statSync(thumbnailPath).mtimeMs;

    // Edit the caption file: the cached thumbnail is reused, but the caption is updated.
    writeFileSync(path.join(dir, `${DESCRIPTION_IMAGE}.md`), '---\ncaption: Edited caption\n---\n');
    await expect(processGalleryThumbnails(dir, createMockUI())).resolves.toBe(0);
    expect(captionOf(dir, DESCRIPTION_IMAGE)).toBe('Edited caption');
    expect(statSync(thumbnailPath).mtimeMs).toBe(thumbnailMtime);

    // Removing the caption file keeps the last caption.
    unlinkSync(path.join(dir, `${DESCRIPTION_IMAGE}.md`));
    await processGalleryThumbnails(dir, createMockUI());
    expect(captionOf(dir, DESCRIPTION_IMAGE)).toBe('Edited caption');
  });

  test('Markdown caption wins over EXIF re-extracted from a changed original', async () => {
    const dir = setupPhotos();
    writeFileSync(path.join(dir, `${DESCRIPTION_IMAGE}.md`), 'Markdown caption');
    await initGallery(dir, true);
    await processGalleryThumbnails(dir, createMockUI());

    // Make the original look newer than the recorded timestamp so it is processed again.
    const data = readGallery(dir);
    data.sections[0].images[0].lastMediaTimestamp = new Date(0).toISOString();
    writeGallery(dir, data);

    await expect(processGalleryThumbnails(dir, createMockUI())).resolves.toBe(1);
    expect(captionOf(dir, DESCRIPTION_IMAGE)).toBe('Markdown caption');
  });

  test('basename caption files work for media stored in mediaBasePath', async () => {
    const photos = setupPhotos();
    const galleryRoot = makeTempDir('spg-md-caption-gallery-');
    writeFileSync(path.join(photos, `${path.parse(USER_COMMENT_IMAGE).name}.md`), 'Basename caption');
    await init(
      { photos, gallery: galleryRoot, recursive: false, default: true, force: true, markdownCaptions: true },
      createMockUI(),
    );

    await processGalleryThumbnails(galleryRoot, createMockUI());

    expect(captionOf(galleryRoot, USER_COMMENT_IMAGE)).toBe('Basename caption');
    expect(captionOf(galleryRoot, DESCRIPTION_IMAGE)).toBe(EXIF_CAPTION);
  });
});

describe('Markdown captions during build', () => {
  test('build applies Markdown captions, including with --no-thumbnails, and renders the Markdown caption', () => {
    const dir = makeTempDir('spg-md-caption-build-');
    copyFileSync(path.join(singleFixtures, 'img_1.jpg'), path.join(dir, 'img_1.jpg'));
    writeFileSync(path.join(dir, 'img_1.jpg.md'), 'Sunset at **Mount Fuji**\n');

    const run = (args: string[]) =>
      execFileSync(tsxPath, [cliPath, ...args], { env: { ...process.env, SPG_TELEMETRY_PROVIDER: 'none' }, stdio: 'pipe' });
    const html = () => readFileSync(path.join(dir, 'index.html'), 'utf8');

    run(['init', '--photos', dir, '--default', '--markdown-captions']);
    run(['build', '--gallery', dir, '--theme', modernThemePath]);

    expect(captionOf(dir, 'img_1.jpg')).toBe('Sunset at **Mount Fuji**');
    expect(html()).toContain('<p>Sunset at <strong>Mount Fuji</strong></p>');

    writeFileSync(path.join(dir, 'img_1.jpg.md'), 'Sunrise at _Lake Kawaguchi_');
    run(['build', '--gallery', dir, '--theme', modernThemePath, '--no-thumbnails']);

    expect(captionOf(dir, 'img_1.jpg')).toBe('Sunrise at _Lake Kawaguchi_');
    expect(html()).toContain('<p>Sunrise at <em>Lake Kawaguchi</em></p>');
    expect(existsSync(path.join(dir, 'gallery', 'gallery.json.tmp'))).toBe(false);
  });
});
