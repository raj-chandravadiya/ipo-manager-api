import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as cheerio from "cheerio";

export const SUPPORTED_SITE_RELEASE_VERSION = "32037013f2";

export const curlCommand = os.platform() === "win32" ? "curl.exe" : "curl";
export const CHROME_USER_AGENT =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

export const PORTAL_FEED_COLUMNS = [
	{ data: "name", searchable: "true", orderable: "false" },
	{ data: "premium", searchable: "false", orderable: "false" },
	{ data: "open", searchable: "true", orderable: "false" },
	{ data: "close", searchable: "true", orderable: "false" },
	{ data: "price", searchable: "false", orderable: "false" },
	{ data: "lot_size", searchable: "true", orderable: "false" },
	{ data: "issue_size", searchable: "false", orderable: "false" },
	{ data: "lm", searchable: "false", orderable: "false" },
	{ data: "allotment_date", searchable: "false", orderable: "false" },
	{ data: "listing_date", searchable: "false", orderable: "false" },
	{ data: "action", searchable: "false", orderable: "false" },
];

export interface SiteReleaseInfo {
	releaseVersion: string | null;
	isUnlistedPriceMode: boolean;
}

export class PortalVersionMismatchError extends Error {
	readonly expectedVersion: string;
	readonly detectedVersion: string | null;

	constructor(expectedVersion: string, detectedVersion: string | null) {
		super(
			`Source site version mismatch: expected '${expectedVersion}', detected '${detectedVersion || "UNKNOWN"}'. Stopped to prevent DB data conflicts.`,
		);
		this.name = "PortalVersionMismatchError";
		this.expectedVersion = expectedVersion;
		this.detectedVersion = detectedVersion;
	}
}

/**
 * Executes an HTTP GET via curl with IPv4, HTTP/1.1, timeouts, and stdin ignored
 * to prevent Windows spawnSync hangs and return the parsed HTTP status code.
 */
export function curlGetWithStatus(
	url: string,
	cookieFile: string,
	referer?: string,
	maxTimeSec = 25,
	maxRetries = 2,
): { statusCode: number; body: string } {
	const args = [
		"-s",
		"-4",
		"-L",
		"-g",
		"--http1.1",
		"--connect-timeout",
		"10",
		"--max-time",
		String(maxTimeSec),
		"-w",
		"\n__HTTP_STATUS__:%{http_code}",
	];
	if (fs.existsSync(cookieFile)) {
		args.push("-b", cookieFile);
	}
	args.push("-c", cookieFile, "-A", CHROME_USER_AGENT);
	if (referer) {
		args.push("-H", `Referer: ${referer}`);
	}
	args.push(url);

	let lastError: unknown;
	for (let attempt = 0; attempt <= maxRetries; attempt++) {
		try {
			const raw = execFileSync(curlCommand, args, {
				encoding: "utf8",
				maxBuffer: 25 * 1024 * 1024,
				timeout: (maxTimeSec + 10) * 1000,
				stdio: ["ignore", "pipe", "pipe"],
			});

			const marker = "\n__HTTP_STATUS__:";
			const idx = raw.lastIndexOf(marker);
			if (idx === -1) {
				return { statusCode: 200, body: raw };
			}
			const body = raw.slice(0, idx);
			const statusCode =
				parseInt(raw.slice(idx + marker.length).trim(), 10) || 0;
			if (statusCode === 0 && attempt < maxRetries) {
				continue;
			}
			return { statusCode, body };
		} catch (err) {
			lastError = err;
			if (attempt >= maxRetries) {
				throw err;
			}
		}
	}

	throw lastError;
}

export function curlGet(
	url: string,
	cookieFile: string,
	referer?: string,
): string {
	return curlGetWithStatus(url, cookieFile, referer).body;
}

export function safeCurlGet(
	url: string,
	cookieFile: string,
	referer?: string,
): string | null {
	try {
		const { statusCode, body } = curlGetWithStatus(url, cookieFile, referer);
		if (statusCode >= 400) return null;
		return body;
	} catch {
		return null;
	}
}

/**
 * Standalone curl helper (no cookie jar) for market feeds or custom header requests.
 */
export function curlExecSimple(
	url: string,
	extraArgs: string[] = [],
	timeoutMs = 8000,
): string {
	const maxTimeSec = Math.max(2, Math.floor(timeoutMs / 1000) - 2);
	const args = [
		"-s",
		"-4",
		"--http1.1",
		"--connect-timeout",
		String(Math.min(6, maxTimeSec)),
		"--max-time",
		String(maxTimeSec),
		"-A",
		CHROME_USER_AGENT,
		...extraArgs,
		url,
	];
	return execFileSync(curlCommand, args, {
		encoding: "utf8",
		maxBuffer: 10 * 1024 * 1024,
		timeout: timeoutMs,
		stdio: ["ignore", "pipe", "pipe"],
	});
}

/**
 * Fetches an HTML detail page safely:
 * - Retries HTTP 429 Too Many Requests with cooldown backoff
 * - Returns null on 404/5xx or error pages so error HTML is never parsed as IPO data
 */
