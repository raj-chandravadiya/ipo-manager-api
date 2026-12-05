import type { IRegistrarProvider } from '../registrar.interface.js';
import type { AllotmentQueryResult, DeclaredIpoOption, RegistrarType } from '../registrar.types.js';
import {
  DeclaredIposCache,
  extractNetworkErrorMessage,
  fetchWithRetry,
} from './provider-http.util.js';

export class KFintechProvider implements IRegistrarProvider {
  readonly registrarType: RegistrarType = 'KFINTECH';
  private readonly portalUrl: string;
  private readonly queryEndpoint: string;
  private readonly declaredCache = new DeclaredIposCache();

  constructor(
    portalUrl = 'https://ipostatus.kfintech.com/',
    queryEndpoint = 'https://0uz601ms56.execute-api.ap-south-1.amazonaws.com/prod/api/query?type=pan',
  ) {
    this.portalUrl = portalUrl;
    this.queryEndpoint = queryEndpoint;
  }

  async fetchDeclaredIpos(): Promise<DeclaredIpoOption[]> {
    return this.declaredCache.getOrLoad(async () => {
      const homeRes = await fetchWithRetry(this.portalUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        },
      });

      if (!homeRes.ok) {
        throw new Error(`Failed to fetch KFintech portal: HTTP ${homeRes.status}`);
      }

      const html = await homeRes.text();
      const scriptMatch =
        html.match(/src="(\.\/static\/js\/main\.[a-f0-9]+\.js)"/i) ||
        html.match(/src="([^"]+main\.[a-f0-9]+\.js)"/i);

      if (!scriptMatch || !scriptMatch[1]) {
        throw new Error('Could not discover main React script bundle in KFintech portal');
      }

      const jsUrl = new URL(scriptMatch[1], this.portalUrl).toString();
      const jsRes = await fetchWithRetry(jsUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        },
      });
      const js = await jsRes.text();

      const match = js.match(/JSON\.parse\('(\[\{.*?\}\])'\)/);
      if (!match || !match[1]) {
        throw new Error('Could not extract active IPO list from KFintech script bundle');
      }

      const rawList = JSON.parse(match[1]) as Array<{ clientId: string; name: string }>;
      return rawList.map((item) => ({
        identifier: item.clientId,
        name: item.name,
      }));
    });
  }

  async isAllotmentDeclared(
    ipoNameSearch: string,
  ): Promise<{ isDeclared: boolean; matchedIpo?: DeclaredIpoOption }> {
    const ipos = await this.fetchDeclaredIpos();
    const target = this.cleanName(ipoNameSearch);

    const matched = ipos.find((i) => {
      const current = this.cleanName(i.name);
      return current.includes(target) || target.includes(current);
    });

    return {
      isDeclared: Boolean(matched),
      matchedIpo: matched,
    };
  }

  async checkAllotmentByPan(ipoNameSearch: string, pan: string): Promise<AllotmentQueryResult> {
    const cleanPan = pan.trim().toUpperCase();
    let matchedIpo: DeclaredIpoOption | undefined;

    try {
      const declaration = await this.isAllotmentDeclared(ipoNameSearch);
      matchedIpo = declaration.matchedIpo;

      if (!declaration.isDeclared || !matchedIpo) {
        return {
          pan: cleanPan,
          ipoName: ipoNameSearch,
          registrarType: this.registrarType,
          status: 'NOT_DECLARED',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: `Allotment for "${ipoNameSearch}" has not been announced on KFintech portal yet.`,
        };
      }

      const response = await fetchWithRetry(this.queryEndpoint, {
        method: 'GET',
        headers: {
          reqparam: cleanPan,
          client_id: matchedIpo.identifier,
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Origin: 'https://ipostatus.kfintech.com',
          Referer: 'https://ipostatus.kfintech.com/',
          Accept: 'application/json, text/plain, */*',
        },
      });

      if (response.status === 404) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'NOT_FOUND',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: 'Record not found for the provided PAN with KFintech.',
        };
      }

      if (!response.ok) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'ERROR',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: `KFintech query failed: HTTP ${response.status}`,
        };
      }

      const body = (await response.json()) as {
        data?: Array<{
          All_Shares?: string;
          App_Shares?: string;
          Appln_No?: string;
          DP_CLID?: string;
          Name?: string;
          Pan_No?: string;
        }>;
      };

      const records = body.data || [];
      if (records.length === 0) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'NOT_FOUND',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: 'No allotment records matched the provided PAN.',
        };
      }

      let totalSharesApplied = 0;
      let totalSharesAllotted = 0;
      let applicantName: string | undefined;
      let dpidClientId: string | undefined;
      const appNumbers: string[] = [];

      for (const rec of records) {
        const applied = Number.parseInt(rec.App_Shares || '0', 10);
        const allotted = Number.parseInt(rec.All_Shares || '0', 10);

        totalSharesApplied += Number.isNaN(applied) ? 0 : applied;
        totalSharesAllotted += Number.isNaN(allotted) ? 0 : allotted;

        if (!applicantName && rec.Name && rec.Name.trim()) {
          applicantName = rec.Name.trim();
        }

        if (!dpidClientId && rec.DP_CLID && rec.DP_CLID.trim()) {
          dpidClientId = rec.DP_CLID.trim();
        }

        const appNo = rec.Appln_No?.trim();
        if (appNo && appNo !== '0' && appNo !== '-' && !appNumbers.includes(appNo)) {
          appNumbers.push(appNo);
        }
      }

      const status = totalSharesAllotted > 0 ? 'ALLOTTED' : 'NOT_ALLOTTED';
      const applicationNumber = appNumbers.length > 0 ? appNumbers.join(', ') : undefined;

      return {
        pan: cleanPan,
        ipoName: matchedIpo.name,
        registrarType: this.registrarType,
        status,
        sharesApplied: totalSharesApplied,
        sharesAllotted: totalSharesAllotted,
        applicantName,
        applicationNumber,
        dpidClientId,
      };
    } catch (err: unknown) {
      const msg = extractNetworkErrorMessage(err);
      return {
        pan: cleanPan,
        ipoName: matchedIpo?.name || ipoNameSearch,
        registrarType: this.registrarType,
        status: 'ERROR',
        sharesApplied: 0,
        sharesAllotted: 0,
        rawMessage: msg,
      };
    }
  }

  private cleanName(name: string): string {
    return name
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .replace(/\blimited\b|\bltd\b|\bipo\b|\bsme\b|\bprivate\b|\bpvt\b/gi, '')
      .replace(/[^a-z0-9]/gi, '')
      .trim();
  }
}
