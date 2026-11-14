// The only shape a user leaves the API in. id is bigint in Postgres and a string
// from pg; converting here, in one place, keeps "42" and 42 from ever being compared.
function toPublicUser(user) {
  return {
    id: Number(user.id),
    email: user.email,
    name: user.name,
    role: user.role,
    emailVerified: Boolean(user.emailVerifiedAt),
    createdAt: user.createdAt,
  };
}

const toAdminUser = (user) => ({ ...toPublicUser(user), lastLoginAt: user.lastLoginAt ?? null });

module.exports = { toPublicUser, toAdminUser };
