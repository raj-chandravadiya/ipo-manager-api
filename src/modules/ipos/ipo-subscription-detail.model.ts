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
import { LookupDetail } from '../lookups/lookup-detail.model.js';
import { Ipo } from './ipo.model.js';

export class IpoSubscriptionDetail extends Model<
  InferAttributes<IpoSubscriptionDetail>,
  InferCreationAttributes<IpoSubscriptionDetail>
> {
  declare id: CreationOptional<number>;
  declare ipoId: ForeignKey<number>;
  declare subscriptionTypeId: ForeignKey<number>;
  declare categoryId: ForeignKey<number>;
  declare offeredUnits: number;
  declare appliedUnits: number;
  declare subscriptionTimes: number;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare ipo?: NonAttribute<Ipo>;
  declare subscriptionType?: NonAttribute<LookupDetail>;
  declare category?: NonAttribute<LookupDetail>;
}

IpoSubscriptionDetail.init(
  {
    id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      autoIncrementIdentity: true,
      primaryKey: true,
    },
    ipoId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'ipo_id',
      references: {
        model: 'ipos',
        key: 'id',
      },
    },
    subscriptionTypeId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'subscription_type_id',
      references: {
        model: 'lookup_details',
        key: 'id',
      },
    },
    categoryId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'category_id',
      references: {
        model: 'lookup_details',
        key: 'id',
      },
    },
    offeredUnits: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
      field: 'offered_units',
      get() {
        const val = this.getDataValue('offeredUnits');
        return val ? Number(val) : 0;
      },
    },
    appliedUnits: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
      field: 'applied_units',
      get() {
        const val = this.getDataValue('appliedUnits');
        return val ? Number(val) : 0;
      },
    },
    subscriptionTimes: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 0,
      field: 'subscription_times',
      get() {
        const val = this.getDataValue('subscriptionTimes');
        return val ? Number(val) : 0;
      },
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
    tableName: 'ipo_subscription_details',
    timestamps: true,
    underscored: true,
  },
);

// Establish Associations
Ipo.hasMany(IpoSubscriptionDetail, {
  as: 'subscriptionDetails',
  foreignKey: 'ipo_id',
  onDelete: 'CASCADE',
});

IpoSubscriptionDetail.belongsTo(Ipo, {
  as: 'ipo',
  foreignKey: 'ipo_id',
});

IpoSubscriptionDetail.belongsTo(LookupDetail, {
  as: 'subscriptionType',
  foreignKey: 'subscription_type_id',
});

IpoSubscriptionDetail.belongsTo(LookupDetail, {
  as: 'category',
  foreignKey: 'category_id',
});
