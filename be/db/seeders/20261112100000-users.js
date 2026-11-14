// One admin, one staff and two customers, all verified. Passwords come from SEED_*
// variables. bulkInsert skips model hooks, so passwords are hashed here explicitly.
const { env } = require("../../src/config/env");
const { hashPassword } = require("../../src/shared/auth/password");

const customers = ["customer1@my-store.local", "customer2@my-store.local"];

module.exports = {
  async up(queryInterface) {
    const { adminEmail, adminPassword, staffEmail, staffPassword, customerPassword } = env.seed;
    const missing = Object.entries({
      SEED_ADMIN_PASSWORD: adminPassword,
      SEED_STAFF_PASSWORD: staffPassword,
      SEED_CUSTOMER_PASSWORD: customerPassword,
    })
      .filter(([, value]) => value.length < 8)
      .map(([name]) => name);
    if (missing.length > 0) {
      throw new Error(`Set ${missing.join(", ")} in .env (8+ characters) before seeding.`);
    }

    const now = new Date();
    const user = async (email, name, role, password) => ({
      email: email.toLowerCase(),
      name,
      role,
      password_hash: await hashPassword(password),
      email_verified_at: now,
      created_at: now,
      updated_at: now,
    });

    await queryInterface.bulkInsert(
      "users",
      [
        await user(adminEmail, "Admin", "admin", adminPassword),
        await user(staffEmail, "Staff", "staff", staffPassword),
        await user(customers[0], "Ana Customer", "customer", customerPassword),
        await user(customers[1], "Ben Customer", "customer", customerPassword),
      ],
      // Re-running the seeder leaves existing users alone.
      { ignoreDuplicates: true },
    );
  },

  async down(queryInterface) {
    const emails = [env.seed.adminEmail, env.seed.staffEmail, ...customers].map((email) => email.toLowerCase());
    await queryInterface.bulkDelete("users", { email: emails });
  },
};
