import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { copySync } from 'fs-extra';

jest.setTimeout(120_000);

const fixturePath = path.resolve(process.cwd(), 'tests', 'fixtures', 'single');
const modernThemePath = path.resolve(process.cwd(), '..', 'themes', 'modern');
const templateThemePath = path.resolve(process.cwd(), 'src', 'modules', 'create-theme', 'templates', 'base');
const tsxPath = path.resolve(process.cwd(), '..', 'node_modules', '.bin', 'tsx');
const cliPath = path.resolve(process.cwd(), 'src', 'index.ts');

function runCliCommand(args: string[]): void {
  execFileSync(tsxPath, [cliPath, ...args], {
    env: { ...process.env, SPG_TELEMETRY_PROVIDER: 'none' },
    stdio: 'pipe',
  });
}

function buildGallery(tempDir: string, update?: (galleryData: Record<string, unknown>) => void): string {
  runCliCommand(['init', '--photos', tempDir, '--default']);

  if (update) {
    const galleryJsonPath = path.join(tempDir, 'gallery', 'gallery.json');
    const galleryData = JSON.parse(readFileSync(galleryJsonPath, 'utf8')) as Record<string, unknown>;
    update(galleryData);
    writeFileSync(galleryJsonPath, JSON.stringify(galleryData, null, 2));
  }

  runCliCommand(['build', '--gallery', tempDir, '--theme', modernThemePath, '--no-thumbnails']);
  return readFileSync(path.join(tempDir, 'index.html'), 'utf8');
}

function getBackToTopLink(html: string): string | undefined {
  return /<a\b[^>]*data-spg-back-to-top[^>]*>[\s\S]*?<\/a>/.exec(html)?.[0];
}

describe('back-to-top link', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'spg-back-to-top-'));
    copySync(fixturePath, tempDir);
  });

  afterEach(() => {
    if (existsSync(tempDir)) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('is off by default, so galleries without the setting are unchanged', () => {
    const html = buildGallery(tempDir);

    expect(getBackToTopLink(html)).toBeUndefined();
    expect(html).not.toContain('id="top"');
    expect(html).toContain('<title>My Gallery</title>');
  });

  test('renders an accessible, localizable link to a focusable top target when enabled', () => {
    const html = buildGallery(tempDir, (galleryData) => {
      galleryData.backToTop = true;
    });
    const link = getBackToTopLink(html);

    expect(link).toBeDefined();
    expect(link).toMatch(/href="#top"/);
    expect(link).toMatch(/data-spg-ui-chrome/);
    // The accessible name comes from visible-to-assistive-technology text that the i18n runtime translates.
    expect(link).toMatch(/<span[^>]*data-spg-ui="Back to top"[^>]*>Back to top<\/span>/);
    expect(link).toMatch(/<svg[^>]*aria-hidden="true"/);

    // The fragment target is the first element in the body and can receive focus.
    expect(html).toMatch(/<body[^>]*>\s*<div id="top" class="page-top" tabindex="-1"><\/div>/);
    expect(html.match(/id="top"/g)).toHaveLength(1);
  });

  test('stays off when explicitly disabled in gallery.json', () => {
    const html = buildGallery(tempDir, (galleryData) => {
      galleryData.backToTop = false;
    });

    expect(getBackToTopLink(html)).toBeUndefined();
    expect(html).not.toContain('id="top"');
    expect(html).toContain('<title>My Gallery</title>');
  });
});

describe('create-theme template', () => {
  test('keeps the back-to-top link in sync with the modern theme', () => {
    const modernComponent = readFileSync(
      path.join(modernThemePath, 'src', 'features', 'themes', 'base-theme', 'components', 'back-to-top', 'BackToTop.astro'),
      'utf8',
    );
    const templateComponent = readFileSync(
      path.join(templateThemePath, 'src', 'components', 'back-to-top', 'BackToTop.astro'),
      'utf8',
    );
    const templatePage = readFileSync(path.join(templateThemePath, 'src', 'pages', 'index.astro'), 'utf8');
    const templateLayout = readFileSync(path.join(templateThemePath, 'src', 'layouts', 'MainLayout.astro'), 'utf8');

    expect(templateComponent).toBe(modernComponent);
    expect(templatePage).toContain("import BackToTop from '@/components/back-to-top/BackToTop.astro';");
    expect(templatePage).toContain('const showBackToTop = gallery.backToTop === true;');
    expect(templatePage).toContain('backToTop={showBackToTop}');
    expect(templatePage).toContain('{showBackToTop && <BackToTop />}');
    expect(templateLayout).toContain('{backToTop && <div id="top" class="page-top" tabindex="-1" />}');
  });
});
