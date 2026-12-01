import { ImageProcessor } from "./image-processor.js";
import { AsciiEngine } from "./ascii-engine.js";
import { AnimationEngine } from "./animation-engine.js";
import { FaceEffects } from "./face-effects.js";

const elements = {
  uploadShell: document.querySelector("#uploadShell"),
  artworkShell: document.querySelector("#artworkShell"),
  dropZone: document.querySelector("#dropZone"),
  fileInput: document.querySelector("#fileInput"),
  emptyUpload: document.querySelector("#emptyUpload"),
  chooseImageButton: document.querySelector("#chooseImageButton"),
  previewWrap: document.querySelector("#previewWrap"),
  imagePreview: document.querySelector("#imagePreview"),
  createButton: document.querySelector("#createButton"),
  replaceButton: document.querySelector("#replaceButton"),
  errorMessage: document.querySelector("#errorMessage"),
  canvas: document.querySelector("#portraitCanvas"),
  statusText: document.querySelector("#statusText"),
  faceNote: document.querySelector("#faceNote"),
  uploadAnotherButton: document.querySelector("#uploadAnotherButton"),
  regenerateButton: document.querySelector("#regenerateButton"),
  replayIntroButton: document.querySelector("#replayIntroButton"),
  downloadStillButton: document.querySelector("#downloadStillButton"),
  downloadAnimatedButton: document.querySelector("#downloadAnimatedButton"),
  downloadIntroButton: document.querySelector("#downloadIntroButton"),
  colorModeButton: document.querySelector("#colorModeButton"),
  animationToggleButton: document.querySelector("#animationToggleButton"),
  resetCameraButton: document.querySelector("#resetCameraButton")
};

const processor = new ImageProcessor();
const asciiEngine = new AsciiEngine(elements.canvas);
const faceEffects = new FaceEffects();
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (reducedMotion) {
  elements.animationToggleButton.textContent = "Play motion";
  elements.animationToggleButton.setAttribute("aria-pressed", "false");
}
const phaseLabels = {
  opening: "GATHERING CHARACTERS",
  forming: "FORMING PORTRAIT",
  lock: "LOCKING DETAILS",
  camera: "CAMERA MOVE",
  hold: "FINAL HOLD",
  living: "ARTWORK COMPLETE"
};
const recorderMimeTypes = [
  "video/mp4;codecs=avc1.42E01E",
  "video/mp4",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm"
];

let selectedFile = null;
let selectedSource = null;
let previewUrl = null;
let grid = null;
let animation = null;
let animationEnabled = !reducedMotion;
let monochrome = false;
let frameId = 0;
let displayedPhase = "";
let exportInProgress = false;
let progressTimer = 0;
let activeRecorder = null;
let activeStream = null;
let recordingChunks = [];

function showError(message) {
  elements.errorMessage.textContent = message;
  elements.errorMessage.hidden = false;
}

function clearError() {
  elements.errorMessage.hidden = true;
  elements.errorMessage.textContent = "";
}

function setStatus(text) {
  elements.statusText.textContent = text;
}

function openFilePicker() {
  elements.fileInput.click();
}

async function selectFile(file) {
  clearError();
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
    showError("Please choose a JPG, JPEG, PNG, or WEBP image.");
    return;
  }
  if (file.size > 35 * 1024 * 1024) {
    showError("This image is larger than 35 MB. Choose a smaller photograph.");
    return;
  }

  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(file);
  elements.imagePreview.src = previewUrl;
  elements.emptyUpload.hidden = true;
  elements.previewWrap.hidden = false;
  selectedFile = file;
  elements.createButton.disabled = false;
}

