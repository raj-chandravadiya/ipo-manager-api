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
import { LookupDetail } from '../lookups/lookup-detail.model.js';
import { User } from '../users/user.model.js';

export class FundingSource extends Model<
  InferAttributes<FundingSource>,
  InferCreationAttributes<FundingSource>
> {
  declare id: CreationOptional<number>;
  declare userId: ForeignKey<number>;
  declare sourceTypeId: ForeignKey<number>;
  declare dematAccountId: ForeignKey<number | null>;
  declare investorName: string;
  declare bankId: ForeignKey<number>;
  declare fundingMethodId: ForeignKey<number>;
  declare upiId: CreationOptional<string | null>;
  declare accountLastFour: CreationOptional<string | null>;
  declare displayLabel: string;
  declare mobileNumber: CreationOptional<string | null>;
  declare isActive: CreationOptional<boolean>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare user?: NonAttribute<User>;
  declare sourceType?: NonAttribute<LookupDetail>;
  declare dematAccount?: NonAttribute<DematAccount | null>;
  declare bank?: NonAttribute<LookupDetail>;
  declare fundingMethod?: NonAttribute<LookupDetail>;
}

FundingSource.init(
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
    sourceTypeId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'source_type_id',
      references: {
        model: 'lookup_details',
        key: 'id',
      },
    },
    dematAccountId: {
      type: DataTypes.BIGINT,
      allowNull: true,
      field: 'demat_account_id',
      references: {
        model: 'demat_accounts',
        key: 'id',
      },
    },
    investorName: {
      type: DataTypes.STRING(150),
      allowNull: false,
      field: 'investor_name',
    },
    bankId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'bank_id',
      references: {
        model: 'lookup_details',
        key: 'id',
      },
    },
    fundingMethodId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'funding_method_id',
      references: {
        model: 'lookup_details',
        key: 'id',
      },
    },
    upiId: {
      type: DataTypes.STRING(100),
      allowNull: true,
      field: 'upi_id',
    },
    accountLastFour: {
      type: DataTypes.STRING(4),
      allowNull: true,
      field: 'account_last_four',
    },
    displayLabel: {
      type: DataTypes.STRING(200),
      allowNull: false,
      field: 'display_label',
    },
    mobileNumber: {
      type: DataTypes.STRING(15),
      allowNull: true,
      field: 'mobile_number',
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      field: 'is_active',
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
    tableName: 'funding_sources',
    timestamps: true,
    underscored: true,
  },
);

FundingSource.belongsTo(User, {
  as: 'user',
  foreignKey: 'user_id',
});

FundingSource.belongsTo(LookupDetail, {
  as: 'sourceType',
  foreignKey: 'source_type_id',
});

FundingSource.belongsTo(DematAccount, {
  as: 'dematAccount',
  foreignKey: 'demat_account_id',
});

FundingSource.belongsTo(LookupDetail, {
  as: 'bank',
  foreignKey: 'bank_id',
});

FundingSource.belongsTo(LookupDetail, {
  as: 'fundingMethod',
  foreignKey: 'funding_method_id',
});
