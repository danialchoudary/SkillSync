import { lookup as dnsLookup } from 'node:dns/promises';
import { Agent as HttpsAgent } from 'node:https';
import { isIP } from 'node:net';
import { createRequire } from 'node:module';
import fetch from 'node-fetch';

const require = createRequire(import.meta.url);
const pdf = require('pdf-parse');

const MAX_PDF_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 4;

const BLOCKED_IPV4_RANGES = [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.88.99.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 4],
    ['240.0.0.0', 4],
];

function ipv4ToNumber(address) {
    return address.split('.').reduce((value, octet) => ((value << 8) | Number(octet)) >>> 0, 0);
}

function isInIpv4Range(address, subnet, prefixLength) {
    const mask = prefixLength === 0 ? 0 : (0xffffffff << (32 - prefixLength)) >>> 0;
    return (ipv4ToNumber(address) & mask) === (ipv4ToNumber(subnet) & mask);
}

function isPublicIp(address, family = isIP(address)) {
    if (family === 4) {
        return !BLOCKED_IPV4_RANGES.some(([subnet, prefixLength]) =>
            isInIpv4Range(address, subnet, prefixLength),
        );
    }

    if (family !== 6) return false;

    // Permit global unicast only. This excludes loopback, link-local, ULA,
    // multicast, IPv4-mapped, and other non-global IPv6 ranges.
    const firstSegment = Number.parseInt(address.split(':')[0] || '0', 16);
    if (firstSegment < 0x2000 || firstSegment > 0x3fff) return false;

    // Reject IETF protocol assignments and documentation ranges.
    const segments = address.split(':');
    const secondSegment = Number.parseInt(segments[1] || '0', 16);
    if (
        (firstSegment === 0x2001 && (secondSegment <= 0x01ff || secondSegment === 0x0db8)) ||
        (firstSegment === 0x3fff && secondSegment <= 0x0fff)
    ) return false;
    if (firstSegment === 0x2002) return false; // 6to4 can encode private IPv4 destinations.

    return true;
}

function parseSafeHttpsUrl(value) {
    let url;
    try {
        url = new URL(value);
    } catch {
        return null;
    }

    const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        (url.port && url.port !== '443') ||
        !hostname ||
        hostname.endsWith('.localhost') ||
        hostname.endsWith('.local') ||
        hostname.endsWith('.internal')
    ) {
        return null;
    }

    return { url, hostname };
}

function createPinnedAgent(hostname, addresses) {
    return new HttpsAgent({
        lookup(requestedHostname, options, callback) {
            if (requestedHostname.toLowerCase() !== hostname) {
                callback(new Error('Unexpected hostname during PDF fetch'));
                return;
            }

            const selectedAddress = addresses[0];
            if (options?.all) {
                callback(null, addresses.map(({ address, family }) => ({ address, family })));
                return;
            }

            callback(null, selectedAddress.address, selectedAddress.family);
        },
    });
}

async function downloadPdf(
    urlValue,
    { fetchImpl, lookup },
    redirectCount = 0,
    deadline = Date.now() + FETCH_TIMEOUT_MS,
) {
    const parsed = parseSafeHttpsUrl(urlValue);
    if (!parsed || deadline <= Date.now()) return null;

    const { url, hostname } = parsed;
    const family = isIP(hostname);
    let addresses = [{ address: hostname, family }];
    if (!family) {
        let dnsTimeout;
        try {
            addresses = await Promise.race([
                lookup(hostname, { all: true, verbatim: true }),
                new Promise((_, reject) => {
                    dnsTimeout = setTimeout(
                        () => reject(new Error('PDF hostname lookup timed out')),
                        Math.max(1, deadline - Date.now()),
                    );
                }),
            ]);
        } finally {
            clearTimeout(dnsTimeout);
        }
    }

    if (!addresses.length || addresses.some(({ address, family: addressFamily }) => !isPublicIp(address, addressFamily))) {
        return null;
    }

    const agent = createPinnedAgent(hostname, addresses);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.max(1, deadline - Date.now()));

    try {
        const response = await fetchImpl(url, {
            agent,
            redirect: 'manual',
            signal: controller.signal,
        });

        if (response.status >= 300 && response.status < 400) {
            response.body?.destroy?.();
            if (redirectCount >= MAX_REDIRECTS) return null;

            const location = response.headers.get('location');
            if (!location) return null;

            let redirectUrl;
            try {
                redirectUrl = new URL(location, url).toString();
            } catch {
                return null;
            }

            // Every redirect is parsed, DNS-checked, and pinned in its own request.
            return downloadPdf(redirectUrl, { fetchImpl, lookup }, redirectCount + 1, deadline);
        }

        if (!response.ok) return null;

        const contentLength = Number(response.headers.get('content-length'));
        if (Number.isFinite(contentLength) && contentLength > MAX_PDF_BYTES) {
            response.body?.destroy?.();
            return null;
        }

        const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
        if (contentType && !['application/pdf', 'application/octet-stream'].includes(contentType)) {
            response.body?.destroy?.();
            return null;
        }

        const chunks = [];
        let totalBytes = 0;
        for await (const chunk of response.body) {
            totalBytes += chunk.length;
            if (totalBytes > MAX_PDF_BYTES) {
                response.body.destroy();
                return null;
            }
            chunks.push(chunk);
        }

        const buffer = Buffer.concat(chunks, totalBytes);
        return buffer.subarray(0, 5).toString('ascii') === '%PDF-' ? buffer : null;
    } finally {
        clearTimeout(timeout);
        agent.destroy();
    }
}

/**
 * Extracts text from a publicly accessible HTTPS PDF URL.
 * Only public destinations are fetched; redirects are revalidated, and each
 * request is bounded by a timeout and a maximum response size.
 * @param {string} pdfUrl - HTTPS URL of the PDF file.
 * @returns {Promise<string>} - Extracted text, or an empty string on failure.
 */
export async function extractTextFromPdf(pdfUrl, dependencies = {}) {
    if (typeof pdfUrl !== 'string' || !pdfUrl) return '';

    try {
        const buffer = await downloadPdf(pdfUrl, {
            fetchImpl: dependencies.fetchImpl || fetch,
            lookup: dependencies.lookup || dnsLookup,
        });

        if (!buffer) return '';

        const instance = new pdf.PDFParse({ data: buffer });
        const data = await instance.getText();
        return data.text;
    } catch (error) {
        console.error('[PDF Utils] PDF extraction error:', error);
        return '';
    }
}
