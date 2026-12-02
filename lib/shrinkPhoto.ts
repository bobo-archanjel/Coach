// FitPilot — zmenšenie veľkej fotky v prehliadači pred nahraním (zdieľané: verejná stránka, fotka pozvánky). Len klient.

/** Zmenší veľkú fotku v prehliadači (max. 1600 px, JPEG) — telefónna fotka má niekoľko MB, server berie ≤ 1 MB. */
export async function shrinkPhoto(file: File): Promise<File> {
  if (file.size <= 700_000 || !/^image\/(png|jpeg|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.82));
    return blob && blob.size < file.size ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}
