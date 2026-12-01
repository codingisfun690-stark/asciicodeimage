export class ImageProcessor {
  constructor() {
    this.ramp = " .,:;irsXA253hMHGS#9B&@";
  }

  async decode(file) {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type)) {
      throw new Error("Please choose a JPG, JPEG, PNG, or WEBP image.");
    }
    if (file.size > 35 * 1024 * 1024) {
      throw new Error("This image is larger than 35 MB. Choose a smaller photograph.");
    }

    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.decoding = "async";
      image.src = url;
      await image.decode();
      if (!image.naturalWidth || !image.naturalHeight) {
        throw new Error("The image has no readable dimensions.");
      }
      URL.revokeObjectURL(url);
      return { image, url };
    } catch (error) {
      URL.revokeObjectURL(url);
      throw new Error("This image could not be decoded. Try another photograph.");
    }
  }

  createAscii(image, maxColumns = 220) {
    const maxPixels = 700 * 700;
    const sourceAspect = image.naturalWidth / image.naturalHeight;
    let scale = Math.min(1, 700 / Math.max(image.naturalWidth, image.naturalHeight));
    const areaScale = Math.sqrt(maxPixels / (image.naturalWidth * image.naturalHeight));
    scale = Math.min(scale, areaScale);

    const width = Math.max(64, Math.round(image.naturalWidth * scale));
    const height = Math.max(64, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Canvas rendering is unavailable in this browser.");

    context.fillStyle = "#000";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);

    let columns = Math.min(maxColumns, Math.max(72, Math.round(width / 3)));
    let rows = Math.max(24, Math.round(columns / sourceAspect * 0.57));
    const hardwareConcurrency = navigator.hardwareConcurrency || 4;
    const deviceMemory = navigator.deviceMemory || (hardwareConcurrency > 4 ? 8 : 4);
    const maxCells = hardwareConcurrency <= 4 || deviceMemory <= 4 ? 6000 : 9000;
    if (columns * rows > maxCells) {
      columns = Math.max(1, Math.min(
        columns,
        Math.floor(Math.sqrt(maxCells * sourceAspect / 0.57))
      ));
      rows = Math.max(1, Math.round(columns / sourceAspect * 0.57));
      while (columns > 1 && columns * rows > maxCells) {
        columns--;
        rows = Math.max(1, Math.round(columns / sourceAspect * 0.57));
      }
      if (columns * rows > maxCells) rows = maxCells;
    }
    const sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = columns;
    sampleCanvas.height = rows;
    const sampleContext = sampleCanvas.getContext("2d", { willReadFrequently: true });
    sampleContext.fillStyle = "#000";
    sampleContext.fillRect(0, 0, columns, rows);
    sampleContext.drawImage(canvas, 0, 0, columns, rows);
    let pixels;
    try {
      pixels = sampleContext.getImageData(0, 0, columns, rows).data;
    } catch {
      throw new Error("Pixel processing was blocked by the browser.");
    }

    const characterBrightness = new Float32Array(columns * rows);
    const colorStyles = new Array(columns * rows);
    const monochromeStyles = new Array(columns * rows);
    const histogram = new Uint32Array(256);
    for (let i = 0; i < characterBrightness.length; i++) {
      const offset = i * 4;
      const red = pixels[offset];
      const green = pixels[offset + 1];
      const blue = pixels[offset + 2];
      const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      const tone = Math.max(luminance, Math.max(red, green, blue) * 0.82);
      characterBrightness[i] = tone;
      histogram[Math.round(tone)]++;
      const colorRed = Math.round(red / 8) * 8;
      const colorGreen = Math.round(green / 8) * 8;
      const colorBlue = Math.round(blue / 8) * 8;
      colorStyles[i] = `rgb(${colorRed},${colorGreen},${colorBlue})`;
    }
    const percentile = (fraction) => {
      const target = characterBrightness.length * fraction;
      let total = 0;
      for (let i = 0; i < histogram.length; i++) {
        total += histogram[i];
        if (total >= target) return i;
      }
      return 255;
    };
    const blackPoint = percentile(0.015);
    const whitePoint = Math.max(blackPoint + 1, percentile(0.985));
    const mappedBrightness = new Float32Array(characterBrightness.length);

    for (let i = 0; i < characterBrightness.length; i++) {
      const normalized = Math.max(0, Math.min(1, (characterBrightness[i] - blackPoint) / (whitePoint - blackPoint)));
      const value = Math.pow(normalized, 0.82) * 255;
      mappedBrightness[i] = value;
      const gray = Math.round(value / 8) * 8;
      monochromeStyles[i] = `rgb(${gray},${gray},${gray})`;
    }

    const characters = new Array(characterBrightness.length);
    const rampSteps = this.ramp.length - 1;
    for (let row = 0; row < rows; row++) {
      const leftToRight = row % 2 === 0;
      const start = leftToRight ? 0 : columns - 1;
      const end = leftToRight ? columns : -1;
      const step = leftToRight ? 1 : -1;

      for (let column = start; column !== end; column += step) {
        const index = row * columns + column;
        const value = Math.max(0, Math.min(255, mappedBrightness[index]));
        const rampIndex = Math.round((value / 255) * rampSteps);
        const quantized = (rampIndex / rampSteps) * 255;
        const error = value - quantized;
        characters[index] = this.ramp[rampIndex];

        const forward = column + step;
        const downBack = column - step;
        if (forward >= 0 && forward < columns) mappedBrightness[index + step] += error * (7 / 16);
        if (row + 1 < rows) {
          if (downBack >= 0 && downBack < columns) mappedBrightness[index + columns - step] += error * (3 / 16);
          mappedBrightness[index + columns] += error * (5 / 16);
          if (forward >= 0 && forward < columns) mappedBrightness[index + columns + step] += error * (1 / 16);
        }
      }
    }

    const importance = new Float32Array(characterBrightness.length);
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const index = row * columns + column;
        const left = characterBrightness[row * columns + Math.max(0, column - 1)];
        const right = characterBrightness[row * columns + Math.min(columns - 1, column + 1)];
        const up = characterBrightness[Math.max(0, row - 1) * columns + column];
        const down = characterBrightness[Math.min(rows - 1, row + 1) * columns + column];
        importance[index] = Math.min(1, (Math.abs(right - left) + Math.abs(down - up)) / 300);
      }
    }

    canvas.width = canvas.height = 1;
    sampleCanvas.width = sampleCanvas.height = 1;
    return {
      columns,
      rows,
      characters,
      colorStyles,
      monochromeStyles,
      characterBrightness,
      importance,
      sourceAspect,
      originalWidth: image.naturalWidth,
      originalHeight: image.naturalHeight
    };
  }
}
