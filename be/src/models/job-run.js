const { DataTypes, Model } = require("sequelize");

const JOB_RUN_STATUSES = ["running", "succeeded", "skipped", "failed"];
const JOB_RUN_TRIGGERS = ["schedule", "manual"];

// The worker's run log (CRON_DFA section 6). Only the job runner writes it, with raw SQL so
// every time comes from the database clock; the model is for reading.
module.exports = (sequelize) => {
  class JobRun extends Model {}

  JobRun.init(
    {
      id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
      job: { type: DataTypes.STRING(64), allowNull: false },
      trigger: { type: DataTypes.STRING(16), allowNull: false, validate: { isIn: [JOB_RUN_TRIGGERS] } },
      status: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: "running",
        validate: { isIn: [JOB_RUN_STATUSES] },
      },
      startedAt: { type: DataTypes.DATE, allowNull: false },
      finishedAt: { type: DataTypes.DATE },
      durationMs: { type: DataTypes.INTEGER },
      items: { type: DataTypes.INTEGER },
      details: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      error: { type: DataTypes.STRING(2000) },
    },
    {
      sequelize,
      modelName: "JobRun",
      tableName: "job_runs",
      underscored: true,
      timestamps: false,
    },
  );

  return JobRun;
};

module.exports.JOB_RUN_STATUSES = JOB_RUN_STATUSES;
module.exports.JOB_RUN_TRIGGERS = JOB_RUN_TRIGGERS;
