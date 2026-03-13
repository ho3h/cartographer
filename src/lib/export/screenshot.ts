/**
 * Captures the Three.js canvas as a PNG and triggers a browser download.
 * Requires `preserveDrawingBuffer: true` on the R3F Canvas gl prop.
 */
export function captureCanvas(filename?: string) {
  const canvas = document.querySelector("canvas");
  if (!canvas) {
    console.error("No canvas element found");
    return;
  }

  const dataUrl = canvas.toDataURL("image/png");
  const link = document.createElement("a");
  link.download = filename || `cartographer-${Date.now()}.png`;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
