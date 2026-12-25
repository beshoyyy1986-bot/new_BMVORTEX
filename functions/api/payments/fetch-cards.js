import { handleFetchCards } from "../_payments.js";

export async function onRequestPost(context) {
  return handleFetchCards(context.request);
}
