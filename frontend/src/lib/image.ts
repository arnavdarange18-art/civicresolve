/** Shrinks a photo in the browser so it fits inside a Firestore document (free plan has no Storage). */
export const PHOTO_MAX_CHARS = 340_000;

export async function shrinkPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose an image file.");
  const bmp = await createImageBitmap(file);
  let side = 1024;
  for (let attempt = 0; attempt < 6; attempt++) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    for (const q of [0.78, 0.62, 0.48]) {
      const url = c.toDataURL("image/jpeg", q);
      if (url.length <= PHOTO_MAX_CHARS) return url;
    }
    side = Math.round(side * 0.75);
  }
  throw new Error("This photo is too large to attach. Try another one.");
}
