// Payment Tools API for Cloudflare Pages Functions.
// Mirrors artifacts/api-server/src/routes/legacy/payments.js: proxies
// Facebook GraphQL calls using a BM Capture extension snapshot (preferred)
// or, for back-compat, raw cookies via the HTTP-regex session in _bm-creator.js.

import {
  extractBusinessId,
  fbJson,
  jsonResponse,
  fail,
  errorMessage,
  readJsonBody,
  resolveAuth,
} from "./_bm-creator.js";

const FB_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

// Normalize account/business inputs — accepts a link, "act_" form, or bare ID.
const normAcc = (v) => {
  if (v == null || v === "") return v;
  const match = String(v).match(/\d{6,}/);
  return match ? match[0] : v;
};
const normBiz = (v) => (v ? (extractBusinessId(v) || v) : v);

function extractCards(obj, cards = [], depth = 0) {
  if (depth > 25 || !obj || typeof obj !== "object") return cards;
  if (Array.isArray(obj)) {
    obj.forEach((i) => extractCards(i, cards, depth + 1));
    return cards;
  }
  const isCard =
    obj.last_four_digits || obj.card_association || obj.card_brand ||
    (obj.credential_type && String(obj.credential_type).includes("CARD"));
  if (isCard) {
    const cid = obj.credential_id || obj.id || obj.payment_method_id;
    if (cid && !cards.find((c) => c.id === cid)) {
      let n = obj.card_association_name
        ? `${obj.card_association_name} •••• ${obj.last_four_digits}`
        : obj.card_brand
          ? `${obj.card_brand} •••• ${obj.last_four_digits}`
          : `Card •••• ${obj.last_four_digits}`;
      if (obj.expiry_month && obj.expiry_year) n += ` (${obj.expiry_month}/${obj.expiry_year})`;
      if (obj.is_expired) n += " [منتهية]";
      cards.push({ id: cid, name: n, icon: "💳", isPrimary: obj.is_primary || false });
    }
  }
  if (obj.__typename === "StoredBalance" || obj.credential_type === "ADS_STORED_BALANCE") {
    const cid = obj.id;
    if (cid && !cards.find((c) => c.id === cid)) {
      let n = "رصيد مخزن";
      if (obj.balance_amount) n += ` (${obj.balance_amount.amount_with_offset} ${obj.balance_amount.currency})`;
      cards.push({ id: cid, name: n, icon: "💰", isPrimary: false });
    }
  }
  if (obj.__typename === "PayPalBillingAgreement" || obj.credential_type === "PAYPAL") {
    const cid = obj.id || obj.credential_id;
    if (cid && !cards.find((c) => c.id === cid))
      cards.push({ id: cid, name: "PayPal" + (obj.email ? ` - ${obj.email}` : ""), icon: "🅿️", isPrimary: false });
  }
  if (obj.__typename === "BankAccount" || obj.credential_type === "BANK_ACCOUNT") {
    const cid = obj.id || obj.credential_id;
    if (cid && !cards.find((c) => c.id === cid))
      cards.push({ id: cid, name: "حساب بنكي" + (obj.last_four_digits ? ` •••• ${obj.last_four_digits}` : ""), icon: "🏦", isPrimary: false });
  }
  for (const k in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, k)) extractCards(obj[k], cards, depth + 1);
  }
  return cards;
}

