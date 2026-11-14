const { toAdminUser } = require("../auth");

const adminUsersService = require("./admin-users.service");

async function list(req, res) {
  const { search, role, page, pageSize } = req.valid;
  const { users, total } = await adminUsersService.listUsers({ search, role, page, pageSize });
  res.json({ items: users.map(toAdminUser), page, pageSize, total });
}

async function changeRole(req, res) {
  const user = await adminUsersService.changeRole(req.user, req.params.id, req.valid.role, req);
  res.json({ user: toAdminUser(user) });
}

module.exports = { list, changeRole };
