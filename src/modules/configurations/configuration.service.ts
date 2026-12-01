import { Configuration } from './configuration.model.js';

export interface RegistrarPortalConfig {
  code: string;
  name: string;
  url: string | null;
  description?: string;
}

export class ConfigurationService {
  /**
   * Retrieves all configuration entries directly from database.
   */
  async getAll(): Promise<Configuration[]> {
    return Configuration.findAll({
      where: { isActive: true },
      order: [['referenceCode', 'ASC']],
    });
  }

  /**
   * Retrieves single configuration record by reference_code directly from database.
   */
  async getByReferenceCode(referenceCode: string): Promise<Configuration | null> {
    return Configuration.findOne({
      where: { referenceCode, isActive: true },
    });
  }

  /**
   * Retrieves raw value for a given reference_code.
   */
  async getValue(referenceCode: string): Promise<string | null> {
    const record = await this.getByReferenceCode(referenceCode);
    return record ? record.value : null;
  }

  /**
   * Retrieves parsed JSON payload for a given reference_code.
   */
  async getParsedValue<T = any>(referenceCode: string): Promise<T | null> {
    const raw = await this.getValue(referenceCode);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  /**
   * Retrieves all registrar portals stored in the configurations table.
   */
  async getRegistrarPortals(): Promise<RegistrarPortalConfig[]> {
    // 1. Try master registry list under REGISTRAR_PORTALS
    const masterList = await this.getParsedValue<RegistrarPortalConfig[]>('REGISTRAR_PORTALS');
    if (Array.isArray(masterList) && masterList.length > 0) {
      return masterList;
    }

    // 2. Fallback: Aggregate all REGISTRAR_* entries directly from database
    const records = await Configuration.findAll({
      where: { isActive: true },
      order: [['referenceCode', 'ASC']],
    });

    const list: RegistrarPortalConfig[] = [];
    for (const record of records) {
      if (record.referenceCode.startsWith('REGISTRAR_') && record.referenceCode !== 'REGISTRAR_PORTALS') {
        try {
          const parsed = JSON.parse(record.value);
          list.push({
            code: record.referenceCode,
            name: parsed.name || record.description || record.referenceCode,
            url: parsed.url || null,
            description: record.description || undefined,
          });
        } catch {
          list.push({
            code: record.referenceCode,
            name: record.description || record.referenceCode,
            url: record.value,
            description: record.description || undefined,
          });
        }
      }
    }
    return list;
  }

  /**
   * Matches a registrar name/URL/code against an already-loaded portal list.
   */
  matchRegistrarFromPortals(
    registrarNameOrCode: string | null | undefined,
    portals: RegistrarPortalConfig[],
  ): { name: string; url: string | null } | null {
    if (!registrarNameOrCode || !registrarNameOrCode.trim()) {
      return null;
    }

    const query = registrarNameOrCode.trim().toLowerCase();

    // 1. Exact match by reference code (e.g. REGISTRAR_KFINTECH or KFINTECH)
    const exactCode = portals.find(
      (p) =>
        p.code.toLowerCase() === query ||
        p.code.toLowerCase() === `registrar_${query}` ||
        p.code.toLowerCase().replace('registrar_', '') === query,
    );
    if (exactCode) {
      return { name: exactCode.name, url: exactCode.url };
    }

    // 2. Exact match by Name
    const exactName = portals.find((p) => p.name.toLowerCase() === query);
    if (exactName) {
      return { name: exactName.name, url: exactName.url };
    }

    // 3. Keyword heuristic matching against known registrar patterns
    if (
      query.includes('kfin') ||
      query.includes('kfintech') ||
      query.includes('karvy') ||
      query.includes('ipostatus.kfintech')
    ) {
      const match = portals.find((p) => p.code.includes('KFINTECH'));
      if (match) return { name: match.name, url: match.url };
    }

    if (
      query.includes('link intime') ||
      query.includes('linkintime') ||
      query.includes('mufg') ||
      query.includes('mpms.mufg')
    ) {
      const match = portals.find((p) => p.code.includes('LINK_INTIME'));
      if (match) return { name: match.name, url: match.url };
    }

    if (query.includes('bigshare') || query.includes('bigshareonline')) {
      const match = portals.find((p) => p.code.includes('BIGSHARE'));
      if (match) return { name: match.name, url: match.url };
    }

    if (query.includes('maashitla')) {
      const match = portals.find((p) => p.code.includes('MAASHITLA'));
      if (match) return { name: match.name, url: match.url };
    }

    if (query.includes('purva')) {
      const match = portals.find((p) => p.code.includes('PURVA'));
      if (match) return { name: match.name, url: match.url };
    }

    if (query.includes('cameo')) {
      const match = portals.find((p) => p.code.includes('CAMEO'));
      if (match) return { name: match.name, url: match.url };
    }

    if (query.includes('mudra')) {
      const match = portals.find((p) => p.code.includes('MUDRA'));
      if (match) return { name: match.name, url: match.url };
    }

    if (query.includes('mas serv') || query.includes('masserv')) {
      const match = portals.find((p) => p.code.includes('MAS'));
      if (match) return { name: match.name, url: match.url };
    }

    if (query.includes('skyline')) {
      const match = portals.find((p) => p.code.includes('SKYLINE'));
      if (match) return { name: match.name, url: match.url };
    }

    if (query.includes('integrated')) {
      const match = portals.find((p) => p.code.includes('INTEGRATED'));
      if (match) return { name: match.name, url: match.url };
    }

    // 4. Substring inclusion match against all registered portal names
    const partialMatch = portals.find(
      (p) => query.includes(p.name.toLowerCase()) || p.name.toLowerCase().includes(query),
    );
    if (partialMatch) {
      return { name: partialMatch.name, url: partialMatch.url };
    }

    // 5. Default fallback if not matched in configuration
    return { name: registrarNameOrCode.trim(), url: null };
  }

  /**
   * Resolves registrar portal name and portal link strictly from configurations table.
   * Matches by registrar name, keyword, or reference code.
   */
  async resolveRegistrarFromConfig(
    registrarNameOrCode?: string | null,
  ): Promise<{ name: string; url: string | null } | null> {
    if (!registrarNameOrCode || !registrarNameOrCode.trim()) {
      return null;
    }

    const portals = await this.getRegistrarPortals();
    return this.matchRegistrarFromPortals(registrarNameOrCode, portals);
  }
}

export const configurationService = new ConfigurationService();
