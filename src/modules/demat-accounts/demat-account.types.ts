export interface CreateDematAccountDto {
  holderTypeCode: 'OWN' | 'FAMILY_FRIEND' | 'THIRD_PARTY';
  holderName?: string;
  panNumber?: string;
  mobileNumber?: string;
}

export interface UpdateDematAccountDto {
  holderTypeCode?: 'FAMILY_FRIEND' | 'THIRD_PARTY';
  holderName?: string;
  panNumber?: string | null;
  mobileNumber?: string;
}

export interface DematFilterOptions {
  holderType?: string;
}
