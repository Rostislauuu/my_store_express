// customer < staff < admin. fe/src/api/auth.ts uses the same ranking.
const ROLE_RANK = { customer: 0, staff: 1, admin: 2 };
const ROLES = Object.keys(ROLE_RANK);

const hasRole = (user, minimum) =>
  Boolean(user) && (ROLE_RANK[user.role] ?? -1) >= ROLE_RANK[minimum];

module.exports = { ROLES, ROLE_RANK, hasRole };
