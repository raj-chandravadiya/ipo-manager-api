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
import type { IpoSubscriptionDetail } from './ipo-subscription-detail.model.js';

export class Ipo extends Model<InferAttributes<Ipo>, InferCreationAttributes<Ipo>> {
  declare id: CreationOptional<number>;
  declare companyName: string;
  declare symbol: CreationOptional<string | null>;
  declare ipoTypeId: ForeignKey<number>;
  declare statusId: ForeignKey<number>;
  declare minPrice: number;
  declare maxPrice: number;
  declare lotSize: number;
  declare issueSize: CreationOptional<number | null>;
  declare gmpPrice: CreationOptional<number>;
  declare gmpPercentage: CreationOptional<number | null>;
  declare listingPrice: CreationOptional<number | null>;
  declare listingPercentage: CreationOptional<number | null>;
  declare currentPrice: CreationOptional<number | null>;
  declare currentPercentage: CreationOptional<number | null>;
  declare currentPriceFetchedAt: CreationOptional<Date | null>;
  declare openDate: string;
  declare closeDate: string;
  declare allotmentDate: CreationOptional<string | null>;
  declare listingDate: CreationOptional<string | null>;
  declare leadManagers: CreationOptional<string | null>;
  declare registrar: CreationOptional<string | null>;
  declare registrarUrl: CreationOptional<string | null>;
  declare isAllotmentDeclared: CreationOptional<boolean>;
  declare allotmentDeclaredAt: CreationOptional<Date | null>;
  declare isManualCreation: CreationOptional<boolean>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare ipoType?: NonAttribute<LookupDetail>;
  declare status?: NonAttribute<LookupDetail>;
  declare subscriptionDetails?: NonAttribute<IpoSubscriptionDetail[]>;
}

Ipo.init(
  {
    id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      autoIncrementIdentity: true,
      primaryKey: true,
    },
    companyName: {
      type: DataTypes.STRING(255),
      allowNull: false,
      field: 'company_name',
    },
    symbol: {
      type: DataTypes.STRING(50),
      allowNull: true,
    },
    ipoTypeId: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: 'ipo_type_id',
      references: {
        model: 'lookup_details',
        key: 'id',
      },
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
    minPrice: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      field: 'min_price',
      get() {
        const val = this.getDataValue('minPrice');
        return val !== null && val !== undefined ? Number(val) : 0;
      },
    },
    maxPrice: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      field: 'max_price',
      get() {
        const val = this.getDataValue('maxPrice');
        return val !== null && val !== undefined ? Number(val) : 0;
      },
    },
    lotSize: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'lot_size',
    },
    issueSize: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: true,
      field: 'issue_size',
      get() {
        const val = this.getDataValue('issueSize');
        return val ? Number(val) : null;
      },
    },
    gmpPrice: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 0.0,
      field: 'gmp_price',
      get() {
        const val = this.getDataValue('gmpPrice');
        return val !== null && val !== undefined ? Number(val) : 0;
      },
    },
    gmpPercentage: {
      type: DataTypes.DECIMAL(8, 2),
      allowNull: true,
      field: 'gmp_percentage',
      get() {
        const val = this.getDataValue('gmpPercentage');
        return val !== null && val !== undefined ? Number(val) : null;
      },
    },
    listingPrice: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true,
      field: 'listing_price',
      get() {
        const val = this.getDataValue('listingPrice');
        return val !== null && val !== undefined ? Number(val) : null;
      },
    },
    listingPercentage: {
      type: DataTypes.DECIMAL(8, 2),
      allowNull: true,
      field: 'listing_percentage',
      get() {
        const val = this.getDataValue('listingPercentage');
        return val !== null && val !== undefined ? Number(val) : null;
      },
    },
    currentPrice: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true,
      field: 'current_price',
      get() {
        const val = this.getDataValue('currentPrice');
        return val !== null && val !== undefined ? Number(val) : null;
      },
    },
    currentPercentage: {
      type: DataTypes.DECIMAL(8, 2),
      allowNull: true,
      field: 'current_percentage',
      get() {
        const val = this.getDataValue('currentPercentage');
        return val !== null && val !== undefined ? Number(val) : null;
      },
    },
    currentPriceFetchedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'current_price_fetched_at',
    },
    openDate: {
      type: DataTypes.DATEONLY,
      allowNull: false,
      field: 'open_date',
    },
    closeDate: {
      type: DataTypes.DATEONLY,
      allowNull: false,
      field: 'close_date',
    },
    allotmentDate: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: 'allotment_date',
    },
    listingDate: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: 'listing_date',
    },
    leadManagers: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: 'lead_managers',
    },
    registrar: {
      type: DataTypes.STRING(255),
      allowNull: true,
      field: 'registrar',
    },
    registrarUrl: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: 'registrar_url',
    },
    isAllotmentDeclared: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      field: 'is_allotment_declared',
    },
    allotmentDeclaredAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'allotment_declared_at',
    },
    isManualCreation: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      field: 'is_manual_creation',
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
    tableName: 'ipos',
    timestamps: true,
    underscored: true,
  },
);

Ipo.belongsTo(LookupDetail, {
  as: 'ipoType',
  foreignKey: 'ipo_type_id',
});

Ipo.belongsTo(LookupDetail, {
  as: 'status',
  foreignKey: 'status_id',
});
