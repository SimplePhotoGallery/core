# Simple Photo Gallery

Create beautiful photo galleries from collections in just 30 seconds. No configuration required to get started—simply run two commands in your photos folder and create a static gallery website you can self-host.

This is a free, open-source tool that you can use to generate galleries and self-host them. If you don't want to use the command line or bother with self-hostting, please check out [simple.photo](https://simple.photo) for a hosted solution.

## Example Gallries

<div align="center">
  <a href="https://simple.photo/haltakov/australia">
    <img src="docs/images/simple-photo-gallery-demo.jpg" alt="Simple Photo Gallery Demo" width="50%">
  </a>
</div>

### More examples

- [California Road Trip](https://simple.photo/haltakov/california-trip/)
- [Visiting Australia](https://simple.photo/haltakov/australia/)
- [Discovering Japan](https://simple.photo/haltakov/japan-trip/)

## Features

    📸 Automatically scan directories with photos and videos
    📝 Show descriptions for photos and videos
    📂 Divide the gallery into sections to tell a story
    🖼️ Create optimized thumbnails for fast loading
    🎥 Play videos directly in the gallery
    📱 Generate galleries that work on all devices
    ⚡ Optimized to be fast and lightweight
    🔧 Generate a static HTML gallery that you can self-host

## Quick Start

To create a gallery you need to install he `simple-photo-gallery` package globally and then you can use the `spg` command:

```bash
npm install -g simple-photo-gallery@latest
spg init
spg build
```

Alternatively you can use `npx` to run the commands directly:

```bash
npx simple-photo-gallery@latest init
npx simple-photo-gallery@latest build
```

This will:

1. Install the [simple-photo-gallery](https://www.npmjs.com/package/simple-photo-gallery) package from NPM (if you don't already have it)
2. Prompt you for your gallery title, description, and header image
3. Scan your photos and create a `gallery.json` file
4. Generate optimized thumbnails
5. Build a static HTML gallery that you can open in your browser and self-host

To publish a gallery straight from a GitHub repository, create your own repository from the [GitHub Pages template](https://github.com/SimplePhotoGallery/github-pages-template). Push photos to it and a GitHub Actions workflow builds and deploys the site.

## Installation Requirements

- **Node.js 22.23.5+** - [Download here](https://nodejs.org/)
- **FFmpeg** (for video support) - Install via:
  - macOS: `brew install ffmpeg`
  - Ubuntu/Debian: `sudo apt install ffmpeg`
  - Windows: [Download from ffmpeg.org](https://ffmpeg.org/download.html)

## Development

This is a monorepo using Yarn workspaces. To set up the development environment:

1. **Clone the repository**

   ```bash
   git clone https://github.com/SimplePhotoGallery/core.git
   cd spg-core
   ```

2. **Install dependencies**

   ```bash
   yarn install
   ```

3. **Build the `common` package** (required for TypeScript/ESLint to resolve `@simple-photo-gallery/common`)

   ```bash
   yarn workspace @simple-photo-gallery/common build
   ```

4. **Build the gallery package** (optional, for testing CLI changes)

   ```bash
   yarn workspace simple-photo-gallery build
   ```

5. **Run the CLI in development mode**
   ```bash
   yarn workspace simple-photo-gallery gallery
   ```

### Workspace Packages

- **`common/`** - Shared types, schemas, and utilities used by both the CLI and themes
  - Gallery types and Zod validation schemas
  - Theme utilities (data loading, path resolution, markdown parsing)
  - Client-side utilities (PhotoSwipe, blurhash, CSS helpers)
  - See [common/README.md](common/README.md) for full API documentation
- **`gallery/`** - CLI tool (`simple-photo-gallery`)
  - Includes base theme template bundled at `gallery/src/modules/create-theme/templates/base/`
- **`themes/modern/`** - Default theme package (reference implementation)

### Building Packages

Each workspace package can be built individually:

- `yarn workspace @simple-photo-gallery/common build`
- `yarn workspace simple-photo-gallery build`
- `yarn workspace @simple-photo-gallery/theme-modern build`

## Supported Formats

**Images:** JPEG, PNG, WebP, GIF, TIFF  
**Videos:** MP4, MOV, AVI, WebM, MKV

## Architecture

This project uses a multi-theme architecture:
- **Common package** provides shared utilities for all themes
- **Themes** focus only on layout and presentation
- **CLI** handles gallery generation and theme orchestration

See the [Architecture Documentation](./docs/architecture.md) for details on how the system works, including:
- Package structure and dependencies
- Data flow from photos to static HTML
- Theme system design and resolution
- Multi-theme support implementation
- Guidelines for adding new features

## Detailed Documentation

For advanced usage, customization, and deployment options, read the [documentation on simple.photo](https://simple.photo/docs/). The same pages are kept as Markdown in the [docs folder](./docs/README.md) of this repository:

- **[Commands Reference](./docs/commands/README.md)** - Detailed guide for all CLI commands
  - [`init`](./docs/commands/init.md) - Initialize new galleries
  - [`build`](./docs/commands/build.md) - Generate static HTML galleries
  - [`thumbnails`](./docs/commands/thumbnails.md) - Generate optimized thumbnails
  - [`clean`](./docs/commands/clean.md) - Remove gallery files
  - [`create-theme`](./docs/commands/create-theme.md) - Scaffold a new theme package
  - [`telemetry`](./docs/commands/telemetry.md) - Manage anonymous telemetry preferences
- **[Gallery Configuration](./docs/configuration.md)** - Manual editing of `gallery.json` and advanced features like sections
- **[Custom Themes](./docs/themes.md)** - Create and use custom themes
- **[Common Package API](./common/README.md)** - Utilities and types for theme development
- **[Deployment Guide](./docs/deployment.md)** - Guidelines for hosting your gallery

## Python Version

The old Python version of Simple Photo Gallery V1 is still available [here](https://github.com/haltakov/simple-photo-gallery), but is now deprecated.

## License

Simple Photo Gallery is licensed under the MIT License - see [LICENSE](./LICENSE) file for details.
