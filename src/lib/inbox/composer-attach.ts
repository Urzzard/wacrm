// [Salesland] Helpers for attaching files to the composer by pasting
// (Ctrl+V) or by dragging and dropping, instead of only via the attach menu.

export type AttachKind = "image" | "video" | "document";

/** The same comma-separated MIME lists the composer's file pickers accept. */
export type AcceptMap = Record<AttachKind, string>;

const KIND_ORDER: AttachKind[] = ["image", "video", "document"];

/** Which composer kind a file belongs to, or null if no picker accepts it. */
export function classifyFile(
  file: Pick<File, "type">,
  accept: AcceptMap,
): AttachKind | null {
  const type = file.type.toLowerCase();
  if (!type) return null;
  for (const kind of KIND_ORDER) {
    if (accept[kind].split(",").map((s) => s.trim()).includes(type)) return kind;
  }
  return null;
}

/** First file carried by a paste or drop, or null if it only carries text. */
export function firstFile(data: DataTransfer | null): File | null {
  if (!data) return null;
  if (data.files && data.files.length > 0) return data.files[0];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === "file") {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return null;
}

/** True while dragging something that includes files (not just text). */
export function dragHasFiles(data: DataTransfer | null): boolean {
  return !!data && Array.from(data.types ?? []).includes("Files");
}

const EXT_BY_TYPE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

function pad(n: number): string {
  return n.toString().padStart(2, "0");
}

/** "captura-20261202-153045.png": a readable name for a pasted screenshot. */
export function screenshotName(type: string, now: Date): string {
  const ext = EXT_BY_TYPE[type] ?? "png";
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `captura-${stamp}.${ext}`;
}

/**
 * Clipboard images arrive with a generic name ("image.png") or none.
 * Give them a timestamped one so they're recognisable in the chat.
 */
export function namePastedFile(file: File, now: Date): File {
  if (file.name && file.name !== "image.png" && file.name !== "blob") return file;
  return new File([file], screenshotName(file.type, now), {
    type: file.type,
    lastModified: now.getTime(),
  });
}

/** Scale factor so the image's longest side is at most `maxSide`. */
export function fitScale(width: number, height: number, maxSide: number): number {
  const longest = Math.max(width, height);
  return longest > maxSide ? maxSide / longest : 1;
}

/**
 * Browser only. Re-encode an image as JPEG until it fits under `maxBytes`,
 * lowering quality and then size. Screenshots of big monitors as PNG often
 * pass WhatsApp's 5 MB image cap. Returns null if it still doesn't fit.
 */
export async function shrinkImageToJpeg(
  file: File,
  maxBytes: number,
): Promise<File | null> {
  const bitmap = await createImageBitmap(file);
  try {
    const attempts: Array<{ maxSide: number; quality: number }> = [
      { maxSide: 4096, quality: 0.9 },
      { maxSide: 4096, quality: 0.8 },
      { maxSide: 2560, quality: 0.8 },
      { maxSide: 1920, quality: 0.75 },
    ];
    for (const { maxSide, quality } of attempts) {
      const scale = fitScale(bitmap.width, bitmap.height, maxSide);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      // JPEG has no transparency: paint white behind it instead of black.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality),
      );
      if (blob && blob.size <= maxBytes) {
        const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
        return new File([blob], name, { type: "image/jpeg" });
      }
    }
    return null;
  } finally {
    bitmap.close();
  }
}
