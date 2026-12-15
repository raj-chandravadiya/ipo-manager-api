import * as cheerio from 'cheerio';
import type { IRegistrarProvider } from '../registrar.interface.js';
import type { AllotmentQueryResult, DeclaredIpoOption, RegistrarType } from '../registrar.types.js';
import {
  DEFAULT_BROWSER_USER_AGENT,
  DeclaredIposCache,
  extractAllotmentFromHtmlTables,
  extractNetworkErrorMessage,
  fetchWithRetry,
  isCompanyNameMatch,
  parseShareCount,
} from './provider-http.util.js';

export class MasProvider implements IRegistrarProvider {
  readonly registrarType: RegistrarType = 'MAS';
  private readonly portalUrl: string;
  private readonly declaredCache = new DeclaredIposCache();

  constructor(portalUrl = 'https://www.masserv.com/opt.asp') {
    this.portalUrl = portalUrl;
  }

  private normalizeHeadingTitle(raw: string): string {
    return raw
      .replace(/\s+/g, ' ')
      .replace(/^ipo\s*-\s*/i, '')
      .replace(/\s*allotment\s+status\s*$/i, '')
      .trim();
  }

  async fetchDeclaredIpos(): Promise<DeclaredIpoOption[]> {
    return this.declaredCache.getOrLoad(async () => {
      const res = await fetchWithRetry(this.portalUrl, {
        headers: { 'User-Agent': DEFAULT_BROWSER_USER_AGENT },
      });

      if (!res.ok) {
        throw new Error(`Failed to fetch Mas Services portal: HTTP ${res.status}`);
      }

      const html = await res.text();
      const $ = cheerio.load(html);
      const options: DeclaredIpoOption[] = [];
      const seen = new Set<string>();

      const root = $('.txt').length > 0 ? $('.txt') : $('body');
      let pendingHeading = '';

      root.find('font[color="crimson"], u, b, a, select option').each((_, el) => {
        const tag = (el.tagName || '').toLowerCase();

        if (tag === 'option') {
          const val = $(el).val()?.toString().trim() || '';
          const text = $(el).text().replace(/\s+/g, ' ').trim();
          if (val && val !== '0' && val !== '-1' && text && !/select/i.test(text)) {
            const name = this.normalizeHeadingTitle(text);
            const key = `${val}|${name.toLowerCase()}`;
            if (!seen.has(key)) {
              seen.add(key);
              options.push({ identifier: val, name });
            }
          }
          return;
        }

        if (tag === 'a') {
          const href = $(el).attr('href')?.trim() || '';
          const linkText = $(el).text().replace(/\s+/g, ' ').trim();
          if (pendingHeading && href && (/asearch/i.test(href) || /\bpan\b/i.test(linkText))) {
            const resolvedUrl = new URL(href, this.portalUrl).toString();
            const key = `${resolvedUrl}|${pendingHeading.toLowerCase()}`;
            if (!seen.has(key)) {
              seen.add(key);
              options.push({ identifier: resolvedUrl, name: pendingHeading });
            }
            pendingHeading = '';
          }
          return;
        }

        const text = $(el).text().replace(/\s+/g, ' ').trim();
        if (
          text &&
          (/^ipo\s*-/i.test(text) || /allotment\s+status/i.test(text)) &&
          text.length < 200
        ) {
          const normalized = this.normalizeHeadingTitle(text);
          if (normalized) {
            pendingHeading = normalized;
          }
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
          rawMessage: `Allotment for "${ipoNameSearch}" has not been announced on Mas Services portal yet.`,
        };
      }

      const searchPageUrl = new URL(matchedIpo.identifier, this.portalUrl).toString();
      const formPageRes = await fetchWithRetry(searchPageUrl, {
        headers: {
          'User-Agent': DEFAULT_BROWSER_USER_AGENT,
          Referer: this.portalUrl,
        },
      });

      if (!formPageRes.ok) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'ERROR',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: `Mas Services PAN search page failed: HTTP ${formPageRes.status}`,
        };
      }

      const formHtml = await formPageRes.text();
      const $form = cheerio.load(formHtml);
      const $panForm =
        $form('form[name="Frmsearch"], form#FormH, form[action*="search"]').first().length > 0
          ? $form('form[name="Frmsearch"], form#FormH, form[action*="search"]').first()
          : $form('form').first();

      const actionAttr = $panForm.attr('action')?.trim() || 'search1.asp';
      const submitUrl = new URL(actionAttr, searchPageUrl).toString();
      const panInputName =
        $panForm
          .find('input[name="texthn"], input[type="text"], input:not([type])')
          .first()
          .attr('name') || 'texthn';
      const $submitBtn = $panForm.find('input[type="submit"], button[type="submit"]').first();
      const submitName = $submitBtn.attr('name') || 'DtLogin';
      const submitValue = $submitBtn.attr('value') || 'Search';

      const postBody = new URLSearchParams({
        [panInputName]: cleanPan,
        [submitName]: submitValue,
      }).toString();

      const origin = new URL(submitUrl).origin;
      const resultRes = await fetchWithRetry(submitUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': DEFAULT_BROWSER_USER_AGENT,
          Origin: origin,
          Referer: searchPageUrl,
        },
        body: postBody,
      });

