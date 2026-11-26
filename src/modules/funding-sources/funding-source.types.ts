export type FundingSourceTypeCode = 'EXISTING_INVESTOR' | 'OTHER_INVESTOR';
export type FundingMethodCode = 'UPI' | 'NETBANKING';

export interface CreateFundingSourceDto {
  sourceTypeCode: FundingSourceTypeCode;
  dematAccountId?: number;
  investorName?: string;
  mobileNumber?: string | null;
  bankCode: string;
  fundingMethodCode: FundingMethodCode;
  upiId?: string;
  accountLastFour?: string;
}

export interface UpdateFundingSourceDto {
  bankCode?: string;
  fundingMethodCode?: FundingMethodCode;
  upiId?: string;
  accountLastFour?: string;
  investorName?: string;
  mobileNumber?: string | null;
  dematAccountId?: number;
}

export interface FundingSourceFilterOptions {
  sourceType?: string;
  bank?: string;
  fundingMethod?: string;
}
