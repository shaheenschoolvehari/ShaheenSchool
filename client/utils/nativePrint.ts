function capacitor(): any {
    if (typeof window === 'undefined') return null;
    return (window as any).Capacitor || null;
}

export function isNativeApp() {
    const Cap = capacitor();
    if (!Cap) return false;
    try {
        if (typeof Cap.isNativePlatform === 'function') return Cap.isNativePlatform();
        const p = typeof Cap.getPlatform === 'function' ? Cap.getPlatform() : '';
        return p === 'android' || p === 'ios';
    } catch {
        return false;
    }
}

function schoolPrintPlugin() {
    const Cap = capacitor();
    if (!Cap) return null;
    if (Cap.Plugins?.SchoolPrint) return Cap.Plugins.SchoolPrint;
    try {
        if (typeof Cap.registerPlugin === 'function') {
            return Cap.registerPlugin('SchoolPrint');
        }
    } catch {
        /* plugin not in this APK yet */
    }
    return null;
}

function sanitizeFileName(name: string) {
    return (name || 'Shaheen-School').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function titleFromHtml(html: string) {
    const m = html.match(/<title[^>]*>([^<]*)<\/title>/i);
    return (m && m[1].trim()) || (typeof document !== 'undefined' ? document.title : '') || 'Shaheen School';
}

async function nativePrintHtml(html: string, title: string) {
    const plugin = schoolPrintPlugin();
    if (!plugin) throw new Error('NO_NATIVE_PRINT');
    const jobName = sanitizeFileName(title);
    const baseUrl = typeof window !== 'undefined' ? window.location.origin + '/' : 'https://localhost/';

    if (plugin.beginHtml && plugin.appendHtml && plugin.printSession) {
        const id = `p${Date.now()}-${Math.random().toString(36).slice(2)}`;
        await plugin.beginHtml({ id });
        const chunkSize = 180000;
        for (let i = 0; i < html.length; i += chunkSize) {
            await plugin.appendHtml({ id, chunk: html.slice(i, i + chunkSize) });
        }
        await plugin.printSession({ id, jobName, baseUrl });
        return;
    }

    if (!plugin.printHtml) throw new Error('NO_NATIVE_PRINT');
    await plugin.printHtml({ html, jobName, baseUrl });
}

async function nativePrintWebView(title: string) {
    const plugin = schoolPrintPlugin();
    if (!plugin?.printWebView) throw new Error('NO_NATIVE_PRINT');
    await plugin.printWebView({ jobName: sanitizeFileName(title) });
}

export async function printHtmlDocument(html: string, title = 'Shaheen School') {
    const doc = html && html.trim() ? html : '<html><body></body></html>';
    if (isNativeApp()) {
        await nativePrintHtml(doc, title);
        return;
    }
    const origOpen = (window as any).__schoolOrigOpen || window.open.bind(window);
    const win = origOpen('', '_blank');
    if (!win) throw new Error('Popup blocked');
    win.document.open();
    win.document.write(doc);
    win.document.close();
    win.focus();
    setTimeout(() => {
        try { win.print(); } catch { /* ignore */ }
    }, 300);
}

export async function printCurrentPage(title?: string) {
    const job = title || document.title || 'Shaheen School';
    if (isNativeApp()) {
        try {
            await nativePrintWebView(job);
            return;
        } catch {
            await nativePrintHtml('<!DOCTYPE html>' + document.documentElement.outerHTML, job);
            return;
        }
    }
    if (typeof window.__schoolOrigPrint === 'function') {
        window.__schoolOrigPrint();
        return;
    }
    window.print();
}

function capturePrintWindow() {
    let html = '';
    let printed = false;
    const run = () => {
        if (printed) return;
        if (!html.trim()) return;
        printed = true;
        printHtmlDocument(html, titleFromHtml(html)).catch(() => { /* native dialog handles errors */ });
    };
    const documentShim: any = {
        write: (...parts: string[]) => { html += parts.join(''); },
        writeln: (...parts: string[]) => { html += parts.join('') + '\n'; },
        open: () => { html = ''; printed = false; },
        close: () => { setTimeout(run, 80); },
        body: {},
        head: {},
        documentElement: {},
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
    };
    const winShim: any = {
        document: documentShim,
        focus: () => { },
        close: () => { },
        print: run,
        onload: null,
        stop: () => { },
        addEventListener: () => { },
        removeEventListener: () => { },
        opener: typeof window !== 'undefined' ? window : null,
    };
    return winShim;
}

export function installMobilePrint() {
    if (typeof window === 'undefined') return;

    const tryInstall = () => {
        if ((window as any).__schoolPrintInstalled) return;
        if (!isNativeApp()) {
            if (!capacitor()) {
                setTimeout(tryInstall, 250);
                setTimeout(tryInstall, 1200);
            }
            return;
        }

        (window as any).__schoolPrintInstalled = true;

        const origPrint = window.print.bind(window);
        window.__schoolOrigPrint = origPrint;
        (window as any).__schoolOrigOpen = window.open.bind(window);
        const origOpen = (window as any).__schoolOrigOpen as typeof window.open;

        window.print = () => {
            printCurrentPage(document.title || 'Shaheen School').catch(() => {
                try { origPrint(); } catch { /* ignore */ }
            });
        };

        window.open = ((url?: string | URL, target?: string, features?: string) => {
            const href = url == null ? '' : String(url);
            const blank = href === '' || href === 'about:blank';
            if (blank) return capturePrintWindow();
            return origOpen(href || (url as any), target, features);
        }) as typeof window.open;
    };

    tryInstall();
}

if (typeof window !== 'undefined') {
    installMobilePrint();
}

declare global {
    interface Window {
        __schoolOrigPrint?: () => void;
        __schoolPrintInstalled?: boolean;
        __schoolOrigOpen?: typeof window.open;
    }
}