      if (!resultRes.ok) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'ERROR',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: `Mas Services allotment query failed: HTTP ${resultRes.status}`,
        };
      }

      const resultHtml = await resultRes.text();
      const $res = cheerio.load(resultHtml);
      const containerSelector = $res('.txt').length > 0 ? '.txt' : 'body';
      const resultText = $res(containerSelector).text().replace(/\s+/g, ' ').trim();
      const lowerText = resultText.toLowerCase();

      if (
        lowerText.includes('pan no. entered by you is not correct') ||
        lowerText.includes('not found') ||
        lowerText.includes('no record') ||
        lowerText.includes('invalid pan') ||
        lowerText.includes('does not exist')
      ) {
        return {
          pan: cleanPan,
          ipoName: matchedIpo.name,
          registrarType: this.registrarType,
          status: 'NOT_FOUND',
          sharesApplied: 0,
          sharesAllotted: 0,
          rawMessage: resultText || 'Record not found with Mas Services Limited.',
        };
      }

      const parsedTable = extractAllotmentFromHtmlTables($res, containerSelector);
      let sharesAllotted = parsedTable.sharesAllotted;
      let sharesApplied = parsedTable.sharesApplied;

      if (!parsedTable.found) {
        const allottedMatch = resultText.match(/shares?\s*allott?ed\s*[:\-]?\s*(\d+)/i);
        const appliedMatch = resultText.match(/shares?\s*applied\s*[:\-]?\s*(\d+)/i);
        if (allottedMatch) sharesAllotted = parseShareCount(allottedMatch[1]);
        if (appliedMatch) sharesApplied = parseShareCount(appliedMatch[1]);

        if (!allottedMatch && !appliedMatch) {
          return {
            pan: cleanPan,
            ipoName: matchedIpo.name,
            registrarType: this.registrarType,
            status: 'NOT_FOUND',
            sharesApplied: 0,
            sharesAllotted: 0,
            rawMessage: resultText || 'No matching allotment record found on Mas Services.',
          };
        }
      }

      const status = sharesAllotted > 0 ? 'ALLOTTED' : 'NOT_ALLOTTED';

      return {
        pan: cleanPan,
        ipoName: matchedIpo.name,
        registrarType: this.registrarType,
        status,
        sharesApplied,
        sharesAllotted,
        applicantName: parsedTable.applicantName,
        applicationNumber: parsedTable.applicationNumber,
        dpidClientId: parsedTable.dpidClientId,
        rawMessage:
          status === 'ALLOTTED'
            ? `Allotted ${sharesAllotted} shares`
            : parsedTable.statusText || 'Not allotted',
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
