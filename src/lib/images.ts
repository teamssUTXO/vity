import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { Plugin } from "@tiptap/pm/state";
import { Mapping } from "@tiptap/pm/transform";
import { Extension, type Editor } from "@tiptap/react";

/** Longest side kept, in pixels; a bigger image is scaled down to it. */
export const MAX_SIDE = 2000;
/** An image within MAX_SIDE and at most this heavy is kept as it came. */
export const KEEP_BYTES = 300 * 1024;
const QUALITY = 0.82;

export type ImageKind = "png" | "jpeg" | "webp" | "gif";
export type ImageSize = { kind: ImageKind; width: number; height: number };

/** The format and pixel size an image file gives in its first bytes; null for any other file. */
export function imageSize(b: Uint8Array): ImageSize | null {
  const at = (i: number) => b[i] ?? 0;
  const be16 = (i: number) => (at(i) << 8) | at(i + 1);
  const be32 = (i: number) => be16(i) * 0x10000 + be16(i + 2);
  const le16 = (i: number) => at(i) | (at(i + 1) << 8);
  const le24 = (i: number) => le16(i) | (at(i + 2) << 16);
  const ascii = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (be32(0) === 0x89504e47) return { kind: "png", width: be32(16), height: be32(20) };
  if (ascii(0, 4) === "GIF8") return { kind: "gif", width: le16(6), height: le16(8) };
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const chunk = ascii(12, 4);
    if (chunk === "VP8X") return { kind: "webp", width: le24(24) + 1, height: le24(27) + 1 };
    if (chunk === "VP8 ") return { kind: "webp", width: le16(26) & 0x3fff, height: le16(28) & 0x3fff };
    if (chunk === "VP8L") {
      const bits = le16(21) + le16(23) * 0x10000;
      return { kind: "webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    return null;
  }
  if (be16(0) !== 0xffd8) return null;
  // JPEG: segment after segment, up to the frame header (SOF0 to SOF15, but DHT, JPG and DAC).
  for (let i = 2; i + 9 < b.length; ) {
    if (at(i) !== 0xff) return null;
    const marker = at(i + 1);
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { kind: "jpeg", height: be16(i + 5), width: be16(i + 7) };
    i += 2 + be16(i + 2);
  }
  return null;
}

/** How an image is stored: as it came, or encoded again to WebP, scaled down on its longest side. */
export type ImagePlan = { keep: true } | { keep: false; resizeWidth?: number; resizeHeight?: number };

export function imagePlan(size: ImageSize | null, bytes: number): ImagePlan {
  // A GIF may move: kept whatever its size.
  if (size?.kind === "gif") return { keep: true };
  if (!size) return { keep: false };
  const long = Math.max(size.width, size.height);
  if (long <= MAX_SIDE) return bytes <= KEEP_BYTES ? { keep: true } : { keep: false };
  // One side only: the other follows, so a photo turned by its EXIF data is never squashed.
  return size.width >= size.height ? { keep: false, resizeWidth: MAX_SIDE } : { keep: false, resizeHeight: MAX_SIDE };
}

/** Decodes (scaled down on the way when the plan says so) and encodes to WebP. */
export async function encodeWebp(file: Blob, plan: Extract<ImagePlan, { keep: false }>): Promise<Blob> {
  const { keep: _, ...resize } = plan;
  let bitmap = await createImageBitmap(file, { ...resize, resizeQuality: "high" });
  // A format read only by the browser: its size is known once decoded.
  if (!resize.resizeWidth && !resize.resizeHeight && Math.max(bitmap.width, bitmap.height) > MAX_SIDE) {
    const wide = bitmap.width >= bitmap.height;
    const scaled = await createImageBitmap(bitmap, { [wide ? "resizeWidth" : "resizeHeight"]: MAX_SIDE, resizeQuality: "high" });
    bitmap.close();
    bitmap = scaled;
  }
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas.convertToBlob({ type: "image/webp", quality: QUALITY });
}

/** The bytes to store for an image file: as it came when that is light enough, else WebP. */
export async function imageBytes(file: Blob): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const size = imageSize(bytes);
  const plan = imagePlan(size, bytes.length);
  if (plan.keep) return bytes;
  const webp = await encodeWebp(file, plan);
  // Not scaled and no lighter for it: the original is better.
  const scaled = plan.resizeWidth || plan.resizeHeight || !size;
  return scaled || webp.size < bytes.length ? new Uint8Array(await webp.arrayBuffer()) : bytes;
}

/** Stores an image in vity's images folder; returns how a note links to it, `images/<hash>.<ext>`. */
export const saveImage = async (file: Blob) => invoke<string>("image_save", await imageBytes(file));

/** Where the page loads a note's image from: `images/…` from vity's images folder. */
export function imageUrl(src: string) {
  return src.startsWith("images/") && isTauri() ? convertFileSrc(src.slice("images/".length), "vity-image") : src;
}

/** The image files among those pasted or dropped. */
export const imageFiles = (files: FileList | null | undefined) => [...(files ?? [])].filter((f) => f.type.startsWith("image/"));

/**
 * Stores the files and puts them in the note, each on its own line, where they were
 * pasted or dropped (`at`), even if the note changed meanwhile: typing goes on as they load.
 */
export function insertImages(editor: Editor, files: File[], at: number, failed: (e: unknown) => void) {
  const mapping = new Mapping();
  const track = ({ transaction }: { transaction: { mapping: Mapping; docChanged: boolean } }) => {
    if (transaction.docChanged) mapping.appendMapping(transaction.mapping);
  };
  editor.on("transaction", track);
  Promise.all(files.map(saveImage))
    .then((srcs) => {
      if (editor.isDestroyed) return;
      const lines = srcs.map((src, i) => ({
        type: "paragraph",
        content: [{ type: "image", attrs: { src, alt: files[i].name.replace(/\.[^.]*$/, "") } }],
      }));
      // The caret moves past them only if it was left where they go.
      editor.commands.insertContentAt(mapping.map(at, -1), lines, { updateSelection: mapping.maps.length === 0 });
    }, failed)
    .finally(() => editor.off("transaction", track));
}

/** Images pasted or dropped into the note go in as files of vity's folder. */
export const ImageDrop = Extension.create<{ failed: (e: unknown) => void }>({
  name: "imageDrop",
  addOptions: () => ({ failed: () => {} }),
  addProseMirrorPlugins() {
    const { editor, options } = this;
    return [
      new Plugin({
        props: {
          handlePaste: (view, event) => {
            const files = imageFiles(event.clipboardData?.files);
            // Text copied from Word or a page often comes with a picture of itself: the text wins.
            if (!files.length || event.clipboardData?.types.includes("text/plain")) return false;
            insertImages(editor, files, view.state.selection.from, options.failed);
            return true;
          },
          handleDrop: (view, event, _slice, moved) => {
            const files = imageFiles(event.dataTransfer?.files);
            if (moved || !files.length) return false;
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from;
            insertImages(editor, files, at, options.failed);
            return true;
          },
        },
      }),
    ];
  },
});
