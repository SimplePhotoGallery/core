# Simple Photo Gallery

Simple Photo Gallery is a free, MIT-licensed command-line tool that turns a local folder of photos and videos into a static website. Run it on your computer, edit sections and captions in `gallery/gallery.json`, then upload the result to your own host. You can use the CLI without a Simple Photo account.

For AI-assisted organization, ChatGPT integration and invite-only viewing, use the separate [Simple Photo hosted editor](https://simple.photo/ai-photo-organizer/). With the CLI, your host controls who can access the files.

## Example galleries

<div align="center">
  <a href="https://simple.photo/haltakov/australia/">
    <img src="https://raw.githubusercontent.com/SimplePhotoGallery/core/main/docs/images/simple-photo-gallery-demo.jpg" alt="Simple Photo Gallery Demo" width="50%">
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

Run these commands inside a folder containing only photos and videos you intend to share. For example, start with `melbourne.jpg`, `uluru.jpg` and `reef.jpg`.

```bash
npx simple-photo-gallery@latest init
npx simple-photo-gallery@latest build
```

1. During `init`, choose a title and cover. The CLI scans the folder and writes `gallery/gallery.json`.
2. Run `build` to generate thumbnails and `index.html`. Preview the gallery and check that every file in the folder is safe to publish.
3. Upload the whole folder to a static host. To update the gallery, edit the configuration or add photos and run the build again.

If you prefer a global installation, run `npm install -g simple-photo-gallery@latest` once. You can then use `spg init` and `spg build`.

For GitHub Pages, [create a repository from the gallery template](https://github.com/SimplePhotoGallery/github-pages-template). In **Settings → Pages**, choose **GitHub Actions** as the source. Push your pictures to `photos/` on `main`. The workflow builds and publishes the gallery.

## Installation Requirements

- **Node.js 22.23.5+** - [Download here](https://nodejs.org/)
- **FFmpeg** (for video support) - Install via:
  - macOS: `brew install ffmpeg`
  - Ubuntu/Debian: `sudo apt install ffmpeg`
  - Windows: [Download from ffmpeg.org](https://ffmpeg.org/download.html)

## Supported Formats

**Images:** JPEG, PNG, WebP, GIF, TIFF  
**Videos:** MP4, MOV, AVI, WebM, MKV

## Detailed Documentation

- [CLI quick start](https://simple.photo/docs/getting-started/)
- [Commands and options](https://simple.photo/docs/commands/)
- [Gallery configuration](https://simple.photo/docs/configuration/)
- [Deployment and GitHub Pages](https://simple.photo/docs/deployment/)

## Telemetry

Simple Photo Gallery collects optional anonymised usage telemetry to help us understand which features are the most helpful and to prioritise improvements. No personal data or information about your photos is collected. You need to opt-in the first time you use a command for telemetry to be collected. When the CI or DO_NOT_TRACK environment variables are set, telemetry is disabled.

You can manage telemetry at any time:

```bash
spg telemetry -s 0   # opt out of telemetry
spg telemetry -s 1   # opt back in
```

Every command also accepts `--telemetry 0` or `--telemetry 1` to temporarily override your global preference.

For more information about what data is collected please visit the [telemetry page](https://simple.photo/telemetry).

## Python Version

The old Python version of Simple Photo Gallery V1 is still available [here](https://github.com/haltakov/simple-photo-gallery), but is now deprecated.

## License

Simple Photo Gallery is licensed under the MIT License - see [LICENSE](https://github.com/SimplePhotoGallery/core/blob/main/LICENSE) file for details.
