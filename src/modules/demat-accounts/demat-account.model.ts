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
import { User } from '../users/user.model.js';

export class DematAccount extends Model<
  InferAttributes<DematAccount>,
  InferCreationAttributes<DematAccount>
> {
  declare id: CreationOptional<number>;
  declare userId: ForeignKey<number>;
  declare holderTypeId: ForeignKey<number>;
  declare holderName: string;
  declare panNumber: CreationOptional<string | null>;
  declare mobileNumber: string;
  declare isActive: CreationOptional<boolean>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare user?: NonAttribute<User>;
  declare holderType?: NonAttribute<LookupDetail>;
}

DematAccount.init(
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
    holderTypeId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'holder_type_id',
      references: {
        model: 'lookup_details',
        key: 'id',
      },
    },
    holderName: {
      type: DataTypes.STRING(150),
      allowNull: false,
      field: 'holder_name',
    },
    panNumber: {
      type: DataTypes.STRING(10),
      allowNull: true,
      field: 'pan_number',
    },
    mobileNumber: {
      type: DataTypes.STRING(15),
      allowNull: false,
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
    tableName: 'demat_accounts',
    timestamps: true,
    underscored: true,
  },
);

DematAccount.belongsTo(User, {
  as: 'user',
  foreignKey: 'user_id',
});

DematAccount.belongsTo(LookupDetail, {
  as: 'holderType',
  foreignKey: 'holder_type_id',
});
