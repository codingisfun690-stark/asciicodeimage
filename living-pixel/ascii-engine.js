export class AsciiEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.grid = null;
    this.colorGroups = [];
    this.monochromeGroups = [];
    this.fontSize = 10;
    this.lineHeight = 10;
    this.offsetX = 0;
    this.offsetY = 0;
    this.scale = 1;
  }

  resize() {
    if (!this.context) throw new Error("Canvas rendering is unavailable.");
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    this.context.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.width = rect.width;
    this.height = rect.height;
    if (this.grid) this.calculateGeometry();
  }

  setGrid(grid) {
    this.grid = grid;
    this.colorGroups = this.createColorGroups(grid.colorStyles, grid.characters);
    this.monochromeGroups = this.createColorGroups(grid.monochromeStyles, grid.characters);
    this.calculateGeometry();
  }

  createColorGroups(styles, characters) {
    const groupsByStyle = new Map();
    for (let index = 0; index < characters.length; index++) {
      if (characters[index] === " ") continue;
      const style = styles[index];
      let group = groupsByStyle.get(style);
      if (!group) {
        group = { style, indices: [] };
        groupsByStyle.set(style, group);
      }
      group.indices.push(index);
    }
    return Array.from(groupsByStyle.values());
  }

  calculateGeometry() {
    const availableWidth = this.width * 0.9;
    const availableHeight = this.height * 0.9;
    this.context.font = `100px "SFMono-Regular", Consolas, monospace`;
    const characterWidthRatio = this.context.measureText("M").width / 100;
    const lineHeightRatio = 1.05;
    this.fontSize = Math.max(1, Math.min(
      availableWidth / (this.grid.columns * characterWidthRatio),
      availableHeight / (this.grid.rows * lineHeightRatio)
    ));
    this.characterWidth = this.fontSize * characterWidthRatio;
    this.lineHeight = this.fontSize * 1.05;
    this.offsetX = (this.width - this.grid.columns * this.characterWidth) * 0.5;
    const actualHeight = this.grid.rows * this.lineHeight;
    this.offsetY = (this.height - actualHeight) * 0.5;
  }

  clear(background = "#050505") {
    this.context.save();
    this.context.setTransform(1, 0, 0, 1, 0, 0);
    this.context.fillStyle = background;
    this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.context.restore();
  }

  mapGridToScreen(column, row) {
    return {
      x: this.offsetX + column * this.characterWidth,
      y: this.offsetY + row * this.lineHeight
    };
  }

  draw(camera, transform, revealProgress = 1, formation = null, monochrome = false) {
    if (!this.grid) return;
    const backgroundLevel = formation?.cinematic
      ? Math.round(formation.backgroundLevel)
      : null;
    const background = backgroundLevel === null
      ? "#050505"
      : `rgb(${backgroundLevel},${backgroundLevel},${backgroundLevel})`;
    this.clear(background);
    const ctx = this.context;
    ctx.save();
    ctx.translate(this.width * 0.5, this.height * 0.5);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-this.width * 0.5 - camera.x, -this.height * 0.5 - camera.y);

    ctx.font = `${this.fontSize}px "SFMono-Regular", Consolas, monospace`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    const revealY = revealProgress * this.grid.rows;
    const colorGroups = monochrome ? this.monochromeGroups : this.colorGroups;
    let currentScale = 1;
    for (let groupIndex = 0; groupIndex < colorGroups.length; groupIndex++) {
      const group = colorGroups[groupIndex];
      ctx.fillStyle = group.style;
      ctx.shadowColor = group.style;
      ctx.shadowBlur = formation?.glow > 0
        ? this.fontSize * 0.7 * formation.glow
        : 0;
      for (let cellIndex = 0; cellIndex < group.indices.length; cellIndex++) {
        const index = group.indices[cellIndex];
        const row = Math.floor(index / this.grid.columns);
        if (row > revealY) continue;
        const character = this.grid.characters[index];
        const column = index - row * this.grid.columns;
        const formationAlpha = formation ? formation.alpha[index] : 1;
        if (formationAlpha <= 0.005) continue;
        const rowAlpha = row > revealY - 2 ? Math.min(1, revealY - row) : 1;
        const baseX = this.offsetX + column * this.characterWidth;
        const baseY = this.offsetY + row * this.lineHeight;
        const x = formation ? formation.x[index] : baseX + (transform.dx[index] || 0);
        const y = formation ? formation.y[index] : baseY + (transform.dy[index] || 0);
        const shimmer = transform.shimmer[index] || 0;
        const pulse = formation ? formation.pulse : 1;
        let alpha = rowAlpha * formationAlpha * pulse * (0.88 + shimmer * 0.12);
        if (formation?.sweepStrength > 0) {
          const sweep = Math.max(
            0,
            1 - Math.abs(baseX - formation.sweepX) / (this.width * 0.14)
          );
          alpha = Math.min(1, alpha * (1 + sweep * formation.sweepStrength));
        }
        ctx.globalAlpha = Math.min(1, alpha);
        const scale = formation && formation.scaling
          ? Math.round(formation.scale[index] * 10) / 10
          : 1;
        if (scale !== currentScale) {
          ctx.font = `${this.fontSize * scale}px "SFMono-Regular", Consolas, monospace`;
          currentScale = scale;
        }
        ctx.fillText(character, x, y);
      }
    }
    ctx.restore();
  }

  downloadStill(statusCallback) {
    try {
      this.canvas.toBlob((blob) => {
        if (!blob) {
          statusCallback("Still download could not be created.");
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "living-pixel-still.png";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, "image/png");
    } catch {
      statusCallback("This browser cannot download canvas images.");
    }
  }
}
