import {
  DEFAULT_EXPORT_PADDING,
  DEFAULT_IMAGE_SCALE,
  exportBounds,
  exportRaster,
  exportToSvg,
  type DrawingCanvasSnapshot,
} from "./drawingState";

/**
 * Browser-only: rasterize the visible ink to a PNG, tightly cropped, scaled by
 * `imageScale` and capped at 2000 × 2000. Throws (keeping the drawing) when there
 * is nothing to export or the browser cannot render it.
 */
export async function rasterizeDrawing(
  state: DrawingCanvasSnapshot,
  imageScale = DEFAULT_IMAGE_SCALE
): Promise<{ base64: string; width: number; height: number }> {
  const svg = exportToSvg(state);
  const bounds = exportBounds(state.width, state.height, state.strokes, DEFAULT_EXPORT_PADDING);
  if (!svg || !bounds)
    throw new Error("There is no visible ink to send. Your drawing has been kept.");
  const pixelRatio = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const { width, height } = exportRaster(bounds, pixelRatio, imageScale);

  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser could not export the drawing. It has been kept.");
  context.drawImage(image, 0, 0, width, height);
  return { base64: canvas.toDataURL("image/png"), width, height };
}
