const { Op } = require("sequelize");

const { User, sequelize } = require("../../models");
const { conflict, notFound } = require("../../shared/app-error");
const { recordAudit } = require("../audit");

// Escapes LIKE wildcards so a search for "50%" means the characters, not a pattern.
const escapeLike = (value) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

async function listUsers({ search, role, page, pageSize }) {
  const where = {};
  if (role) where.role = role;
  if (search) {
    const pattern = `%${escapeLike(search)}%`;
    where[Op.or] = [{ email: { [Op.iLike]: pattern } }, { name: { [Op.iLike]: pattern } }];
  }

  // Default scope: deleted accounts are excluded.
  const { rows, count } = await User.findAndCountAll({
    where,
    order: [
      ["createdAt", "DESC"],
      ["id", "DESC"],
    ],
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  return { users: rows, total: count };
}

async function changeRole(actor, targetId, role, req) {
  if (String(actor.id) === String(targetId)) {
    throw conflict("CANNOT_CHANGE_OWN_ROLE", "You can't change your own role.");
  }

  return sequelize.transaction(async (transaction) => {
    // Admin rows first, in id order, then the target: two admins demoting each other
    // at once queue up here, and the second one sees that only one admin is left.
    const admins = await User.lockActiveAdmins(transaction);
    const target = await User.findByPk(targetId, { lock: transaction.LOCK.UPDATE, transaction });
    if (!target) throw notFound("User not found.");
    if (target.role === role) return target;

    if (target.role === "admin" && admins.length <= 1) {
      throw conflict("LAST_ADMIN", "The store needs at least one admin. Make someone else an admin first.");
    }

    const from = target.role;
    await target.update({ role }, { transaction });
    await recordAudit("role_changed", {
      subjectId: target.id,
      actorId: actor.id,
      req,
      metadata: { from, to: role },
      transaction,
    });
    return target;
  });
}

module.exports = { listUsers, changeRole };
