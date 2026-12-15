import * as cheerio from 'cheerio';
import type { IRegistrarProvider } from '../registrar.interface.js';
import type { AllotmentQueryResult, DeclaredIpoOption, RegistrarType } from '../registrar.types.js';
import {
  DEFAULT_BROWSER_USER_AGENT,
  DeclaredIposCache,
  SimpleCookieJar,
  extractAllotmentFromHtmlTables,
  extractNetworkErrorMessage,
  fetchWithRetry,
  isCompanyNameMatch,
} from './provider-http.util.js';

export class PurvaProvider implements IRegistrarProvider {
  readonly registrarType: RegistrarType = 'PURVA';
  private readonly portalUrl: string;
  private readonly declaredCache = new DeclaredIposCache();

  constructor(portalUrl = 'https://www.purvashare.com/investor-service/ipo-query') {
    this.portalUrl = portalUrl;
  }

  async fetchDeclaredIpos(): Promise<DeclaredIpoOption[]> {
    return this.declaredCache.getOrLoad(async () => {
      const res = await fetchWithRetry(this.portalUrl, {
        headers: { 'User-Agent': DEFAULT_BROWSER_USER_AGENT },
      });

      if (!res.ok) {
        throw new Error(`Failed to fetch Purva Sharegistry portal: HTTP ${res.status}`);
      }

      const html = await res.text();
      const $ = cheerio.load(html);
      const options: DeclaredIpoOption[] = [];

      $('#company_id option, select[name="company_id"] option').each((_, el) => {
        const val = $(el).val()?.toString().trim() || '';
        const text = $(el).text().replace(/\s+/g, ' ').trim();
        if (
          val &&
          val !== '0' &&
          val !== '-1' &&
          text &&
          !/choose\s+a\s+company|select/i.test(text)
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
          rawMessage: `Allotment for "${ipoNameSearch}" has not been announced on Purva Sharegistry portal yet.`,
        };
      }

      const jar = new SimpleCookieJar();
      const getRes = await fetchWithRetry(this.portalUrl, {
        headers: { 'User-Agent': DEFAULT_BROWSER_USER_AGENT },
      });

      if (!getRes.ok) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'ERROR',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: `Failed to initialize Purva Sharegistry session: HTTP ${getRes.status}`,
        };
      }

      jar.storeFromResponse(getRes);
      const getHtml = await getRes.text();
      const $get = cheerio.load(getHtml);
      const csrfToken = $get('input[name="csrfmiddlewaretoken"]').val()?.toString() || '';

      const portalOrigin = new URL(this.portalUrl).origin;
      const formAction = $get('form#ipo-query').attr('action')?.trim() || this.portalUrl;
      const submitUrl = new URL(formAction, this.portalUrl).toString();

      let currentRes = await fetchWithRetry(submitUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': DEFAULT_BROWSER_USER_AGENT,
          Origin: portalOrigin,
          Referer: this.portalUrl,
          ...(jar.toHeader() ? { Cookie: jar.toHeader() } : {}),
        },
        body: new URLSearchParams({
          csrfmiddlewaretoken: csrfToken,
          company_id: matchedIpo.identifier,
          applicationNumber: '',
          panNumber: cleanPan,
        }).toString(),
        redirect: 'manual',
      });
      jar.storeFromResponse(currentRes);

      // Follow Django PRG redirect chain while preserving session/messages cookies
      let hops = 0;
      let currentUrl = submitUrl;
      while (currentRes.status >= 300 && currentRes.status < 400 && hops < 3) {
        const location = currentRes.headers.get('location');
        if (!location) break;
        currentUrl = new URL(location, currentUrl).toString();
        currentRes = await fetchWithRetry(currentUrl, {
          method: 'GET',
          headers: {
            'User-Agent': DEFAULT_BROWSER_USER_AGENT,
            Referer: submitUrl,
            ...(jar.toHeader() ? { Cookie: jar.toHeader() } : {}),
          },
          redirect: 'manual',
        });
        jar.storeFromResponse(currentRes);
        hops++;
      }

      if (!currentRes.ok) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'ERROR',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: `Purva Sharegistry query failed: HTTP ${currentRes.status}`,
        };
      }

      const resultHtml = await currentRes.text();
      const $res = cheerio.load(resultHtml);

      const resultsRoot = $res('.results-section').length > 0 ? '.results-section' : 'body';
      const parsedTable = extractAllotmentFromHtmlTables($res, resultsRoot);

      if (parsedTable.found) {
        const status = parsedTable.sharesAllotted > 0 ? 'ALLOTTED' : 'NOT_ALLOTTED';
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status,
          sharesApplied: parsedTable.sharesApplied,
          sharesAllotted: parsedTable.sharesAllotted,
          applicantName: parsedTable.applicantName,
          applicationNumber: parsedTable.applicationNumber,
          dpidClientId: parsedTable.dpidClientId,
          rawMessage:
            status === 'ALLOTTED'
              ? `Allotted ${parsedTable.sharesAllotted} shares`
              : parsedTable.statusText || 'Not allotted',
        };
      }

      const messageText = $res('.notification-message, [class*="alert"], [class*="message"]')
        .map((_, el) => $res(el).text().replace(/\s+/g, ' ').trim())
        .get()
        .filter(Boolean)
        .join(' | ');

      const lowerMsg = messageText.toLowerCase();
      if (
        lowerMsg.includes('no record') ||
        lowerMsg.includes('not found') ||
        lowerMsg.includes('no match') ||
        lowerMsg.includes('re-check') ||
        lowerMsg.includes('invalid')
      ) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'NOT_FOUND',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: messageText || 'Record not found with Purva Sharegistry.',
        };
      }

      return {
        pan: cleanPan,
        ipoName: matchedIpo.name,
        registrarType: this.registrarType,
        status: 'NOT_FOUND',
        sharesApplied: 0,
        sharesAllotted: 0,
        rawMessage: messageText || 'No matching allotment record found on Purva Sharegistry.',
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
