import { handleUploadPicture } from "../_bm-creator.js";

export async function onRequestPost(context) {
  return handleUploadPicture(context.request);
}
