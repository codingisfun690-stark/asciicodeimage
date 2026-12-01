# LIVING PIXEL

LIVING PIXEL turns a local photograph into a responsive, color ASCII portrait rendered with the HTML5 Canvas API.

## Run locally

Open the project folder with VS Code Live Server and open `living-pixel/index.html`.

Or, if Python is available:

```powershell
cd living-pixel
python -m http.server 5500
```

Then visit `http://localhost:5500`.

No package installation or build step is required.

## Structure

- `index.html` — accessible upload and artwork interface
- `styles.css` — cinematic responsive presentation
- `app.js` — application state and controls
- `image-processor.js` — local image decoding, adaptive tone mapping, dithering, and source-color ASCII conversion
- `ascii-engine.js` — responsive character-grid and particle formation rendering
- `animation-engine.js` — cinematic character formation, intro camera move, breathing, ripples, and pointer motion
- `face-effects.js` — optional native face-region detection and honest fallbacks

## Privacy and processing

Images are decoded and processed entirely inside the browser. They are not uploaded or persisted. The app samples image color and luminance locally, then renders characters on the visible canvas. Grid density adapts to reported device capabilities to keep animation responsive. The **Mode: color** control switches to a balanced monochrome treatment.

The introduction lasts about 6.7 seconds: source-colored characters emerge around the center, then travel on staggered curved paths to their exact grid cells. Contours and image details lead the construction; a brief lock, gentle camera move, and subtle light sweep finish it. **Replay intro** repeats the full sequence. Video exports use MP4 only when the browser reports support; otherwise they use WebM. The full-intro export records the complete introduction plus a short living-portrait hold.

## Browser support

Modern Chrome, Edge, Firefox, and Safari versions support the core app. Animated export requires `HTMLCanvasElement.captureStream()` and `MediaRecorder`; unsupported browsers receive an unobtrusive error. Native `FaceDetector` data is optional. When it is unavailable, the app uses centered framing while retaining localized hair, breathing, pointer, ripple, and shimmer effects.
