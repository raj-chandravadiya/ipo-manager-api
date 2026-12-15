import * as cheerio from 'cheerio';
import type { IRegistrarProvider } from '../registrar.interface.js';
import type { AllotmentQueryResult, DeclaredIpoOption, RegistrarType } from '../registrar.types.js';
import {
  DEFAULT_BROWSER_USER_AGENT,
  DeclaredIposCache,
  extractNetworkErrorMessage,
  fetchWithRetry,
  isCompanyNameMatch,
} from './provider-http.util.js';

export class IntegratedProvider implements IRegistrarProvider {
  readonly registrarType: RegistrarType = 'INTEGRATED';
  private readonly ajaxEndpoint: string;
  private readonly listingPages: string[];
  private readonly declaredCache = new DeclaredIposCache();

  constructor(
    ajaxEndpoint = 'https://www.integratedregistry.in/IRMS_V2/RegistrarsToListingAjax.aspx',
    listingPages = [
      'https://www.integratedregistry.in/IRMS_V2/IPOListing.aspx',
      'https://ipostatus.integratedregistry.in/IPOlink_v2.aspx',
      'https://www.integratedregistry.in/RegistrarsToSTANew.aspx?OD=2',
    ],
  ) {
    this.ajaxEndpoint = ajaxEndpoint;
    this.listingPages = listingPages;
  }

  private extractOptionsFromHtml(html: string, selector: string): DeclaredIpoOption[] {
    const $ = cheerio.load(html);
    const items: DeclaredIpoOption[] = [];

    $(selector).each((_, el) => {
      const val = $(el).val()?.toString().trim() || '';
      const text = $(el).text().replace(/\s+/g, ' ').trim();
      if (val && val !== '0' && val !== '-1' && text && !/^--\s*select\s*--$/i.test(text)) {
        items.push({ identifier: val, name: text });
      }
    });

    return items;
  }

  async fetchDeclaredIpos(): Promise<DeclaredIpoOption[]> {
    return this.declaredCache.getOrLoad(async () => {
      const ajaxOrigin = new URL(this.ajaxEndpoint).origin;
      const refererPage = this.listingPages[0] || `${ajaxOrigin}/IRMS_V2/IPOListing.aspx`;

      const tasks: Array<Promise<DeclaredIpoOption[]>> = [
        (async () => {
          const res = await fetchWithRetry(this.ajaxEndpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'User-Agent': DEFAULT_BROWSER_USER_AGENT,
              Origin: ajaxOrigin,
              Referer: refererPage,
            },
            body: 'Req=1&Comp=IPO',
          });
          if (!res.ok) {
            throw new Error(`Integrated AJAX endpoint HTTP ${res.status}`);
          }
          const optionHtml = await res.text();
          return this.extractOptionsFromHtml(`<select>${optionHtml}</select>`, 'option');
        })(),
        ...this.listingPages.map(async (pageUrl) => {
          const res = await fetchWithRetry(pageUrl, {
            headers: { 'User-Agent': DEFAULT_BROWSER_USER_AGENT },
          });
          if (!res.ok) {
            throw new Error(`Integrated page ${pageUrl} HTTP ${res.status}`);
          }
          const html = await res.text();
          return this.extractOptionsFromHtml(html, '#CompDdl2 option');
        }),
      ];

      const settled = await Promise.allSettled(tasks);
      const merged: DeclaredIpoOption[] = [];
      const seen = new Set<string>();
      let anySuccess = false;

      for (const outcome of settled) {
        if (outcome.status === 'fulfilled') {
          anySuccess = true;
          for (const item of outcome.value) {
            const key = `${item.identifier.toUpperCase()}|${item.name.toLowerCase()}`;
            if (!seen.has(key)) {
              seen.add(key);
              merged.push(item);
            }
          }
        }
      }

      if (!anySuccess) {
        const firstErr = settled.find((s) => s.status === 'rejected') as
          | PromiseRejectedResult
          | undefined;
        throw new Error(
          firstErr ? extractNetworkErrorMessage(firstErr.reason) : 'Integrated Registry unreachable',
        );
      }

      return merged;
    });
  }

  async isAllotmentDeclared(
    ipoNameSearch: string,
  ): Promise<{ isDeclared: boolean; matchedIpo?: DeclaredIpoOption }> {
    const ipos = await this.fetchDeclaredIpos();
    const matched = ipos.find((i) => isCompanyNameMatch(i.name, ipoNameSearch));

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
          rawMessage: `Allotment for "${ipoNameSearch}" has not been announced on Integrated Registry portal yet.`,
        };
      }

      // Integrated Registry enforces a session-bound image CAPTCHA (Captcha_V2.aspx) on PAN lookup.
      return {
        pan: cleanPan,
        ipoName: matchedIpo.name,
        registrarType: this.registrarType,
        status: 'CAPTCHA_REQUIRED',
        sharesApplied: 0,
        sharesAllotted: 0,
        rawMessage:
          'Integrated Registry requires solving a portal image CAPTCHA for PAN lookup. Please check status directly on the Integrated Registry link and enter allotment manually.',
      };
    } catch (err) {
      return {
        pan: cleanPan,
        ipoName: matchedIpo?.name || ipoNameSearch,
        registrarType: this.registrarType,
        status: 'ERROR',
        sharesApplied: 0,
        sharesAllotted: 0,
        rawMessage: extractNetworkErrorMessage(err),
      };
    }
  }
}
