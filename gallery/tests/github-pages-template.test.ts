import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { GalleryDataSchema } from '@simple-photo-gallery/common';
import { copySync } from 'fs-extra';
import { parse } from 'yaml';

jest.setTimeout(240_000);

const templatePath = path.resolve(process.cwd(), '..', 'examples', 'github-pages');
const workflowPath = path.join(templatePath, '.github', 'workflows', 'deploy-gallery.yml');
const tsxPath = path.resolve(process.cwd(), '..', 'node_modules', '.bin', 'tsx');
const cliPath = path.resolve(process.cwd(), 'src', 'index.ts');
const extraPhotoPath = path.resolve(process.cwd(), 'tests', 'fixtures', 'single', 'img_1.jpg');
const pagesBaseUrl = 'https://example.github.io/my-gallery';

interface WorkflowStep {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
}

interface WorkflowJob {
  needs?: string | string[];
  if?: string;
  permissions?: Record<string, string>;
  environment?: { name: string; url?: string };
  steps: WorkflowStep[];
}

interface Workflow {
  on: { push: { branches: string[]; paths: string[] }; workflow_dispatch: unknown };
  permissions: Record<string, string>;
  concurrency: { group: string; 'cancel-in-progress': boolean };
  env: Record<string, string>;
  jobs: Record<string, WorkflowJob>;
}

const workflow = parse(readFileSync(workflowPath, 'utf8')) as Workflow;

function getStep(jobName: string, stepName: string): WorkflowStep {
  const step = workflow.jobs[jobName].steps.find((candidate) => candidate.name === stepName);
  if (!step) throw new Error(`Step "${stepName}" not found in job "${jobName}"`);
  return step;
}

/** Runs a workflow step script the way GitHub Actions does, using the local CLI in place of npx. */
function runWorkflowStep(stepName: string, cwd: string): void {
  const step = getStep('build', stepName);
  execFileSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', step.run!], {
    cwd,
    env: {
      ...process.env,
      ...workflow.env,
      SPG: `${tsxPath} ${cliPath}`,
      SPG_TELEMETRY_PROVIDER: 'none',
      PAGES_BASE_URL: pagesBaseUrl,
    },
    stdio: 'pipe',
  });
}

function runSiteBuild(cwd: string): void {
  runWorkflowStep('Create gallery.json if it is missing', cwd);
  runWorkflowStep('Set the gallery URL', cwd);
  runWorkflowStep('Build gallery', cwd);
}

function readGalleryJson(cwd: string) {
  const galleryJsonPath = path.join(cwd, 'photos', 'gallery', 'gallery.json');
  return GalleryDataSchema.parse(JSON.parse(readFileSync(galleryJsonPath, 'utf8')));
}

