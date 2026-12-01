export class FaceEffects {
  constructor() {
    this.region = null;
    this.hasNativeLandmarks = false;
  }

  async detect(image) {
    this.region = null;
    this.hasNativeLandmarks = false;
    if (!("FaceDetector" in window)) return null;
    try {
      const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
      const faces = await detector.detect(image);
      if (!faces.length) return null;
      const box = faces[0].boundingBox;
      this.region = {
        x: box.x / image.naturalWidth,
        y: box.y / image.naturalHeight,
        width: box.width / image.naturalWidth,
        height: box.height / image.naturalHeight
      };
      const landmarks = faces[0].landmarks;
      if (landmarks && landmarks.length) this.hasNativeLandmarks = true;
      return this.region;
    } catch {
      return null;
    }
  }

  estimateRegionFromGrid(grid) {
    if (this.region) {
      return {
        x: this.region.x * grid.columns,
        y: this.region.y * grid.rows,
        width: this.region.width * grid.columns,
        height: this.region.height * grid.rows
      };
    }
    return {
      x: grid.columns * 0.28,
      y: grid.rows * 0.12,
      width: grid.columns * 0.44,
      height: grid.rows * 0.5
    };
  }
}
