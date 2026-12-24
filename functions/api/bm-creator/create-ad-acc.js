import { handleCreateAdAcc } from "../_bm-creator.js";

export async function onRequestPost(context) {
  return handleCreateAdAcc(context.request);
}
