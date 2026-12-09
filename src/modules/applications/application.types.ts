export type ApplicationTypeCode = 'NORMAL' | 'THIRD_PARTY';
export type ApplicationCategoryCode = 'RETAIL' | 'SHNI' | 'BHNI' | 'SHAREHOLDER';
export type ApplicationStatusCode = 'PENDING' | 'ALLOTMENT' | 'LISTED' | 'SETTLED' | 'CLOSED';
export type AllotmentStatusCode = 'ALLOTMENT' | 'ALLOTTED' | 'PARTIALLY_ALLOTTED' | 'NOT_ALLOTTED';
export type SettlementStatusCode = 'NOT_REQUIRED' | 'PENDING' | 'SETTLED';

export interface CreateApplicationDto {
  ipoId: number;
  dematAccountId: number;
  fundingSourceId: number;
  applicationTypeCode: ApplicationTypeCode;
  categoryCode: ApplicationCategoryCode;
  lotsApplied: number;
  commissionRate?: number;
  panNumber?: string | null;
}

export interface BulkCreateApplicationItemDto {
  dematAccountId: number;
  fundingSourceId?: number;
  lotsApplied?: number;
  categoryCode?: ApplicationCategoryCode;
  commissionRate?: number;
  panNumber?: string | null;
}

export interface FormInitData {
  dematAccounts: Array<{
    id: number;
    holderName: string;
    panNumber: string | null;
    holderType?: {
      id?: number;
      code: string;
      displayName: string;
    };
  }>;
  fundingSources: Array<{
    id: number;
    displayLabel: string;
    investorName: string;
    dematAccountId: number | null;
    bank?: {
      code: string;
      displayName: string;
    };
    fundingMethod?: {
      code: string;
      displayName: string;
    };
  }>;
  categories: Array<{
    id: number;
    code: string;
    displayName: string;
  }>;
  ipos?: any[];
}

export interface BulkCreateApplicationDto {
  ipoId: number;
  fundingSourceId: number;
  applicationTypeCode?: ApplicationTypeCode;
  defaultCategoryCode?: ApplicationCategoryCode;
  defaultLotsApplied?: number;
  defaultCommissionRate?: number;
  applications: BulkCreateApplicationItemDto[];
}

export interface UpdateApplicationDto {
  lotsApplied?: number;
  categoryCode?: ApplicationCategoryCode;
  commissionRate?: number;
  fundingSourceId?: number;
}

export interface ApplicationFilterOptions {
  ipoId?: number;
  status?: string;
  applicationType?: string;
  category?: string;
  dematAccountId?: number;
  fundingSourceId?: number;
  page?: number;
  limit?: number;
}

export interface RecordAllotmentDto {
  statusCode?: AllotmentStatusCode;
  sharesAllotted?: number;
}

export interface BatchAllotmentItemDto {
  applicationId: number;
  statusCode?: AllotmentStatusCode;
  sharesAllotted?: number;
}

export interface BatchAllotmentDto {
  ipoId: number;
  items: BatchAllotmentItemDto[];
}

export interface RecordRefundDto {
  refundAmount?: number;
}

export interface RecordSaleDto {
  salePrice: number;
  saleDate: string;
}

export interface UpdateSettlementDto {
  settlementStatusCode: SettlementStatusCode;
}

export interface ApplicationFinancials {
  sharesApplied: number;
  sharesAllotted: number;
  minPrice: number;
  maxPrice: number;
  salePrice: number | null;
  saleDate: string | null;
  appliedAmount: number;
  allottedAmount: number;
  refundAmount: number;
  refundStatus?: string;
  grossRevenue: number;
  grossProfit: number;
  commissionRate: number;
  commissionAmount: number;
  netProfit: number;
  roiPercentage: number;
  settlementStatus: string;
}
