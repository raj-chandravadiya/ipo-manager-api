import * as crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import type { IRegistrarProvider } from '../registrar.interface.js';
import type { AllotmentQueryResult, DeclaredIpoOption, RegistrarType } from '../registrar.types.js';
import {
  DeclaredIposCache,
  extractNetworkErrorMessage,
  fetchWithRetry,
} from './provider-http.util.js';

export class MufgProvider implements IRegistrarProvider {
  readonly registrarType: RegistrarType = 'MUFG';
  private readonly portalBaseUrl: string;
  private readonly declaredCache = new DeclaredIposCache();

  constructor(portalBaseUrl = 'https://in.mpms.mufg.com/Initial_Offer') {
    this.portalBaseUrl = portalBaseUrl;
  }

  async fetchDeclaredIpos(): Promise<DeclaredIpoOption[]> {
    return this.declaredCache.getOrLoad(async () => {
      const res = await fetchWithRetry(`${this.portalBaseUrl}/IPO.aspx/GetDetails`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Origin: 'https://in.mpms.mufg.com',
          Referer: `${this.portalBaseUrl}/public-issues.html`,
        },
        body: '{}',
      });

      if (!res.ok) {
        throw new Error(`Failed to fetch MUFG declared IPOs: HTTP ${res.status}`);
      }

      const json = (await res.json()) as { d?: string };
      if (!json.d) return [];

      const $ = cheerio.load(json.d, { xmlMode: true });
      const options: DeclaredIpoOption[] = [];

      $('Table').each((_, t) => {
        const id = $(t).find('company_id').text().trim();
        const name = $(t).find('companyname').text().trim();
        if (id && name) {
          options.push({ identifier: id, name });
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
          rawMessage: `Allotment for "${ipoNameSearch}" has not been announced on MUFG / Link Intime portal yet.`,
        };
      }

      // 1. Generate & Encrypt token
      const token = await this.fetchEncryptedToken();

      // 2. Search on PAN
      const searchRes = await fetchWithRetry(`${this.portalBaseUrl}/IPO.aspx/SearchOnPan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Origin: 'https://in.mpms.mufg.com',
          Referer: `${this.portalBaseUrl}/public-issues.html`,
        },
        body: JSON.stringify({
          clientid: matchedIpo.identifier,
          PAN: cleanPan,
          IFSC: '',
          CHKVAL: '1',
          token,
        }),
      });

      if (!searchRes.ok) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'ERROR',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: `MUFG query failed: HTTP ${searchRes.status}`,
        };
      }

      const searchJson = (await searchRes.json()) as { d?: string };
      if (!searchJson.d) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'NOT_FOUND',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: 'Record not found for the provided PAN with MUFG / Link Intime.',
        };
      }

      const $ = cheerio.load(searchJson.d, { xmlMode: true });
      const tables = $('Table');

      if (!tables.length) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'NOT_FOUND',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: 'No allotment record found for the provided PAN.',
        };
      }

      let totalSharesApplied = 0;
      let totalSharesAllotted = 0;
      let applicantName: string | undefined;
      let dpidClientId: string | undefined;
      const appNumbers: string[] = [];

      tables.each((_, t) => {
        const el = $(t);
        const applied = Number.parseInt(el.find('SHARES').text().trim() || '0', 10);
        const allotted = Number.parseInt(el.find('ALLOT').text().trim() || '0', 10);

        totalSharesApplied += Number.isNaN(applied) ? 0 : applied;
        totalSharesAllotted += Number.isNaN(allotted) ? 0 : allotted;

        if (!applicantName) {
          const name = el.find('NAME1').text().trim() || el.find('NAME').text().trim();
          if (name) applicantName = name;
        }

        if (!dpidClientId) {
          const dpid = el.find('DPCLITID').text().trim();
          if (dpid && dpid !== '0' && dpid !== '-') {
            dpidClientId = dpid;
          }
        }

        // Only capture true application numbers if available (do NOT use RFNDNO)
        const appNo =
          el.find('APPLICATION_NO').text().trim() ||
          el.find('APPLNO').text().trim() ||
          el.find('APPNO').text().trim() ||
          el.find('APP_NO').text().trim();

        if (appNo && appNo !== '0' && appNo !== '-' && !appNumbers.includes(appNo)) {
          appNumbers.push(appNo);
        }
      });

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

  private async fetchEncryptedToken(): Promise<string> {
    const res = await fetchWithRetry(`${this.portalBaseUrl}/IPO.aspx/generateToken`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Origin: 'https://in.mpms.mufg.com',
        Referer: `${this.portalBaseUrl}/public-issues.html`,
      },
      body: '{}',
    });

    if (!res.ok) {
      throw new Error(`Failed to generate MUFG token: HTTP ${res.status}`);
    }

    const json = (await res.json()) as { d?: string };
    const rawToken = json.d || '';

    // Encrypt AES-128-CBC with key '8080808080808080' and iv '8080808080808080'
    const key = Buffer.from('8080808080808080', 'utf8');
    const iv = Buffer.from('8080808080808080', 'utf8');
    const cipher = crypto.createCipheriv('aes-128-cbc', key, iv);
    let encrypted = cipher.update(rawToken, 'utf8', 'base64');
    encrypted += cipher.final('base64');
    return encrypted;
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
