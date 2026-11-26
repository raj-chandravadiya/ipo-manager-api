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
import { DematAccount } from '../demat-accounts/demat-account.model.js';
import { FundingSource } from '../funding-sources/funding-source.model.js';
import { Ipo } from '../ipos/ipo.model.js';
import { LookupDetail } from '../lookups/lookup-detail.model.js';
import { User } from '../users/user.model.js';

export class IpoApplication extends Model<
  InferAttributes<IpoApplication>,
  InferCreationAttributes<IpoApplication>
> {
  declare id: CreationOptional<number>;
  declare userId: ForeignKey<number>;
  declare ipoId: ForeignKey<number>;
  declare dematAccountId: ForeignKey<number>;
  declare fundingSourceId: ForeignKey<number>;
  declare applicationTypeId: ForeignKey<number>;
  declare categoryId: ForeignKey<number>;
  declare lotsApplied: number;
  declare sharesApplied: number;
  declare appliedAmount: number;
  declare commissionRate: CreationOptional<number>;
  declare panNumber: CreationOptional<string | null>;
  declare statusId: ForeignKey<number>;
  declare sharesAllotted: CreationOptional<number>;
  declare allottedAmount: CreationOptional<number>;
  declare refundAmount: CreationOptional<number>;
  declare salePrice: CreationOptional<number | null>;
  declare saleDate: CreationOptional<string | null>;
  declare settlementStatusId: ForeignKey<number>;
  declare closedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare user?: NonAttribute<User>;
  declare ipo?: NonAttribute<Ipo>;
  declare dematAccount?: NonAttribute<DematAccount>;
  declare fundingSource?: NonAttribute<FundingSource>;
  declare applicationType?: NonAttribute<LookupDetail>;
  declare category?: NonAttribute<LookupDetail>;
  declare status?: NonAttribute<LookupDetail>;
  declare settlementStatus?: NonAttribute<LookupDetail>;
}

IpoApplication.init(
  {
    id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      autoIncrementIdentity: true,
      primaryKey: true,
    },
    userId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'user_id',
      references: {
        model: 'users',
        key: 'id',
      },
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
    dematAccountId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'demat_account_id',
      references: {
        model: 'demat_accounts',
        key: 'id',
      },
    },
    fundingSourceId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'funding_source_id',
      references: {
        model: 'funding_sources',
        key: 'id',
      },
    },
    applicationTypeId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'application_type_id',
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
    lotsApplied: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
      field: 'lots_applied',
    },
    sharesApplied: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'shares_applied',
    },
    appliedAmount: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      field: 'applied_amount',
      get() {
        const val = this.getDataValue('appliedAmount');
        return val === null ? 0 : Number(val);
      },
    },
    commissionRate: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 0.0,
      field: 'commission_rate',
      get() {
        const val = this.getDataValue('commissionRate');
        return val === null ? 0 : Number(val);
      },
    },
    panNumber: {
      type: DataTypes.STRING(10),
      allowNull: true,
      field: 'pan_number',
    },
    statusId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'status_id',
      references: {
        model: 'lookup_details',
        key: 'id',
      },
    },
    sharesAllotted: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'shares_allotted',
    },
    allottedAmount: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0.0,
      field: 'allotted_amount',
      get() {
        const val = this.getDataValue('allottedAmount');
        return val === null ? 0 : Number(val);
      },
    },
    refundAmount: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0.0,
      field: 'refund_amount',
      get() {
        const val = this.getDataValue('refundAmount');
        return val === null ? 0 : Number(val);
      },
    },
    salePrice: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true,
      field: 'sale_price',
      get() {
        const val = this.getDataValue('salePrice');
        return val === null ? null : Number(val);
      },
    },
    saleDate: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: 'sale_date',
    },
    settlementStatusId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'settlement_status_id',
      references: {
        model: 'lookup_details',
        key: 'id',
      },
    },
    closedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'closed_at',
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
    tableName: 'ipo_applications',
    timestamps: true,
    underscored: true,
  },
);

IpoApplication.belongsTo(User, {
  as: 'user',
  foreignKey: 'user_id',
});

IpoApplication.belongsTo(Ipo, {
  as: 'ipo',
  foreignKey: 'ipo_id',
});

IpoApplication.belongsTo(DematAccount, {
  as: 'dematAccount',
  foreignKey: 'demat_account_id',
});

IpoApplication.belongsTo(FundingSource, {
  as: 'fundingSource',
  foreignKey: 'funding_source_id',
});

IpoApplication.belongsTo(LookupDetail, {
  as: 'applicationType',
  foreignKey: 'application_type_id',
});

IpoApplication.belongsTo(LookupDetail, {
  as: 'category',
  foreignKey: 'category_id',
});

IpoApplication.belongsTo(LookupDetail, {
  as: 'status',
  foreignKey: 'status_id',
});

IpoApplication.belongsTo(LookupDetail, {
  as: 'settlementStatus',
  foreignKey: 'settlement_status_id',
});
