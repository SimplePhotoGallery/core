import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

jest.mock('node:child_process', () => ({
  spawnSync: jest.fn(),
}));

import { LogLevels } from 'consola';

import { build, normalizeAssetsBaseUrl } from '../src/modules/build';

import type { BuildOptions } from '../src/modules/build/types';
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

describe('normalizeAssetsBaseUrl', () => {
  test('returns undefined for missing or blank values', () => {
    expect(normalizeAssetsBaseUrl(undefined, 'test')).toBeUndefined();
    expect(normalizeAssetsBaseUrl('   ', 'test')).toBeUndefined();
  });

  test('trims whitespace and trailing slashes from absolute http(s) URLs', () => {
    expect(normalizeAssetsBaseUrl(' https://cdn.example.com/spg/ ', 'test')).toBe('https://cdn.example.com/spg');
    expect(normalizeAssetsBaseUrl('http://localhost:8080//', 'test')).toBe('http://localhost:8080');
  });

  test.each(['/shared/spg', '../shared', 'shared', '//cdn.example.com/spg', 'ftp://cdn.example.com', 'javascript:alert(1)'])(
    'rejects %s',
    (value) => {
      expect(() => normalizeAssetsBaseUrl(value, 'The --assets-base-url option')).toThrow(
        `The --assets-base-url option must be an absolute http:// or https:// URL`,
      );
    },
  );
});

describe('build with a shared assets URL', () => {
  let tempDir: string;
  let themeDir: string;
  const originalEnv = process.env.GALLERY_ASSETS_BASE_URL;

  function galleryJsonPath(galleryDir: string): string {
    return path.join(galleryDir, 'gallery', 'gallery.json');
  }

  function createGallery(name: string, overrides: Record<string, unknown> = {}): string {
    const galleryDir = path.join(tempDir, name);
    mkdirSync(path.join(galleryDir, 'gallery'), { recursive: true });
    writeFileSync(path.join(galleryDir, 'photo.jpg'), 'photo');
    writeFileSync(
      galleryJsonPath(galleryDir),
      JSON.stringify({
        title: 'Gallery',
        description: '',
        headerImage: 'photo.jpg',
        metadata: { image: '/gallery/images/card.jpg' },
        sections: [{ images: [{ type: 'image', filename: 'photo.jpg', width: 10, height: 10 }] }],
        subGalleries: { title: 'Sub Galleries', galleries: [] },
        ...overrides,
      }),
    );
    return galleryDir;
  }

  function options(galleryDir: string, overrides: Partial<BuildOptions> = {}): BuildOptions {
    return {
      gallery: galleryDir,
      recursive: false,
      scan: false,
      prune: false,
      thumbnails: false,
      yes: false,
      theme: themeDir,
      ...overrides,
    };
  }

  function astroEnv(callIndex = 0): Record<string, string | undefined> {
    return (spawnSyncMock.mock.calls[callIndex][2] as { env: Record<string, string | undefined> }).env;
  }

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'spg-assets-url-'));
    themeDir = path.join(tempDir, 'theme');
    const astroDir = path.join(themeDir, 'node_modules', 'astro');
    mkdirSync(astroDir, { recursive: true });
    writeFileSync(path.join(themeDir, 'package.json'), JSON.stringify({ name: 'test-theme', type: 'module' }));
    writeFileSync(path.join(astroDir, 'package.json'), JSON.stringify({ name: 'astro', bin: { astro: 'astro.js' } }));
    writeFileSync(path.join(astroDir, 'astro.js'), '');

    spawnSyncMock.mockReset();
    spawnSyncMock.mockImplementation((_command, _args, spawnOptions) => {
      const outputDir = (spawnOptions as { env: Record<string, string | undefined> }).env.GALLERY_OUTPUT_DIR!;
      mkdirSync(path.join(outputDir, '_build'), { recursive: true });
      writeFileSync(path.join(outputDir, '_build', 'index.html'), '<html></html>');
      return { status: 0, signal: null, stdout: '', stderr: '' } as ReturnType<typeof spawnSync>;
    });
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.GALLERY_ASSETS_BASE_URL;
    } else {
      process.env.GALLERY_ASSETS_BASE_URL = originalEnv;
    }
    if (existsSync(tempDir)) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('passes assetsBaseUrl from gallery.json to the theme build', async () => {
    const galleryDir = createGallery('from-json', { assetsBaseUrl: 'https://cdn.example.com/spg/' });

    await build(options(galleryDir), createMockUI());

    expect(astroEnv().GALLERY_ASSETS_BASE_URL).toBe('https://cdn.example.com/spg');
  });

  test('does not leak an inherited GALLERY_ASSETS_BASE_URL into galleries without the setting', async () => {
    process.env.GALLERY_ASSETS_BASE_URL = 'https://leak.example.com';
    const galleryDir = createGallery('no-setting');

    await build(options(galleryDir), createMockUI());

    expect(astroEnv()).not.toHaveProperty('GALLERY_ASSETS_BASE_URL');
  });

  test('saves --assets-base-url to gallery.json and uses the same URL for every gallery of a recursive build', async () => {
    const rootDir = createGallery('root');
    createGallery(path.join('root', 'child'));

    await build(options(rootDir, { recursive: true, assetsBaseUrl: 'https://cdn.example.com/spg/' }), createMockUI());

    expect(spawnSyncMock).toHaveBeenCalledTimes(2);
    expect(astroEnv(0).GALLERY_ASSETS_BASE_URL).toBe('https://cdn.example.com/spg');
    expect(astroEnv(1).GALLERY_ASSETS_BASE_URL).toBe('https://cdn.example.com/spg');
    for (const galleryDir of [rootDir, path.join(rootDir, 'child')]) {
      expect(JSON.parse(readFileSync(galleryJsonPath(galleryDir), 'utf8')).assetsBaseUrl).toBe(
        'https://cdn.example.com/spg',
      );
    }
  });

  test('rejects a relative --assets-base-url before building anything', async () => {
    const galleryDir = createGallery('bad-cli');
    const before = readFileSync(galleryJsonPath(galleryDir), 'utf8');

    await expect(build(options(galleryDir, { assetsBaseUrl: '/shared' }), createMockUI())).rejects.toThrow(
      'The --assets-base-url option must be an absolute http:// or https:// URL',
    );

    expect(spawnSyncMock).not.toHaveBeenCalled();
    expect(readFileSync(galleryJsonPath(galleryDir), 'utf8')).toBe(before);
  });

  test('rejects a relative assetsBaseUrl in gallery.json before building', async () => {
    const galleryDir = createGallery('bad-json', { assetsBaseUrl: 'assets' });

    await expect(build(options(galleryDir), createMockUI())).rejects.toThrow(
      `assetsBaseUrl in ${galleryJsonPath(galleryDir)} must be an absolute http:// or https:// URL`,
    );

    expect(spawnSyncMock).not.toHaveBeenCalled();
  });
});
