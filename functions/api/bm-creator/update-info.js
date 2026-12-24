import { handleUpdateInfo } from "../_bm-creator.js";

export async function onRequestPost(context) {
  return handleUpdateInfo(context.request);
}