describe('GitHub Pages repository template', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'spg-github-pages-'));
    copySync(templatePath, tempDir);
  });

  afterEach(() => {
    if (existsSync(tempDir)) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('workflow deploys to GitHub Pages with least-privilege permissions', () => {
    expect(workflow.on.push.branches).toEqual(['main']);
    expect(workflow.on.push.paths).toContain('photos/**');
    expect(workflow.on).toHaveProperty('workflow_dispatch');
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(workflow.concurrency).toEqual({ group: 'pages', 'cancel-in-progress': false });
    expect(workflow.env.PHOTOS_DIR).toBe('photos');
    expect(workflow.env.SPG).toBe('npx --yes simple-photo-gallery@2');

    const buildSteps = workflow.jobs.build.steps;
    expect(buildSteps.map((step) => step.uses?.split('@')[0]).filter(Boolean)).toEqual([
      'actions/checkout',
      'actions/setup-node',
      'actions/configure-pages',
      'actions/upload-pages-artifact',
      'actions/upload-artifact',
    ]);
    expect(getStep('build', 'Set the gallery URL').env).toEqual({
      PAGES_BASE_URL: '${{ steps.pages.outputs.base_url }}',
    });
    expect(getStep('build', 'Upload GitHub Pages artifact').with).toEqual({ path: '${{ env.PHOTOS_DIR }}' });
    expect(getStep('build', 'Keep the updated gallery.json').if).toBe("vars.SPG_COMMIT_GALLERY_JSON == 'true'");

    const deploy = workflow.jobs.deploy;
    expect(deploy.needs).toBe('build');
    expect(deploy.permissions).toEqual({ pages: 'write', 'id-token': 'write' });
    expect(deploy.environment?.name).toBe('github-pages');
    expect(deploy.steps[0].uses).toMatch(/^actions\/deploy-pages@/);

    // Writing to the repository is opt-in and limited to the job that commits gallery.json.
    const commitJob = workflow.jobs['commit-gallery-json'];
    expect(commitJob.if).toBe("vars.SPG_COMMIT_GALLERY_JSON == 'true'");
    expect(commitJob.permissions).toEqual({ contents: 'write' });
    expect(getStep('commit-gallery-json', 'Commit gallery.json').run).toContain('[skip ci]');
  });

  test('workflow build steps publish new photos and drop deleted ones', () => {
    copyFileSync(extraPhotoPath, path.join(tempDir, 'photos', 'new-photo.jpg'));
    rmSync(path.join(tempDir, 'photos', 'sample-03.webp'));

    runSiteBuild(tempDir);

    const galleryData = readGalleryJson(tempDir);
    const filenames = galleryData.sections.flatMap((section) => section.images.map((image) => image.filename));
    expect(filenames).toEqual(['sample-01.webp', 'sample-02.webp', 'new-photo.jpg']);
    expect(galleryData.title).toBe('My Gallery');
    expect(galleryData.url).toBe(`${pagesBaseUrl}/`);
    expect(galleryData.metadata.image).toBe(`${pagesBaseUrl}/gallery/images/social-media-card.jpg`);

    for (const image of galleryData.sections[0].images) {
      expect(image.width).toBeGreaterThan(0);
      expect(existsSync(path.join(tempDir, 'photos', 'gallery', 'images', image.thumbnail!.path))).toBe(true);
      expect(existsSync(path.join(tempDir, 'photos', 'gallery', 'images', image.thumbnail!.pathRetina))).toBe(true);
    }

    const html = readFileSync(path.join(tempDir, 'photos', 'index.html'), 'utf8');
    expect(html).toContain('<title>My Gallery</title>');
    expect(html).toContain(`<meta property="og:url" content="${pagesBaseUrl}/"`);
    expect(html).toContain('data-image-id="new-photo.jpg"');
    expect(html).not.toContain('data-image-id="sample-03.webp"');

    // Generated files stay out of Git; only the template sources are tracked.
    execFileSync('git', ['init', '--quiet'], { cwd: tempDir });
    const untracked = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], {
      cwd: tempDir,
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean)
      .map((line) => line.slice(3))
      .sort();
    expect(untracked).toEqual([
      '.github/workflows/deploy-gallery.yml',
      '.gitignore',
      'README.md',
      'photos/gallery/gallery.json',
      'photos/new-photo.jpg',
      'photos/sample-01.webp',
      'photos/sample-02.webp',
    ]);
  });

  test('workflow creates gallery.json when the repository has none and keeps an explicit URL', () => {
    rmSync(path.join(tempDir, 'photos', 'gallery'), { recursive: true });

    runWorkflowStep('Create gallery.json if it is missing', tempDir);
    const galleryJsonPath = path.join(tempDir, 'photos', 'gallery', 'gallery.json');
    const initial = JSON.parse(readFileSync(galleryJsonPath, 'utf8')) as Record<string, unknown>;
    initial.url = 'https://photos.example.com/';
    writeFileSync(galleryJsonPath, JSON.stringify(initial, null, 2));

    runSiteBuild(tempDir);

    const galleryData = readGalleryJson(tempDir);
    expect(galleryData.url).toBe('https://photos.example.com/');
    expect(galleryData.sections[0].images.map((image) => image.filename)).toEqual([
      'sample-01.webp',
      'sample-02.webp',
      'sample-03.webp',
    ]);
    expect(existsSync(path.join(tempDir, 'photos', 'index.html'))).toBe(true);
  });
});
