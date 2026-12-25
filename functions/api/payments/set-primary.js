import { handleSetPrimary } from "../_payments.js";

export async function onRequestPost(context) {
  return handleSetPrimary(context.request);
}
