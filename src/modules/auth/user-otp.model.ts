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
import { User } from '../users/user.model.js';

export type OtpPurpose = 'EMAIL_VERIFICATION' | 'FORGOT_PASSWORD';

export class UserOtp extends Model<InferAttributes<UserOtp>, InferCreationAttributes<UserOtp>> {
  declare id: CreationOptional<number>;
  declare userId: ForeignKey<number>;
  declare purpose: OtpPurpose;
  declare otpCode: string;
  declare expiresAt: Date;
  declare attempts: CreationOptional<number>;
  declare maxAttempts: CreationOptional<number>;
  declare consumedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare user?: NonAttribute<User>;
}

UserOtp.init(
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
      onDelete: 'CASCADE',
    },
    purpose: {
      type: DataTypes.STRING(50),
      allowNull: false,
      defaultValue: 'EMAIL_VERIFICATION',
    },
    otpCode: {
      type: DataTypes.STRING(10),
      allowNull: false,
      field: 'otp_code',
    },
    expiresAt: {
      type: DataTypes.DATE,
      allowNull: false,
      field: 'expires_at',
    },
    attempts: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    maxAttempts: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 5,
      field: 'max_attempts',
    },
    consumedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'consumed_at',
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
    tableName: 'user_otps',
    timestamps: true,
    underscored: true,
    indexes: [
      {
        name: 'idx_user_otps_user_purpose',
        fields: ['user_id', 'purpose'],
      },
    ],
  },
);

UserOtp.belongsTo(User, {
  as: 'user',
  foreignKey: 'user_id',
});
