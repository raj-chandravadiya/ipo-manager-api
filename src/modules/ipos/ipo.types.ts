export interface CreateIpoDto {
  companyName: string;
  symbol?: string;
  ipoTypeCode: 'MAIN_BOARD' | 'SME';
  statusCode: 'UPCOMING' | 'OPEN' | 'CLOSED' | 'ALLOTTED' | 'LISTED';
  minPrice: number;
  maxPrice: number;
  lotSize: number;
  issueSize?: number;
  gmpPrice?: number;
  gmpPercentage?: number | null;
  listingPrice?: number | null;
  listingPercentage?: number | null;
  currentPrice?: number | null;
  currentPercentage?: number | null;
  currentPriceFetchedAt?: Date | string | null;
  openDate: string; // YYYY-MM-DD
  closeDate: string; // YYYY-MM-DD
  allotmentDate?: string;
  listingDate?: string;
  leadManagers?: string;
  registrar?: string | null;
  registrarUrl?: string | null;
  isAllotmentDeclared?: boolean;
  allotmentDeclaredAt?: Date | string | null;
  isManualCreation?: boolean;
}

export interface UpdateIpoDto {
  companyName?: string;
  symbol?: string;
  ipoTypeCode?: 'MAIN_BOARD' | 'SME';
  statusCode?: 'UPCOMING' | 'OPEN' | 'CLOSED' | 'ALLOTTED' | 'LISTED';
  minPrice?: number;
  maxPrice?: number;
  lotSize?: number;
  issueSize?: number;
  gmpPrice?: number;
  gmpPercentage?: number | null;
  listingPrice?: number | null;
  listingPercentage?: number | null;
  currentPrice?: number | null;
  currentPercentage?: number | null;
  currentPriceFetchedAt?: Date | string | null;
  openDate?: string;
  closeDate?: string;
  allotmentDate?: string;
  listingDate?: string;
  leadManagers?: string;
  registrar?: string | null;
  registrarUrl?: string | null;
  isAllotmentDeclared?: boolean;
  allotmentDeclaredAt?: Date | string | null;
}

export interface SubscriptionItemDto {
  subscriptionTypeCode: 'BY_SHARE' | 'BY_APPLICATION';
  categoryCode:
    | 'QIB'
    | 'HNI'
    | 'HNI_10_PLUS'
    | 'HNI_2_TO_10'
    | 'RETAIL'
    | 'EMPLOYEE'
    | 'SHAREHOLDER';
  offeredUnits: number;
  appliedUnits: number;
  subscriptionTimes: number;
}

export interface IpoFilterOptions {
  status?: string;
  ipoType?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface IpoListResult {
  ipos: any[];
  total: number;
  page: number;
  totalPages: number;
}

export interface SyncResult {
  discovered: number;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  durationMs?: number;
  syncedAt?: string;
  errors: Array<{ companyName: string; reason: string }>;
}
