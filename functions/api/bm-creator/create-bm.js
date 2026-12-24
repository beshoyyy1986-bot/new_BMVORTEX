import { handleCreateBm } from "../_bm-creator.js";

export async function onRequestPost(context) {
  return handleCreateBm(context.request);
}
