import { handleAddFunds } from "../_payments.js";

export async function onRequestPost(context) {
  return handleAddFunds(context.request);
}
