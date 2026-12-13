import { encodeWebp, type ImagePlan } from "./imageEncode";

onmessage = async ({ data }: MessageEvent<{ id: number; file: Blob; plan: Extract<ImagePlan, { keep: false }> }>) => {
  try {
    postMessage({ id: data.id, blob: await encodeWebp(data.file, data.plan) });
  } catch (e) {
    postMessage({ id: data.id, error: String(e) });
  }
};
