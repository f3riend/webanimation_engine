/**
 * Opt-in `uploadModel` that embeds the uploaded model in the record itself, as a data URL:
 *
 *   mount({ …, uploadModel: fileToModelDataUrl })
 *
 * The JSON then needs no server for the model, but grows by about 4/3 of the model's size (an 8 MB model
 * adds ~11 MB to the stored JSON). Kept outside the editor chunk so that importing it stays cheap.
 */
export function fileToModelDataUrl(file: File): Promise<string> {
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
  const mime = ext === "obj" ? "model/obj" : ext === "gltf" ? "model/gltf+json" : "model/gltf-binary";
  if (!ext || !["glb", "gltf", "obj"].includes(ext))
    return Promise.reject(new Error(`unsupported file: ${file.name}`));
  const blob = new Blob([file], { type: mime });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(`${reader.result}#name=${encodeURIComponent(file.name)}`)
        : reject(new Error("read failed"));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}
