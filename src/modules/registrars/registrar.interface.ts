import type { AllotmentQueryResult, DeclaredIpoOption, RegistrarType } from './registrar.types.js';

export interface IRegistrarProvider {
  readonly registrarType: RegistrarType;

  /**
   * Fetches the declared IPOs currently available on the registrar portal.
   */
  fetchDeclaredIpos(): Promise<DeclaredIpoOption[]>;

  /**
   * Checks whether the allotment for the specified IPO is declared on the registrar portal.
   */
  isAllotmentDeclared(
    ipoNameSearch: string,
  ): Promise<{ isDeclared: boolean; matchedIpo?: DeclaredIpoOption }>;

  /**
   * Queries allotment status for a given PAN and IPO on the registrar portal.
   */
  checkAllotmentByPan(ipoNameSearch: string, pan: string): Promise<AllotmentQueryResult>;
}
