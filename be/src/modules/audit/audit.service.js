const { AuditEvent } = require("../../models");
const { requestMeta } = require("../../shared/request-meta");

// AUTH_DFA section 6. A varchar column, validated here, so a new type needs no migration.
const AUDIT_TYPES = new Set([
  "registered",
  "login_succeeded",
  "login_failed",
  "refresh_reuse_detected",
  "logout",
  "password_changed",
  "password_reset_requested",
  "password_reset",
  "email_verified",
  "email_change_requested",
  "email_changed",
  "account_deleted",
  "role_changed",
  // ITEMS_DFA. The subject isn't a user, so subjectId is null and the product is in metadata.
  "product_created",
  // CRON_DFA. Set by the pick-top-item job: no actor, the product ids in metadata.
  "top_item_changed",
]);

// metadata must never hold passwords or tokens.
async function recordAudit(type, { subjectId = null, actorId = null, req, metadata = {}, transaction } = {}) {
  if (!AUDIT_TYPES.has(type)) throw new Error(`Unknown audit event type: ${type}`);
  const { ip, userAgent } = requestMeta(req);
  await AuditEvent.create(
    { type, userId: subjectId, actorUserId: actorId, ip, userAgent, metadata },
    { transaction },
  );
}

module.exports = { recordAudit };