async function postGraphql(auth, cookieStr, path, formBody) {
  const apiRes = await fetch(`${auth.origin}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      cookie: cookieStr,
      "User-Agent": FB_UA,
    },
    body: formBody,
  });
  return fbJson(apiRes);
}

function graphqlError(json, text, status) {
  if (!json || typeof json !== "object") {
    return fail(`Unexpected response from Facebook (HTTP ${status}) — not JSON`, 200, {
      detail: String(text || "").slice(0, 200),
    });
  }
  if (json.errors) return fail(json.errors[0]?.message || "GraphQL Error");
  return null;
}

// ── POST /api/payments/fetch-cards ─────────────────────────────────────────
export async function handleFetchCards(request) {
  try {
    const body = await readJsonBody(request);
    const account_id = normAcc(body?.account_id);
    if (!body?.snapshot && !body?.cookies) return fail("No cookies/snapshot provided");
    if (!account_id) return fail("account_id مطلوب (رابط أو رقم الحساب الإعلاني)");

    const checked = await resolveAuth(body);
    if (checked.error) return fail(checked.error);
    const { cookieStr, auth } = checked;

    const formBody = new URLSearchParams({
      fb_api_req_friendly_name: "BillingHubPaymentSettingsPaymentMethodsListQuery",
      doc_id: "27256525040665408",
      variables: JSON.stringify({ paymentAccountID: account_id, assetID: account_id }),
      fb_dtsg: auth.dtsg,
      __user: auth.userId,
      av: auth.userId,
      server_timestamps: "true",
    }).toString();

    const { json, text } = await postGraphql(auth, cookieStr, "/api/graphql/", formBody);
    const err = graphqlError(json, text, 200);
    if (err) return err;

    return jsonResponse({ ok: true, cards: extractCards(json), userId: auth.userId });
  } catch (error) {
    return fail(errorMessage(error), error.status || 200);
  }
}

// ── POST /api/payments/remove-card ─────────────────────────────────────────
export async function handleRemoveCard(request) {
  try {
    const body = await readJsonBody(request);
    const account_id = normAcc(body?.account_id);
    const biz_id = normBiz(body?.biz_id);
    const card_id = body?.card_id;
    if (!body?.snapshot && !body?.cookies) return fail("No cookies/snapshot provided");
    if (!account_id || !card_id) return fail("account_id + card_id مطلوبين");

    const checked = await resolveAuth(body);
    if (checked.error) return fail(checked.error);
    const { cookieStr, auth } = checked;

    const uuid = crypto.randomUUID();
    const flowId = `upl_${Math.floor(Date.now() / 1000)}_${uuid}`;
    const vars = {
      input: {
        payment_account_id: account_id,
        payment_method_id: card_id,
        upl_logging_data: {
          billing_notification_id: "", context: "billingremovepm", entry_point: "BILLING_HUB",
          external_flow_id: flowId, target_name: "useBillingRemovePMMutation",
          user_session_id: flowId, business_id: biz_id || auth.bizId || "",
          wizard_config_name: "REMOVE_PM", wizard_name: "REMOVE_PM",
          wizard_screen_name: "remove_pm_state_display",
          wizard_session_id: `upl_wizard_${Date.now()}_${uuid}`,
        },
        actor_id: auth.userId,
        client_mutation_id: Math.floor(Math.random() * 100).toString(),
      },
    };

    const formBody = new URLSearchParams({
      fb_api_req_friendly_name: "useBillingRemovePMMutation",
      doc_id: "9195168280589012",
      variables: JSON.stringify(vars),
      fb_dtsg: auth.dtsg,
      __user: auth.userId,
      av: auth.userId,
      server_timestamps: "true",
    }).toString();

    const { json, text } = await postGraphql(auth, cookieStr, "/api/graphql/", formBody);
    const err = graphqlError(json, text, 200);
    if (err) return err;
    return jsonResponse({ ok: true });
  } catch (error) {
    return fail(errorMessage(error), error.status || 200);
  }
}

// ── POST /api/payments/add-funds ───────────────────────────────────────────
export async function handleAddFunds(request) {
  try {
    const body = await readJsonBody(request);
    const account_id = normAcc(body?.account_id);
    const { card_id, amount } = body || {};
    if (!body?.snapshot && !body?.cookies) return fail("No cookies/snapshot provided");
    if (!account_id || !card_id || !amount) return fail("account_id + card_id + amount مطلوبين");

    const checked = await resolveAuth(body);
    if (checked.error) return fail(checked.error);
    const { cookieStr, auth } = checked;

    const vars = {
      input: {
        billable_account_payment_legacy_account_id: account_id,
        credential_id: card_id,
        payment_amount: { amount: String(amount), currency: "USD" },
        payment_credential_type: "CC",
        actor_id: auth.userId,
        client_mutation_id: `fund_${Date.now()}`,
        upl_logging_data: {
          context: "billingaddfunds", credential_id: card_id, credential_type: "CREDIT_CARD",
          target_name: "BillingAddFundsStateMutation", entry_point: "BILLING_HUB",
          wizard_name: "ADD_FUNDS", wizard_config_name: "ADD_FUNDS",
          wizard_screen_name: "add_funds_state_decision",
          wizard_session_id: `upl_wizard_${Date.now()}_${crypto.randomUUID()}`,
          wizard_state_name: "review_payment_state_display",
        },
        platform_trust_token: "",
        client_info: { screen_width: 1600, screen_height: 900, color_depth: "24", java_enabled: false },
      },
    };

    const formBody = new URLSearchParams({
      fb_dtsg: auth.dtsg,
      doc_id: "8656399561129626",
      variables: JSON.stringify(vars),
      __user: auth.userId,
      av: auth.userId,
      server_timestamps: "true",
    }).toString();

    const { json, text } = await postGraphql(auth, cookieStr, "/api/graphql/", formBody);
    const err = graphqlError(json, text, 200);
    if (err) return err;

    const result = json?.data?.billable_account_prepay_add_funds?.result;
    if (result === "COMPLETED") return jsonResponse({ ok: true, result });
    return fail(`فشلت العملية: ${result || JSON.stringify(json?.data).slice(0, 200)}`);
  } catch (error) {
    return fail(errorMessage(error), error.status || 200);
  }
}

// ── POST /api/payments/set-primary ─────────────────────────────────────────
export async function handleSetPrimary(request) {
  try {
    const body = await readJsonBody(request);
    const account_id = normAcc(body?.account_id);
    const card_id = body?.card_id;
    if (!body?.snapshot && !body?.cookies) return fail("No cookies/snapshot provided");
    if (!account_id || !card_id) return fail("account_id + card_id مطلوبين");

    const checked = await resolveAuth(body);
    if (checked.error) return fail(checked.error);
    const { cookieStr, auth } = checked;

    const uuid = crypto.randomUUID();
    const flowId = `upl_${Math.floor(Date.now() / 1000)}_${uuid}`;
    const vars = {
      input: {
        billable_account_payment_legacy_account_id: account_id,
        primary_funding_id: card_id,
        upl_logging_data: {
          billing_notification_id: "", context: "billingaddpm", credential_id: card_id,
          entry_point: "ads_manager", external_flow_id: flowId,
          target_name: "BillingMakePrimaryStateMutation", user_session_id: flowId,
          wizard_config_name: "MAKE_PRIMARY", wizard_name: "MAKE_PRIMARY",
          wizard_screen_name: "make_primary_display_state_display",
          wizard_session_id: `upl_wizard_${Date.now()}_${uuid}`,
        },
        actor_id: auth.userId,
        client_mutation_id: Math.floor(Math.random() * 100).toString(),
      },
    };

    const formBody = new URLSearchParams({
      fb_api_req_friendly_name: "BillingMakePrimaryStateMutation",
      doc_id: "24268156329457050",
      variables: JSON.stringify(vars),
      fb_dtsg: auth.dtsg,
      __user: auth.userId,
      av: auth.userId,
      server_timestamps: "true",
    }).toString();

    const { json, text } = await postGraphql(auth, cookieStr, "/api/graphql/", formBody);
    const err = graphqlError(json, text, 200);
    if (err) return err;
    return jsonResponse({ ok: true });
  } catch (error) {
    return fail(errorMessage(error), error.status || 200);
  }
}

// ── POST /api/payments/switch-old ──────────────────────────────────────────
export async function handleSwitchOld(request) {
  try {
    const body = await readJsonBody(request);
    const biz_id = normBiz(body?.biz_id);
    if (!body?.snapshot && !body?.cookies) return fail("No cookies/snapshot provided");

    const checked = await resolveAuth(body);
    if (checked.error) return fail(checked.error);
    const { cookieStr, auth } = checked;

    const bmId = biz_id || auth.bizId;
    if (!bmId) return fail("Business ID مطلوب — اختاره من القائمة");

    const formBody = new URLSearchParams({
      av: auth.userId, __user: auth.userId, __a: "1", __comet_req: "11",
      fb_dtsg: auth.dtsg, __jssesw: "1",
      fb_api_caller_class: "RelayModern",
      fb_api_req_friendly_name: "BizKitSetBMCOptinStatusMutation",
      variables: JSON.stringify({ input: { client_mutation_id: "4", actor_id: auth.userId, bmc_optin_status: "OPT_OUT" } }),
      server_timestamps: "true",
      doc_id: "8398852550167223",
    }).toString();

    const { json, text } = await postGraphql(
      auth, cookieStr,
      "/api/graphql/?_callFlowletID=10709&_triggerFlowletID=10704",
      formBody,
    );
    const err = graphqlError(json, text, 200);
    if (err) return err;
    return jsonResponse({
      ok: true,
      biz_id: bmId,
      redirect: `https://business.facebook.com/settings/?business_id=${bmId}&enable_redirection=0`,
    });
  } catch (error) {
    return fail(errorMessage(error), error.status || 200);
  }
}