elements.dropZone.addEventListener("click", (event) => {
  if (!event.target.closest("button")) openFilePicker();
});
elements.dropZone.addEventListener("keydown", (event) => {
  if (event.target === elements.dropZone && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    openFilePicker();
  }
});
elements.chooseImageButton.addEventListener("click", (event) => {
  event.stopPropagation();
  openFilePicker();
});
elements.replaceButton.addEventListener("click", (event) => {
  event.stopPropagation();
  openFilePicker();
});
elements.fileInput.addEventListener("change", () => selectFile(elements.fileInput.files[0]));

["dragenter", "dragover"].forEach((name) => {
  elements.dropZone.addEventListener(name, (event) => {
    event.preventDefault();
    elements.dropZone.classList.add("is-dragging");
  });
});
["dragleave", "drop"].forEach((name) => {
  elements.dropZone.addEventListener(name, (event) => {
    event.preventDefault();
    elements.dropZone.classList.remove("is-dragging");
  });
});
elements.dropZone.addEventListener("drop", (event) => selectFile(event.dataTransfer.files[0]));

function applyFaceRegion(region) {
  if (!region || !animation) {
    animation?.setCameraTarget(null);
    return;
  }
  const gridRegion = faceEffects.estimateRegionFromGrid(grid);
  animation.setPriorityRegion(gridRegion);
  animation.setCameraTarget(gridRegion);
}

async function createPortrait() {
  if (!selectedFile) {
    showError("Select an image before creating the portrait.");
    return;
  }
  clearError();
  setStatus("PROCESSING LOCALLY");
  elements.createButton.disabled = true;

  try {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;

    const decoded = await processor.decode(selectedFile);
    selectedSource = decoded.image;
    grid = processor.createAscii(decoded.image);

    elements.uploadShell.hidden = true;
    elements.artworkShell.hidden = false;
    asciiEngine.resize();
    asciiEngine.setGrid(grid);
    animation = new AnimationEngine(asciiEngine, grid);

    elements.faceNote.hidden = true;
    setStatus("CHARACTERS FALLING");
    const region = await faceEffects.detect(decoded.image);
    applyFaceRegion(region);
    elements.faceNote.hidden = Boolean(region);

    animation.startedAt = performance.now();
    animation.lastTimestamp = animation.startedAt;
    displayedPhase = "";
    startRenderLoop();
  } catch (error) {
    elements.uploadShell.hidden = false;
    elements.artworkShell.hidden = true;
    elements.createButton.disabled = false;
    showError(error.message || "The portrait could not be generated.");
  }
}

elements.createButton.addEventListener("click", createPortrait);

function renderFrame(timestamp) {
  if (!animation) return;
  const state = animation.update(timestamp, animationEnabled);
  elements.downloadAnimatedButton.disabled = exportInProgress || !state.complete;
  asciiEngine.draw(
    state.camera,
    { dx: animation.dx, dy: animation.dy, shimmer: animation.shimmer },
    1,
    state.formation,
    monochrome
  );
  if (!exportInProgress && state.phase !== displayedPhase) {
    displayedPhase = state.phase;
    setStatus(phaseLabels[state.phase]);
  }
}

function startRenderLoop() {
  cancelAnimationFrame(frameId);
  const render = (timestamp) => {
    if (!document.hidden) renderFrame(timestamp);
    frameId = requestAnimationFrame(render);
  };
  frameId = requestAnimationFrame(render);
}

let lastPointer = { x: 0, y: 0, time: 0 };
elements.canvas.addEventListener("pointermove", (event) => {
  if (!animation) return;
  const now = performance.now();
  const elapsed = Math.max(16, now - lastPointer.time);
  const distance = Math.hypot(event.clientX - lastPointer.x, event.clientY - lastPointer.y);
  animation.pointerMove(event.clientX, event.clientY, distance / elapsed * 16);
  lastPointer = { x: event.clientX, y: event.clientY, time: now };
});
elements.canvas.addEventListener("pointerleave", () => animation?.pointerLeave());
elements.canvas.addEventListener("pointerdown", (event) => {
  if (!animation) return;
  const rect = elements.canvas.getBoundingClientRect();
  animation.addRipple(event.clientX - rect.left, event.clientY - rect.top, 14);
});

