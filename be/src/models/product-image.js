const { DataTypes, Model } = require("sequelize");

// One picture of a product (ITEMS_DFA section 6). The file itself is on disk, named after
// storageKey; shared/images/image-urls.js builds its URLs. Position 0 is the cover.
module.exports = (sequelize) => {
  class ProductImage extends Model {
    static associate({ Product }) {
      ProductImage.belongsTo(Product, { foreignKey: "productId", as: "product" });
    }
  }

  ProductImage.init(
    {
      id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
      productId: { type: DataTypes.BIGINT, allowNull: false },
      position: { type: DataTypes.SMALLINT, allowNull: false, validate: { min: 0, max: 4 } },
      storageKey: { type: DataTypes.UUID, allowNull: false },
      // Of the full-size variant.
      width: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
      height: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
      bytes: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
    },
    {
      sequelize,
      modelName: "ProductImage",
      tableName: "product_images",
      underscored: true,
      // Pictures are replaced, never edited, so there's no updated_at.
      updatedAt: false,
    },
  );

  return ProductImage;
};
