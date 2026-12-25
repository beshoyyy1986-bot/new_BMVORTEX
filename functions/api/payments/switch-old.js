import { handleSwitchOld } from "../_payments.js";

export async function onRequestPost(context) {
  return handleSwitchOld(context.request);
}
