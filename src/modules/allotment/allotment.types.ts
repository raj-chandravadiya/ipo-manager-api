export interface CheckPanAllotmentDto {
  ipoId: number;
  pan: string;
  force?: boolean;
}

export interface CheckApplicationAllotmentDto {
  applicationNumber: string | number;
  force?: boolean;
}

export type AllotmentCheckResultStatus =
  | 'ALLOTTED'
  | 'NOT_ALLOTTED'
  | 'NOT_AVAILABLE'
  | 'NOT_APPLIED'
  | 'NOT_FOUND'
  | 'NOT_DECLARED';

export interface AllotmentCheckResponse {
  applicationId?: number | null;
  ipoId: number;
  ipoName: string;
  pan: string;
  registrar: string | null;
  registrarUrl?: string | null;
  isAllotmentDeclared: boolean;
  status: AllotmentCheckResultStatus;
  sharesApplied: number;
  sharesAllotted: number;
  applicantName?: string | null;
  applicationNumber?: string | null;
  dpidClientId?: string | null;
  source: string;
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
