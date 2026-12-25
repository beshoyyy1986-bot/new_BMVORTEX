import { handleMetaSessionResolve } from "../_bm-creator.js";

export async function onRequestPost(context) {
  return handleMetaSessionResolve(context.request);
}