window.addEventListener("resize", () => {
  if (elements.artworkShell.hidden) return;
  asciiEngine.resize();
  animation?.resize();
});

elements.uploadAnotherButton.addEventListener("click", () => {
  cancelAnimationFrame(frameId);
  elements.artworkShell.hidden = true;
  elements.uploadShell.hidden = false;
  selectedFile = null;
  selectedSource = null;
  grid = null;
  animation = null;
  elements.fileInput.value = "";
  elements.emptyUpload.hidden = false;
  elements.previewWrap.hidden = true;
  elements.createButton.disabled = true;
  clearError();
});

elements.regenerateButton.addEventListener("click", () => {
  if (!selectedSource) return;
  grid = processor.createAscii(selectedSource);
  asciiEngine.setGrid(grid);
  animation = new AnimationEngine(asciiEngine, grid);
  if (faceEffects.region) applyFaceRegion(faceEffects.region);
  animation.startedAt = performance.now();
  animation.lastTimestamp = animation.startedAt;
  displayedPhase = "";
  startRenderLoop();
});

elements.replayIntroButton.addEventListener("click", () => {
  if (!animation) return;
  animation.replay();
  displayedPhase = "";
  renderFrame(performance.now());
});

elements.downloadStillButton.addEventListener("click", () => {
  asciiEngine.downloadStill((message) => setStatus(message));
});

elements.colorModeButton.addEventListener("click", () => {
  monochrome = !monochrome;
  elements.colorModeButton.textContent = monochrome ? "Mode: monochrome" : "Mode: color";
  elements.colorModeButton.setAttribute("aria-pressed", String(monochrome));
  setStatus(monochrome ? "MONOCHROME MODE" : "COLOR MODE");
});

elements.animationToggleButton.addEventListener("click", () => {
  animationEnabled = !animationEnabled;
  elements.animationToggleButton.textContent = animationEnabled ? "Pause motion" : "Play motion";
  elements.animationToggleButton.setAttribute("aria-pressed", String(animationEnabled));
  setStatus(animationEnabled ? "MOTION ENABLED" : "MOTION PAUSED");
});

elements.resetCameraButton.addEventListener("click", () => {
  animation?.resetCamera();
});

function chooseRecorderMimeType() {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return null;
  }
  return recorderMimeTypes.find((type) => MediaRecorder.isTypeSupported(type)) || null;
}

