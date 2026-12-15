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
import { IpoApplication } from '../applications/application.model.js';

export class AllotmentCheck extends Model<
  InferAttributes<AllotmentCheck>,
  InferCreationAttributes<AllotmentCheck>
> {
  declare id: CreationOptional<number>;
  declare applicationId: ForeignKey<number>;
  declare panNumber: string;
  declare applicantName: CreationOptional<string | null>;
  declare applicationNumber: CreationOptional<string | null>;
  declare sharesApplied: CreationOptional<number>;
  declare sharesAllotted: CreationOptional<number>;
  declare status: string; // 'ALLOTTED' | 'NOT_ALLOTTED' | 'NOT_APPLIED' | 'NOT_FOUND' | 'NOT_AVAILABLE'
  declare source: CreationOptional<string>;
  declare checkedAt: CreationOptional<Date>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare application?: NonAttribute<IpoApplication>;
}

AllotmentCheck.init(
  {
    id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      autoIncrementIdentity: true,
      primaryKey: true,
    },
    applicationId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      unique: true,
      field: 'application_id',
      references: {
        model: 'ipo_applications',
        key: 'id',
      },
      onDelete: 'CASCADE',
    },
    panNumber: {
      type: DataTypes.STRING(10),
      allowNull: false,
      field: 'pan_number',
    },
    applicantName: {
      type: DataTypes.STRING(150),
      allowNull: true,
      field: 'applicant_name',
    },
    applicationNumber: {
      type: DataTypes.STRING(50),
      allowNull: true,
      field: 'application_number',
    },
    sharesApplied: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'shares_applied',
    },
    sharesAllotted: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'shares_allotted',
    },
    status: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    source: {
      type: DataTypes.STRING(50),
      allowNull: false,
      defaultValue: 'REGISTRAR',
    },
    checkedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
      field: 'checked_at',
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
    tableName: 'allotment_checks',
    timestamps: true,
    underscored: true,
  },
);

AllotmentCheck.belongsTo(IpoApplication, {
  as: 'application',
  foreignKey: 'application_id',
});

IpoApplication.hasOne(AllotmentCheck, {
  as: 'allotmentCheck',
  foreignKey: 'application_id',
});
