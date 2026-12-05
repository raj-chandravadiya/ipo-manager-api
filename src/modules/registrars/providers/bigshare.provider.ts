import * as cheerio from 'cheerio';
import type { IRegistrarProvider } from '../registrar.interface.js';
import type { AllotmentQueryResult, DeclaredIpoOption, RegistrarType } from '../registrar.types.js';
import {
  DeclaredIposCache,
  extractNetworkErrorMessage,
  fetchWithRetry,
} from './provider-http.util.js';

export class BigshareProvider implements IRegistrarProvider {
  readonly registrarType: RegistrarType = 'BIGSHARE';
  private readonly portalUrl: string;
  private readonly queryEndpoint: string;
  private readonly declaredCache = new DeclaredIposCache();

  constructor(
    portalUrl = 'https://ipo.bigshareonline.com/IPO_Status.html',
    queryEndpoint = 'https://ipo.bigshareonline.com/Data.aspx/FetchIpodetails',
  ) {
    this.portalUrl = portalUrl;
    this.queryEndpoint = queryEndpoint;
  }

  async fetchDeclaredIpos(): Promise<DeclaredIpoOption[]> {
    return this.declaredCache.getOrLoad(async () => {
      const res = await fetchWithRetry(this.portalUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        },
      });

      if (!res.ok) {
        throw new Error(`Failed to fetch Bigshare portal: HTTP ${res.status}`);
      }

      const html = await res.text();
      const $ = cheerio.load(html);
      const options: DeclaredIpoOption[] = [];

      $('#ddlCompany option').each((_, el) => {
        const val = $(el).val()?.toString().trim();
        const text = $(el).text().trim();
        if (
          val &&
          val !== '0' &&
          val !== '-1' &&
          !val.includes('--Select') &&
          text &&
          !text.includes('--Select')
        ) {
          options.push({ identifier: val, name: text });
        }
      });

      return options;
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
          rawMessage: `Allotment for "${ipoNameSearch}" has not been announced on Bigshare portal yet.`,
        };
      }

      const response = await fetchWithRetry(this.queryEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Origin: 'https://ipo.bigshareonline.com',
          Referer: this.portalUrl,
        },
        body: JSON.stringify({
          Company: matchedIpo.identifier,
          PanNo: cleanPan,
          SelectionType: 'PN',
          Applicationno: '',
          txtcsdl: '',
          txtDPID: '',
          txtClId: '',
          ddlType: '',
          lang: '0',
        }),
      });

      if (!response.ok) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'ERROR',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: `Bigshare query failed: HTTP ${response.status}`,
        };
      }

      type BigshareItem = {
        Status?: string;
        Message?: string;
        APPLIED?: string;
        ALLOTED?: string;
        Name?: string;
        APPLICATION_NO?: string;
        DPID?: string;
      };

      const json = (await response.json()) as {
        d?: BigshareItem | BigshareItem[];
      };

      const d = json.d;
      if (!d) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'NOT_FOUND',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: 'Record not found with Bigshare Services.',
        };
      }

      const records: BigshareItem[] = Array.isArray(d) ? d : [d];
      const first = records[0];

      if (
        !first ||
        first.Status === 'NOTFOUND' ||
        first.Message?.toLowerCase().includes('no data found')
      ) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'NOT_FOUND',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: first?.Message || 'Record not found with Bigshare Services.',
        };
      }

      let totalSharesApplied = 0;
      let totalSharesAllotted = 0;
      let applicantName: string | undefined;
      let dpidClientId: string | undefined;
      const appNumbers: string[] = [];

      for (const rec of records) {
        const applied = Number.parseInt(rec.APPLIED || '0', 10);
        const allotted = Number.parseInt(rec.ALLOTED || '0', 10);

        totalSharesApplied += Number.isNaN(applied) ? 0 : applied;
        totalSharesAllotted += Number.isNaN(allotted) ? 0 : allotted;

        if (!applicantName && rec.Name && rec.Name.trim()) {
          applicantName = rec.Name.trim();
        }

        if (!dpidClientId && rec.DPID && rec.DPID.trim()) {
          dpidClientId = rec.DPID.trim();
        }

        const appNo = rec.APPLICATION_NO?.trim();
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