async function exportVideo(includeIntro) {
  if (exportInProgress) return;
  if (!includeIntro && animation && !animation.phaseComplete) {
    setStatus("WAIT FOR THE PORTRAIT INTRO");
    return;
  }
  if (typeof elements.canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
    setStatus("VIDEO EXPORT UNSUPPORTED");
    elements.faceNote.textContent = "This browser cannot record canvas video. Still-image download remains available.";
    elements.faceNote.hidden = false;
    return;
  }

  const mimeType = chooseRecorderMimeType();
  if (!mimeType) {
    setStatus("NO SUPPORTED VIDEO FORMAT");
    elements.faceNote.textContent = "This browser has no supported MP4 or WebM recorder. Download a still image instead.";
    elements.faceNote.hidden = false;
    return;
  }

  let recorder;
  let stream;
  let settleRecording;
  let failRecording;
  let durationTimer;
  let progressInterval;
  const previousAnimationState = animationEnabled;
  const duration = includeIntro ? 10000 : 5000;
  const startTime = performance.now();
  const label = includeIntro ? "INTRO" : "PORTRAIT";
  const lockedControls = [
    elements.uploadAnotherButton,
    elements.regenerateButton,
    elements.replayIntroButton,
    elements.downloadStillButton,
    elements.downloadAnimatedButton,
    elements.downloadIntroButton,
    elements.colorModeButton,
    elements.animationToggleButton,
    elements.resetCameraButton
  ];

  exportInProgress = true;
  animationEnabled = true;
  lockedControls.forEach((button) => { button.disabled = true; });

  try {
    if (includeIntro) {
      animation.replay();
      displayedPhase = "";
      renderFrame(performance.now());
    }

    stream = elements.canvas.captureStream(30);
    recorder = new MediaRecorder(stream, { mimeType });
    activeRecorder = recorder;
    activeStream = stream;
    recordingChunks = [];

    const recordingStopped = new Promise((resolve, reject) => {
      settleRecording = resolve;
      failRecording = reject;
    });

    recorder.addEventListener("dataavailable", (event) => {
      if (event.data && event.data.size > 0) recordingChunks.push(event.data);
    });
    recorder.addEventListener("error", (event) => {
      failRecording(event.error || new Error("The browser stopped recording unexpectedly."));
    }, { once: true });
    recorder.addEventListener("stop", () => {
      const actualType = recorder.mimeType || mimeType;
      const blob = new Blob(recordingChunks, { type: actualType });
      stream.getTracks().forEach((track) => track.stop());
      if (blob.size === 0) {
        failRecording(new Error("The recording was empty. Try exporting again."));
      } else {
        settleRecording(blob);
      }
    }, { once: true });

    recorder.start(250);
    setStatus(`RECORDING ${label} · 0%`);
    progressInterval = window.setInterval(() => {
      const percent = Math.min(99, Math.floor((performance.now() - startTime) / duration * 100));
      setStatus(`RECORDING ${label} · ${percent}%`);
    }, 400);

    const durationElapsed = new Promise((resolve) => {
      durationTimer = window.setTimeout(() => resolve(null), duration);
    });
    const firstResult = await Promise.race([
      recordingStopped.then((blob) => ({ blob })),
      durationElapsed.then(() => ({ elapsed: true }))
    ]);

    if (firstResult.blob) {
      clearTimeout(durationTimer);
    } else if (recorder.state !== "inactive") {
      recorder.stop();
    }

    const blob = firstResult.blob || await recordingStopped;
    if (performance.now() - startTime < duration * 0.9) {
      throw new Error("The video recording ended too early and was not downloaded.");
    }
    const actualType = (blob.type || mimeType).toLowerCase();
    const extension = actualType.startsWith("video/mp4") ? "mp4" : "webm";
    const filename = includeIntro
      ? `living-pixel-cinematic-intro.${extension}`
      : `living-pixel-portrait-animation.${extension}`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    setStatus(`VIDEO SAVED · ${(blob.size / 1024 / 1024).toFixed(2)} MB`);
    elements.faceNote.textContent = "Face landmarks were not detected. Your color ASCII portrait still works with centered framing.";
    elements.faceNote.hidden = Boolean(faceEffects.region);
  } catch (error) {
    setStatus("VIDEO EXPORT FAILED");
    elements.faceNote.textContent = error.message || "The browser could not export this video.";
    elements.faceNote.hidden = false;
  } finally {
    clearTimeout(durationTimer);
    clearInterval(progressInterval);
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        stream?.getTracks().forEach((track) => track.stop());
      }
    } else {
      stream?.getTracks().forEach((track) => track.stop());
    }
    activeRecorder = null;
    activeStream = null;
    recordingChunks = [];
    animationEnabled = previousAnimationState;
    exportInProgress = false;
    lockedControls.forEach((button) => { button.disabled = false; });
    elements.downloadAnimatedButton.disabled = !animation?.phaseComplete;
  }
}

elements.downloadAnimatedButton.addEventListener("click", () => exportVideo(false));
elements.downloadIntroButton.addEventListener("click", () => exportVideo(true));

window.addEventListener("beforeunload", () => {
  if (activeRecorder && activeRecorder.state !== "inactive") activeRecorder.stop();
  activeStream?.getTracks().forEach((track) => track.stop());
  if (previewUrl) URL.revokeObjectURL(previewUrl);
});