export async function safeFetchHtmlWithRetry(
	url: string,
	cookieFile: string,
	referer?: string,
	log?: (msg: string) => void,
	maxRetries = 2,
): Promise<string | null> {
	for (let attempt = 0; attempt <= maxRetries; attempt++) {
		try {
			const { statusCode, body } = curlGetWithStatus(url, cookieFile, referer);
			const isRateLimited =
				statusCode === 429 ||
				/<title>\s*Too Many Requests\s*<\/title>/i.test(body);

			if (isRateLimited) {
				if (attempt < maxRetries) {
					const waitMs = 25000 + attempt * 15000;
					if (log) {
						log(
							`Rate-limited (429) on ${url}, waiting ${waitMs / 1000}s before retry...`,
						);
					}
					await new Promise((resolve) => setTimeout(resolve, waitMs));
					continue;
				}
				return null;
			}

			if (
				statusCode >= 400 ||
				/<title>\s*(?:404|Not Found|Server Error|Just a moment)\b/i.test(body)
			) {
				return null;
			}

			return body;
		} catch {
			return null;
		}
	}
	return null;
}

/**
 * Inspects portal HTML to extract the release/asset version hash and UI mode.
 */
export function detectSiteReleaseInfo(homeHtml: string): SiteReleaseInfo {
	const versionMatch =
		homeHtml.match(/ipo-skin\.css\?v=([A-Za-z0-9._-]+)/i) ||
		homeHtml.match(/assets\.ipopremium\.in\/[^"'\s]+\?v=([A-Za-z0-9._-]+)/i);

	const $ = cheerio.load(homeHtml);
	let hasUnlistedHeader = false;
	$("table th").each((_, th) => {
		const headerText = $(th).text().replace(/\s+/g, " ").trim();
		if (/unlisted\s*price/i.test(headerText)) {
			hasUnlistedHeader = true;
		}
	});

	return {
		releaseVersion: versionMatch?.[1] || null,
		isUnlistedPriceMode:
			hasUnlistedHeader || /unlisted\s*price/i.test(homeHtml),
	};
}

/**
 * Verifies the source portal release version before scraping.
 * Throws PortalVersionMismatchError if version changed and `force` is false.
 */
export function assertSupportedSiteVersion(
    homeHtml: string,
    log: (msg: string) => void = console.log,
    options?: { force?: boolean; expectedVersion?: string },
): SiteReleaseInfo {
    const expected = options?.expectedVersion || SUPPORTED_SITE_RELEASE_VERSION;
    const trimmedHtml = (homeHtml || "").trim();

    if (!trimmedHtml) {
        throw new Error(
            "Empty response received from IPO Premium portal. Check server outbound connectivity or portal availability.",
        );
    }

    const titleMatch = trimmedHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = titleMatch?.[1]?.replace(/\s+/g, " ").trim() || "";

    // Detect actual Cloudflare challenge pages, not ordinary JSD scripts.
    const isCloudflareChallenge =
        /<title[^>]*>\s*(?:Just a moment(?:\.\.\.)?|Attention Required!?)\s*<\/title>/i.test(
            trimmedHtml,
        ) ||
        /id=["']challenge-form["']/i.test(trimmedHtml) ||
        /id=["']cf-challenge-running["']/i.test(trimmedHtml) ||
        /cf_chl_opt\s*=/.test(trimmedHtml);

    if (isCloudflareChallenge) {
        throw new Error(
            `Portal access blocked by anti-bot challenge (title: "${pageTitle || "Cloudflare challenge"}"). Run from an allowed network/IP or wait before retrying.`,
        );
    }

    if (/Too Many Requests/i.test(pageTitle)) {
        throw new Error(
            `Portal rate-limited this IP (HTTP 429: "${pageTitle}"). Wait before retrying.`,
        );
    }

    const releaseInfo = detectSiteReleaseInfo(trimmedHtml);

    log(
        `[Portal Version] Detected: ${releaseInfo.releaseVersion || "UNKNOWN"} (Expected: ${expected}, Mode: ${releaseInfo.isUnlistedPriceMode ? "Unlisted Price" : "Legacy GMP"}${pageTitle && !releaseInfo.releaseVersion ? `, Title: "${pageTitle}"` : ""})`,
    );

    if (releaseInfo.releaseVersion !== expected) {
        if (!options?.force) {
            throw new PortalVersionMismatchError(
                expected,
                releaseInfo.releaseVersion,
            );
        }

        log(
            `[Portal Version] ! Warning: Version mismatch (expected ${expected}, got ${releaseInfo.releaseVersion || "UNKNOWN"}), continuing due to force override.`,
        );
    }

    return releaseInfo;
}

/**
 * Searches the ipopremium.in DataTables AJAX endpoint using full column metadata.
 */
export function searchPortalForIpos<T = unknown>(
	signedUrl: string,
	cookieFile: string,
	baseUrl: string,
	query: string,
): T[] {
	const params = new URLSearchParams({
		draw: "1",
		start: "0",
		length: "25",
		"search[value]": query,
		"search[regex]": "false",
		all: "true",
		eq: "false",
		sme: "false",
		all_ipos: "true",
		upcoming_ipos: "false",
		open_ipos: "false",
		closed_ipos: "false",
	});

	PORTAL_FEED_COLUMNS.forEach((col, idx) => {
		params.append(`columns[${idx}][data]`, col.data);
		params.append(`columns[${idx}][name]`, "");
		params.append(`columns[${idx}][searchable]`, col.searchable);
		params.append(`columns[${idx}][orderable]`, col.orderable);
		params.append(`columns[${idx}][search][value]`, "");
		params.append(`columns[${idx}][search][regex]`, "false");
	});

	try {
		const fullUrl = `${signedUrl}&${params.toString()}`;
		const jsonText = curlGet(fullUrl, cookieFile, `${baseUrl}/`);
		const parsed = JSON.parse(jsonText);
		return (parsed.data as T[]) || [];
	} catch {
		return [];
	}
}
