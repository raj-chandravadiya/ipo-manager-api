import {
  type CreationOptional,
  DataTypes,
  type ForeignKey,
  type InferAttributes,
  type InferCreationAttributes,
  Model,
  type NonAttribute,
} from 'sequelize';
import { sequelize } from '../../config/database.js';
import { Lookup } from './lookup.model.js';

export class LookupDetail extends Model<
  InferAttributes<LookupDetail>,
  InferCreationAttributes<LookupDetail>
> {
  declare id: CreationOptional<number>;
  declare lookupId: ForeignKey<number>;
  declare code: string;
  declare displayName: string;
  declare sortOrder: CreationOptional<number>;
  declare isActive: CreationOptional<boolean>;
  declare metadata: CreationOptional<Record<string, unknown> | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare lookup?: NonAttribute<Lookup>;
}

LookupDetail.init(
  {
    id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      autoIncrementIdentity: true,
      primaryKey: true,
    },
    lookupId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'lookup_id',
      references: {
        model: 'lookups',
        key: 'id',
      },
    },
    code: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    displayName: {
      type: DataTypes.STRING(100),
      allowNull: false,
      field: 'display_name',
    },
    sortOrder: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'sort_order',
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      field: 'is_active',
    },
    metadata: {
      type: DataTypes.JSONB,
      allowNull: true,
    },
    createdAt: {
      type: DataTypes.DATE,
      field: 'created_at',
    },
    updatedAt: {
      type: DataTypes.DATE,
      field: 'updated_at',
    },
  },
  {
    sequelize,
    tableName: 'lookup_details',
    timestamps: true,
    underscored: true,
  },
);

Lookup.hasMany(LookupDetail, {
  as: 'details',
  foreignKey: 'lookup_id',
  onDelete: 'CASCADE',
});

LookupDetail.belongsTo(Lookup, {
  as: 'lookup',
  foreignKey: 'lookup_id',
});
