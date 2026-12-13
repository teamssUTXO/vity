import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { Plugin } from "@tiptap/pm/state";
import { Mapping } from "@tiptap/pm/transform";
import { Extension, type Editor } from "@tiptap/react";
import { imagePlan, imageSize, type ImagePlan } from "./imageEncode";

let worker: Worker | undefined;
let asked = 0;
const waiting = new Map<number, { resolve: (b: Blob) => void; reject: (e: Error) => void }>();

/** encodeWebp in a worker: decoding a big PNG holds its thread for some 50 ms, not the page's. */
function encodeInWorker(file: Blob, plan: Extract<ImagePlan, { keep: false }>) {
  if (!worker) {
    worker = new Worker(new URL("./imageWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; blob?: Blob; error?: string }>) => {
      const p = waiting.get(data.id)!;
      waiting.delete(data.id);
      if (data.blob) p.resolve(data.blob);
      else p.reject(new Error(data.error));
    };
  }
  const id = ++asked;
  const done = new Promise<Blob>((resolve, reject) => waiting.set(id, { resolve, reject }));
  worker.postMessage({ id, file, plan });
  return done;
}

/** The bytes to store for an image file: as it came when that is light enough, else WebP. */
export async function imageBytes(file: Blob): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const size = imageSize(bytes);
  const plan = imagePlan(size, bytes.length);
  if (plan.keep) return bytes;
  const webp = await encodeInWorker(file, plan);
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
      const left = mapping.maps.length === 0 && editor.state.selection.from === at;
      editor.commands.insertContentAt(mapping.map(at, -1), lines, { updateSelection: left });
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
