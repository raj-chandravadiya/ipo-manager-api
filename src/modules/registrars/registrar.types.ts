/**
 * Types and interfaces for the Registrar Allotment Verification Subsystem
 */

export type RegistrarType = 'KFINTECH' | 'MUFG' | 'BIGSHARE' | 'OTHER';

export interface DeclaredIpoOption {
  identifier: string; // E.g. clientId, company_id, or value
  name: string;
}

export type AllotmentStatus = 'ALLOTTED' | 'NOT_ALLOTTED' | 'NOT_FOUND' | 'NOT_DECLARED' | 'ERROR';

export interface AllotmentQueryResult {
  pan: string;
  ipoName: string;
  registrarType: RegistrarType;
  status: AllotmentStatus;
  sharesApplied: number;
  sharesAllotted: number;
  applicantName?: string;
  applicationNumber?: string;
  dpidClientId?: string;
  rawMessage?: string;
}
