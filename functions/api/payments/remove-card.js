import { handleRemoveCard } from "../_payments.js";

export async function onRequestPost(context) {
  return handleRemoveCard(context.request);
}
