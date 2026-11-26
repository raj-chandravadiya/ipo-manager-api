export interface CheckPanAllotmentDto {
  ipoId: number;
  pan: string;
}

export interface AllotmentCheckResponse {
  ipoId: number;
  ipoName: string;
  pan: string;
  registrar: string | null;
  isAllotmentDeclared: boolean;
  status: 'ALLOTTED' | 'NOT_ALLOTTED' | 'NOT_FOUND' | 'NOT_DECLARED';
  sharesApplied: number;
  sharesAllotted: number;
  applicantName?: string | null;
  applicationNumber?: string | null;
  dpidClientId?: string | null;
  source: 'DATABASE_CACHE' | 'DATABASE_APPLICATION' | 'REGISTRAR';
  checkedAt: string;
  message?: string;
}

export interface IpoDeclarationResult {
  ipoId: number;
  companyName: string;
  registrar: string | null;
  isAllotmentDeclared: boolean;
  allotmentDeclaredAt: string | null;
  checkedAt: string;
  message: string;
}
