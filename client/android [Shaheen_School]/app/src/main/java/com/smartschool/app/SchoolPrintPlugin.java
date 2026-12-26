package com.smartschool.app;

import android.content.Context;
import android.os.Build;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "SchoolPrint")
public class SchoolPrintPlugin extends Plugin {

    private final Map<String, StringBuilder> htmlBuffers = new ConcurrentHashMap<>();
    private WebView offscreenPrintView;

    @Override
    public void load() {
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView webView) {
                injectShim();
            }
        });
        injectShim();
    }

    @PluginMethod
    public void printWebView(PluginCall call) {
        final String jobName = safeJobName(call.getString("jobName"));
        getActivity().runOnUiThread(() -> {
            try {
                WebView webView = getBridge().getWebView();
                if (webView == null) {
                    call.reject("WebView unavailable");
                    return;
                }
                startPrint(webView, jobName);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Print failed");
            }
        });
    }

    @PluginMethod
    public void printHtml(PluginCall call) {
        final String html = call.getString("html");
        final String jobName = safeJobName(call.getString("jobName"));
        final String baseUrl = call.getString("baseUrl", "https://localhost/");
        if (html == null || html.trim().isEmpty()) {
            call.reject("No document to print");
            return;
        }
        printLoadedHtml(html, jobName, baseUrl, call);
    }

    @PluginMethod
    public void beginHtml(PluginCall call) {
        String id = call.getString("id");
        if (id == null || id.isEmpty()) {
            call.reject("Missing document id");
            return;
        }
        htmlBuffers.put(id, new StringBuilder());
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void appendHtml(PluginCall call) {
        String id = call.getString("id");
        String chunk = call.getString("chunk", "");
        StringBuilder sb = id == null ? null : htmlBuffers.get(id);
        if (sb == null) {
            call.reject("Print session not found");
            return;
        }
        sb.append(chunk == null ? "" : chunk);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void printSession(PluginCall call) {
        String id = call.getString("id");
        String jobName = safeJobName(call.getString("jobName"));
        String baseUrl = call.getString("baseUrl", "https://localhost/");
        StringBuilder sb = id == null ? null : htmlBuffers.remove(id);
        if (sb == null || sb.length() == 0) {
            call.reject("No document to print");
            return;
        }
        printLoadedHtml(sb.toString(), jobName, baseUrl, call);
    }

    private void printLoadedHtml(String html, String jobName, String baseUrl, PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                recycleOffscreen();
                ViewGroup root = (ViewGroup) getActivity().findViewById(android.R.id.content);
                final WebView wv = new WebView(getContext());
                wv.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                wv.setVisibility(View.INVISIBLE);
                wv.setAlpha(0f);
                wv.setClickable(false);
                wv.setFocusable(false);
                wv.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                if (root != null) {
                    root.addView(wv);
                }
                offscreenPrintView = wv;

                WebSettings settings = wv.getSettings();
                settings.setJavaScriptEnabled(false);
                settings.setLoadWithOverviewMode(true);
                settings.setUseWideViewPort(true);
                settings.setDefaultTextEncodingName("utf-8");
                settings.setDomStorageEnabled(true);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
                }

                AtomicBoolean settled = new AtomicBoolean(false);
                wv.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        if (!settled.compareAndSet(false, true)) return;
                        view.postDelayed(() -> {
                            try {
                                startPrint(view, jobName);
                                JSObject ret = new JSObject();
                                ret.put("ok", true);
                                call.resolve(ret);
                            } catch (Exception e) {
                                call.reject(e.getMessage() != null ? e.getMessage() : "Print failed");
                            }
                        }, 700);
                    }
                });
                wv.postDelayed(() -> {
                    if (settled.compareAndSet(false, true)) {
                        call.reject("Timed out loading print document");
                    }
                }, 12000);

                String trimmed = html.trim();
                String lower = trimmed.toLowerCase();
                String doc = lower.startsWith("<html") || lower.startsWith("<!doctype")
                        ? html
                        : wrapHtml(html, jobName);
                String base = (baseUrl == null || baseUrl.isEmpty()) ? "https://localhost/" : baseUrl;
                wv.loadDataWithBaseURL(base, doc, "text/html", "UTF-8", null);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Print failed");
            }
        });
    }

    private void startPrint(WebView webView, String jobName) {
        PrintManager printManager = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
        if (printManager == null) {
            throw new IllegalStateException("Print service unavailable on this device");
        }
        PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(jobName);
        printManager.print(
                jobName,
                adapter,
                new PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .build()
        );
    }

    private void recycleOffscreen() {
        if (offscreenPrintView == null) return;
        try {
            if (offscreenPrintView.getParent() instanceof ViewGroup) {
                ((ViewGroup) offscreenPrintView.getParent()).removeView(offscreenPrintView);
            }
            offscreenPrintView.destroy();
        } catch (Exception ignored) {
        }
        offscreenPrintView = null;
    }

    private String safeJobName(String name) {
        if (name == null || name.trim().isEmpty()) return "Shaheen School";
        return name.replaceAll("[\\\\/:*?\"<>|]", "-").trim();
    }

    private String wrapHtml(String body, String title) {
        String safeTitle = title.replace("<", "").replace(">", "");
        return "<!DOCTYPE html><html><head><meta charset='utf-8'>"
                + "<meta name='viewport' content='width=device-width, initial-scale=1'>"
                + "<title>" + safeTitle + "</title>"
                + "<style>body{font-family:sans-serif;padding:16px;color:#1e293b;}"
                + "table{width:100%;border-collapse:collapse;}"
                + "th,td{border:1px solid #e2e8f0;padding:6px;font-size:12px;}"
                + "th{background:#215E61;color:#fff;}"
                + "img{max-width:100%;}</style></head><body>"
                + body + "</body></html>";
    }

    private void injectShim() {
        try {
            WebView webView = getBridge().getWebView();
            if (webView == null) return;
            InputStream is = getContext().getAssets().open("school_print_shim.js");
            byte[] buf = new byte[is.available()];
            int read = is.read(buf);
            is.close();
            if (read <= 0) return;
            String js = new String(buf, 0, read, StandardCharsets.UTF_8);
            webView.post(() -> webView.evaluateJavascript(js, null));
        } catch (Exception ignored) {
        }
    }
}
