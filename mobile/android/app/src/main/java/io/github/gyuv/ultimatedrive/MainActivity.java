package io.github.gyuv.ultimatedrive;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;

public class MainActivity extends AppCompatActivity {
    private static final String PREFS = "ultimate_drive";
    private static final String KEY_URL = "server_url";
    private static final int FILE_CHOOSER_REQ = 1001;

    private WebView webView;
    private LinearLayout setupView;
    private EditText urlInput;
    private TextView statusText;
    private ValueCallback<Uri[]> fileCallback;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#070b12"));

        setupView = buildSetupView();
        webView = new WebView(this);
        webView.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT));
        webView.setBackgroundColor(Color.parseColor("#070b12"));

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) {
                    showSetup("Could not connect to " + urlInput.getText().toString() + ". Make sure Remote access is enabled in Ultimate Drive Options.");
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER_REQ);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        root.addView(setupView);
        root.addView(webView);
        setContentView(root);

        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        String saved = prefs.getString(KEY_URL, "");
        if (!saved.isEmpty()) {
            urlInput.setText(saved);
            connectTo(saved);
        } else {
            showSetup(null);
        }
    }

    private LinearLayout buildSetupView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(64, 64, 64, 64);
        box.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT));

        TextView title = new TextView(this);
        title.setText("Ultimate Drive");
        title.setTextColor(Color.WHITE);
        title.setTextSize(26);
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        TextView sub = new TextView(this);
        sub.setText("Enter your Ultimate Drive server URL (Options > Remote access)");
        sub.setTextColor(Color.parseColor("#9fb3c8"));
        sub.setTextSize(15);
        sub.setGravity(Gravity.CENTER);
        sub.setPadding(0, 16, 0, 32);
        box.addView(sub);

        urlInput = new EditText(this);
        urlInput.setHint("http://192.168.1.100:8090");
        urlInput.setHintTextColor(Color.parseColor("#5c7080"));
        urlInput.setTextColor(Color.WHITE);
        urlInput.setBackgroundColor(Color.parseColor("#131c28"));
        urlInput.setPadding(32, 24, 32, 24);
        urlInput.setSingleLine(true);
        urlInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        urlInput.setFocusable(true);
        urlInput.setFocusableInTouchMode(true);
        box.addView(urlInput);

        statusText = new TextView(this);
        statusText.setTextColor(Color.parseColor("#ff6b6b"));
        statusText.setPadding(0, 16, 0, 16);
        statusText.setGravity(Gravity.CENTER);
        statusText.setVisibility(View.GONE);
        box.addView(statusText);

        Button btn = new Button(this);
        btn.setText("Connect");
        btn.setTextColor(Color.parseColor("#06131d"));
        btn.setBackgroundColor(Color.parseColor("#2aabee"));
        btn.setFocusable(true);
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        bp.topMargin = 24;
        btn.setLayoutParams(bp);
        btn.setOnClickListener(v -> {
            String raw = urlInput.getText().toString().trim();
            if (!raw.startsWith("http://") && !raw.startsWith("https://")) raw = "http://" + raw;
            if (!raw.matches(".*:\\d+(/.*)?$")) raw = raw.replaceAll("/+$", "") + ":8090";
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(KEY_URL, raw).apply();
            connectTo(raw);
        });
        box.addView(btn);
        return box;
    }

    private void showSetup(String err) {
        webView.setVisibility(View.GONE);
        setupView.setVisibility(View.VISIBLE);
        if (err != null && !err.isEmpty()) {
            statusText.setText(err);
            statusText.setVisibility(View.VISIBLE);
        } else {
            statusText.setVisibility(View.GONE);
        }
        urlInput.requestFocus();
    }

    private void connectTo(String url) {
        setupView.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        webView.loadUrl(url);
        webView.requestFocus();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == FILE_CHOOSER_REQ && fileCallback != null) {
            Uri[] out = (res == Activity.RESULT_OK && data != null && data.getData() != null)
                    ? new Uri[]{data.getData()} : null;
            fileCallback.onReceiveValue(out);
            fileCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView.getVisibility() == View.VISIBLE && webView.canGoBack()) {
            webView.goBack();
        } else if (webView.getVisibility() == View.VISIBLE) {
            showSetup(null);
        } else {
            super.onBackPressed();
        }
    }
}
