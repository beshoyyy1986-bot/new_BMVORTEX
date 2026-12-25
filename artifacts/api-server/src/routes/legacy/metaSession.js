/**
 * Meta Session routes — the single entry point the 5 extension-driven tools
 * (CREATE BM & AD ACC & INFO, BM META TOOL, REMOVE PAYMENT, ADD PRIMARY CC,
 * SWITCH BM TO OLD) use to turn a pasted BM Capture snapshot into a
 * ready-to-pick list of the user's own Business Managers and ad accounts.
 *
 * Flow: paste snapshot once in the UI → POST /api/meta-session/resolve →
 * frontend fills two <select> dropdowns (Business Manager / Ad Account) →
 * user picks → press execute. No manual ID typing, no raw cookies, no
 * server-side Playwright.
 */
import express from 'express';
import { sessionFromSnapshot, listBusinessesAndAccounts } from '../../utils/metaTokens.js';

const router = express.Router();

// ── POST /api/meta-session/resolve ─────────────────────────────────────────
router.post('/resolve', async (req, res) => {
  const { snapshot } = req.body || {};
  if (!snapshot) return res.json({ ok: false, reason: 'لا توجد بيانات من الإضافة — التقط البيانات من BM Capture أولاً' });

  let auth;
  try {
    auth = sessionFromSnapshot(snapshot);
  } catch (e) {
    return res.json({ ok: false, reason: e.message });
  }

  if (!auth?.accessToken) {
    return res.json({ ok: false, reason: 'السنابشوت بدون توكن صالح — افتح Business Settings وسيبها تحمّل، وجرّب تاني' });
  }

  try {
    const { businesses, adAccounts } = await listBusinessesAndAccounts(auth.accessToken);
    return res.json({
      ok: true,
      userId: auth.userId,
      userName: auth.tokenOwnerName || null,
      businesses,
      adAccounts,
    });
  } catch (e) {
    return res.json({ ok: false, reason: e.message || 'تعذر جلب الحافظات والحسابات' });
  }
});

export default router;
