package com.dukashoppers.app;

import android.annotation.SuppressLint;
import android.animation.ObjectAnimator;
import android.animation.PropertyValuesHolder;
import android.content.ClipData;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.OvershootInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.FileProvider;
import androidx.core.content.res.ResourcesCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class DukaShell {

    private static final Map<String, Integer> SYMBOLS = new HashMap<>();

    static {
        SYMBOLS.put("house.fill", R.drawable.sym_home);
        SYMBOLS.put("play.square.stack.fill", R.drawable.sym_smart_display);
        SYMBOLS.put("bubble.left.and.bubble.right.fill", R.drawable.sym_forum);
        SYMBOLS.put("person.crop.circle.fill", R.drawable.sym_account_circle);
        SYMBOLS.put("magnifyingglass", R.drawable.sym_search);
        SYMBOLS.put("shippingbox.fill", R.drawable.sym_package_2);
        SYMBOLS.put("map.fill", R.drawable.sym_map);
        SYMBOLS.put("bag.fill", R.drawable.sym_shopping_bag);
        SYMBOLS.put("tag.fill", R.drawable.sym_sell);
        SYMBOLS.put("archivebox.fill", R.drawable.sym_inventory_2);
        SYMBOLS.put("person.2.fill", R.drawable.sym_group);
        SYMBOLS.put("figure.walk", R.drawable.sym_directions_walk);
        SYMBOLS.put("storefront.fill", R.drawable.sym_storefront);
        SYMBOLS.put("plus", R.drawable.sym_add);
        SYMBOLS.put("cart", R.drawable.sym_shopping_cart);
        SYMBOLS.put("bell", R.drawable.sym_notifications);
    }

    private static final int YELLOW = 0xFFFFC21A;
    private static final int YELLOW_INK = 0xFF17231C;

    private final MainActivity activity;
    private final float density;
    private final ExecutorService background = Executors.newSingleThreadExecutor();

    private WebView web;
    private SwipeRefreshLayout refresher;
    private FrameLayout chrome;
    private LinearLayout bottom;
    private LinearLayout tabRow;
    private LinearLayout actionRow;
    private FrameLayout backHolder;

    private Insets safe = Insets.NONE;
    private volatile String safeText = "0,0,0,0";
    private boolean typing;
    private boolean ready;
    private boolean hidden = true;
    private boolean canGoBack;
    private boolean refreshable;
    private boolean dark;
    private boolean eclipse;
    private View pill;
    private float pillFrom = -1;
    private String shownTab = "";
    private String selected = "";
    private String firstTab = "";
    private String tabsKey = "";
    private String barKey = "";
    private String sentBars = "";
    private String photoUrl = "";
    private Bitmap photo;

    DukaShell(MainActivity activity) {
        this.activity = activity;
        density = activity.getResources().getDisplayMetrics().density;
    }

    boolean isReady() {
        return ready;
    }

    @SuppressLint("JavascriptInterface")
    void prepare(WebView view) {
        web = view;
        web.addJavascriptInterface(new Host(), "DukaAndroid");
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(web, readAsset("duka-android.js"), Collections.singleton("https://localhost"));
        }
    }

    void attach() {
        ViewGroup root = (ViewGroup) web.getParent();
        root.removeView(web);
        refresher = new SwipeRefreshLayout(activity);
        refresher.addView(web, new ViewGroup.LayoutParams(-1, -1));
        refresher.setOnChildScrollUpCallback((parent, child) -> !refreshable || hidden || web.getScrollY() > 0);
        refresher.setOnRefreshListener(() -> send("refresh"));
        root.addView(refresher, new ViewGroup.LayoutParams(-1, -1));

        chrome = new FrameLayout(activity);
        chrome.setVisibility(View.GONE);
        root.addView(chrome, new ViewGroup.LayoutParams(-1, -1));

        bottom = new LinearLayout(activity);
        bottom.setGravity(Gravity.CENTER_VERTICAL);
        chrome.addView(bottom, new FrameLayout.LayoutParams(-1, dp(62), Gravity.BOTTOM));

        backHolder = new FrameLayout(activity);
        chrome.addView(backHolder, new FrameLayout.LayoutParams(dp(44), dp(44), Gravity.TOP | Gravity.START));
        actionRow = new LinearLayout(activity);
        chrome.addView(actionRow, new FrameLayout.LayoutParams(-2, dp(44), Gravity.TOP | Gravity.END));
        chrome.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> chrome.post(this::sendBars));

        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            typing = insets.isVisible(WindowInsetsCompat.Type.ime());
            int keyboard = typing ? insets.getInsets(WindowInsetsCompat.Type.ime()).bottom : 0;
            view.setPadding(safe.left, 0, safe.right, keyboard);
            safeText = css(safe.top) + ",0," + (typing ? 0 : css(safe.bottom)) + ",0";
            run("window.dukaInsets && window.dukaInsets('" + safeText + "')");
            placeChrome();
            return new WindowInsetsCompat.Builder(insets)
                .setInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(), Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .setVisible(WindowInsetsCompat.Type.ime(), false)
                .build();
        });
        ViewCompat.requestApplyInsets(root);

        activity.getOnBackPressedDispatcher().addCallback(activity, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                web.evaluateJavascript("window.dukaBack ? window.dukaBack(" + firstTab.isEmpty() + ") : false", handled -> {
                    if ("true".equals(handled)) return;
                    if (canGoBack) send("back");
                    else if (!firstTab.isEmpty() && !firstTab.equals(selected)) send(firstTab);
                    else activity.moveTaskToBack(true);
                });
            }
        });
    }

    private void placeChrome() {
        FrameLayout.LayoutParams low = (FrameLayout.LayoutParams) bottom.getLayoutParams();
        low.setMargins(dp(16), 0, dp(16), safe.bottom + dp(safe.bottom > dp(30) ? 6 : 12));
        bottom.setLayoutParams(low);
        FrameLayout.LayoutParams back = (FrameLayout.LayoutParams) backHolder.getLayoutParams();
        back.setMargins(dp(12), safe.top + dp(4), 0, 0);
        backHolder.setLayoutParams(back);
        FrameLayout.LayoutParams actions = (FrameLayout.LayoutParams) actionRow.getLayoutParams();
        actions.setMargins(0, safe.top + dp(4), dp(12), 0);
        actionRow.setLayoutParams(actions);
        refresher.setProgressViewOffset(true, safe.top, safe.top + dp(64));
        showChrome();
    }

    private void showChrome() {
        chrome.setVisibility(hidden ? View.GONE : View.VISIBLE);
        bottom.setVisibility(typing || tabsKey.isEmpty() || firstTab.isEmpty() ? View.GONE : View.VISIBLE);
        chrome.post(this::sendBars);
    }

    private void apply(JSONObject state) {
        if (state.has("openSettings")) {
            activity.startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + activity.getPackageName())));
            return;
        }
        if (state.has("tap")) {
            chrome.performHapticFeedback(android.view.HapticFeedbackConstants.CONTEXT_CLICK);
            return;
        }
        ready = true;
        eclipse = state.optBoolean("eclipse");
        dark = state.optBoolean("dark");
        hidden = state.optBoolean("hidden");
        canGoBack = state.optBoolean("back");
        refreshable = state.optBoolean("refreshable");
        selected = state.isNull("selected") ? "" : state.optString("selected");
        refresher.setColorSchemeColors(accent(), YELLOW);
        refresher.setProgressBackgroundColorSchemeColor(eclipse ? 0xFF3A2E21 : dark ? 0xFF05180F : Color.WHITE);
        boolean refreshing = state.optBoolean("refreshing");
        if (refresher.isRefreshing() != refreshing) refresher.setRefreshing(refreshing);

        JSONArray tabs = state.optJSONArray("tabs");
        if (tabs == null) tabs = new JSONArray();
        JSONObject first = tabs.optJSONObject(0);
        firstTab = first == null ? "" : first.optString("id");
        String nextTabs = tabs + selected + dark + eclipse;
        if (!nextTabs.equals(tabsKey)) {
            tabsKey = nextTabs;
            buildTabs(tabs);
        }
        JSONArray actions = state.optJSONArray("actions");
        if (actions == null) actions = new JSONArray();
        String nextBar = actions + "" + canGoBack + dark + eclipse;
        if (!nextBar.equals(barKey)) {
            barKey = nextBar;
            buildBar(actions);
        }
        showChrome();
    }

    private void buildTabs(JSONArray tabs) {
        bottom.removeAllViews();
        tabRow = new LinearLayout(activity);
        tabRow.setPadding(dp(4), dp(4), dp(4), dp(4));
        FrameLayout track = new FrameLayout(activity);
        pill = new View(activity);
        GradientDrawable shine = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            eclipse ? new int[] { 0x59FFB938, 0x24FFB938 } : dark ? new int[] { 0x4D5CE69C, 0x1F5CE69C } : new int[] { 0x1A127A4C, 0x2E127A4C }
        );
        shine.setCornerRadius(dp(27));
        shine.setStroke(Math.max(1, dp(0.75f)), eclipse ? 0x66FFC44A : dark ? 0x405CE69C : 0x24127A4C);
        pill.setBackground(shine);
        pill.setVisibility(View.INVISIBLE);
        track.addView(pill, new FrameLayout.LayoutParams(0, 0));
        track.addView(tabRow, new FrameLayout.LayoutParams(-1, -1));
        tabRow.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            if (r - l != or - ol || b - t != ob - ot) v.post(this::movePill);
        });
        bottom.addView(track, new LinearLayout.LayoutParams(0, -1, 1));
        for (int i = 0; i < tabs.length(); i++) {
            JSONObject tab = tabs.optJSONObject(i);
            if (tab == null) continue;
            if ("search".equals(tab.optString("id"))) {
                View search = roundButton("search", tab.optString("label"), tab.optString("symbol"), 0, dp(62), dp(27));
                if ("search".equals(selected)) tint(search, accent());
                LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(dp(62), dp(62));
                size.setMarginStart(dp(10));
                bottom.addView(search, size);
            } else {
                tabRow.addView(tabButton(tab), new LinearLayout.LayoutParams(0, -1, 1));
            }
        }
    }

    private void movePill() {
        View chosen = null;
        for (int i = 0; i < tabRow.getChildCount(); i++) {
            if (tabRow.getChildAt(i).isSelected()) chosen = tabRow.getChildAt(i);
        }
        if (chosen == null || chosen.getWidth() == 0) {
            pill.setVisibility(View.INVISIBLE);
            shownTab = selected;
            return;
        }
        FrameLayout.LayoutParams size = (FrameLayout.LayoutParams) pill.getLayoutParams();
        size.width = chosen.getWidth();
        size.height = chosen.getHeight();
        size.topMargin = chosen.getTop();
        pill.setLayoutParams(size);
        pill.setVisibility(View.VISIBLE);
        float to = chosen.getLeft();
        boolean moved = !selected.equals(shownTab);
        if (pillFrom < 0 || !moved) {
            pill.setTranslationX(to);
        } else {
            pill.setTranslationX(pillFrom);
            pill.animate().translationX(to).setDuration(380).setInterpolator(new OvershootInterpolator(0.9f)).start();
            View icon = ((ViewGroup) ((ViewGroup) chosen).getChildAt(0)).getChildAt(0);
            ObjectAnimator pop = ObjectAnimator.ofPropertyValuesHolder(
                icon,
                PropertyValuesHolder.ofFloat(View.SCALE_X, 0.78f, 1f),
                PropertyValuesHolder.ofFloat(View.SCALE_Y, 0.78f, 1f)
            );
            pop.setDuration(420);
            pop.setInterpolator(new OvershootInterpolator(2.4f));
            pop.start();
        }
        pillFrom = to;
        shownTab = selected;
    }

    private View tabButton(JSONObject tab) {
        String id = tab.optString("id");
        boolean chosen = id.equals(selected);
        FrameLayout button = button(id, tab.optString("label"), dp(27));
        button.setSelected(chosen);
        LinearLayout stack = new LinearLayout(activity);
        stack.setOrientation(LinearLayout.VERTICAL);
        stack.setGravity(Gravity.CENTER);
        ImageView icon = new ImageView(activity);
        String initials = tab.optString("initials");
        if (initials.isEmpty()) {
            icon.setImageDrawable(symbol(tab.optString("symbol")));
            icon.setImageTintList(ColorStateList.valueOf(chosen ? accent() : ink()));
        } else {
            icon.setImageDrawable(avatar(initials, tab.optString("photo")));
        }
        stack.addView(icon, new LinearLayout.LayoutParams(dp(26), dp(26)));
        TextView label = new TextView(activity);
        label.setText(tab.optString("label"));
        label.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 11);
        label.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        label.setTextColor(chosen ? accent() : ink());
        label.setMaxLines(1);
        label.setGravity(Gravity.CENTER);
        label.setIncludeFontPadding(false);
        LinearLayout.LayoutParams text = new LinearLayout.LayoutParams(-2, -2);
        text.topMargin = dp(2);
        stack.addView(label, text);
        button.addView(stack, new FrameLayout.LayoutParams(-1, -1));
        addBadge(button, tab.optInt("badge"), dp(16), dp(3));
        return button;
    }

    private void buildBar(JSONArray actions) {
        backHolder.removeAllViews();
        if (canGoBack) {
            FrameLayout back = button("back", activity.getString(R.string.back), dp(22));
            ImageView icon = new ImageView(activity);
            icon.setImageResource(R.drawable.sym_arrow_back);
            icon.setImageTintList(ColorStateList.valueOf(ink()));
            back.addView(icon, new FrameLayout.LayoutParams(dp(24), dp(24), Gravity.CENTER));
            backHolder.addView(back, new FrameLayout.LayoutParams(-1, -1));
        }
        actionRow.removeAllViews();
        for (int i = 0; i < actions.length(); i++) {
            JSONObject action = actions.optJSONObject(i);
            if (action == null) continue;
            LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(dp(44), dp(44));
            if (i > 0) size.setMarginStart(dp(8));
            actionRow.addView(roundButton(action.optString("id"), action.optString("label"), action.optString("symbol"), action.optInt("badge"), dp(44), dp(24)), size);
        }
    }

    private View roundButton(String id, String label, String symbol, int badge, int size, int iconSize) {
        FrameLayout button = button(id, label, size / 2);
        ImageView icon = new ImageView(activity);
        icon.setImageDrawable(symbol(symbol));
        icon.setImageTintList(ColorStateList.valueOf(ink()));
        button.addView(icon, new FrameLayout.LayoutParams(iconSize, iconSize, Gravity.CENTER));
        addBadge(button, badge, dp(10), dp(2));
        return button;
    }

    @SuppressLint("ClickableViewAccessibility")
    private FrameLayout button(String id, String label, int radius) {
        FrameLayout button = new FrameLayout(activity);
        GradientDrawable fill = new GradientDrawable();
        fill.setCornerRadius(radius);
        fill.setColor(Color.TRANSPARENT);
        GradientDrawable mask = new GradientDrawable();
        mask.setCornerRadius(radius);
        mask.setColor(Color.WHITE);
        button.setBackground(new RippleDrawable(ColorStateList.valueOf(eclipse ? 0x40FFC44A : dark ? 0x335CE69C : 0x22127A4C), fill, mask));
        button.setContentDescription(label);
        button.setClickable(true);
        button.setFocusable(true);
        button.setOnTouchListener((v, event) -> {
            int action = event.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN) {
                v.animate().scaleX(0.92f).scaleY(0.92f).setDuration(90).setInterpolator(new DecelerateInterpolator()).start();
            } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                v.animate().scaleX(1f).scaleY(1f).setDuration(320).setInterpolator(new OvershootInterpolator(2.2f)).start();
            }
            return false;
        });
        button.setOnClickListener(v -> {
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            send(id);
        });
        return button;
    }

    private void addBadge(FrameLayout parent, int count, int side, int top) {
        if (count <= 0) return;
        TextView badge = new TextView(activity);
        badge.setText(count > 99 ? "99+" : String.valueOf(count));
        badge.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 10);
        badge.setTypeface(Typeface.DEFAULT_BOLD);
        badge.setTextColor(YELLOW_INK);
        badge.setGravity(Gravity.CENTER);
        badge.setIncludeFontPadding(false);
        badge.setMinWidth(dp(17));
        badge.setPadding(dp(4), 0, dp(4), 0);
        GradientDrawable shape = new GradientDrawable();
        shape.setCornerRadius(dp(9));
        shape.setColor(YELLOW);
        badge.setBackground(shape);
        FrameLayout.LayoutParams place = new FrameLayout.LayoutParams(-2, dp(17), Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        place.topMargin = top;
        parent.addView(badge, place);
        badge.setTranslationX(side);
    }

    private void tint(View button, int color) {
        View child = ((ViewGroup) button).getChildAt(0);
        if (child instanceof ImageView) ((ImageView) child).setImageTintList(ColorStateList.valueOf(color));
    }

    private Drawable symbol(String name) {
        Integer id = SYMBOLS.get(name);
        return ResourcesCompat.getDrawable(activity.getResources(), id == null ? R.drawable.sym_grid_view : id, activity.getTheme());
    }

    private Drawable avatar(String initials, String url) {
        if (!url.equals(photoUrl)) {
            photoUrl = url;
            photo = null;
            if (url.startsWith("https://")) loadPhoto(url);
        }
        int size = dp(26);
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        float half = size / 2f;
        if (photo != null) {
            BitmapShader shader = new BitmapShader(photo, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            float scale = Math.max((float) size / photo.getWidth(), (float) size / photo.getHeight());
            Matrix matrix = new Matrix();
            matrix.setScale(scale, scale);
            matrix.postTranslate((size - photo.getWidth() * scale) / 2, (size - photo.getHeight() * scale) / 2);
            shader.setLocalMatrix(matrix);
            paint.setShader(shader);
            canvas.drawCircle(half, half, half, paint);
        } else {
            paint.setColor(0xFF127A4C);
            canvas.drawCircle(half, half, half, paint);
            paint.setColor(Color.WHITE);
            paint.setTypeface(Typeface.DEFAULT_BOLD);
            paint.setTextAlign(Paint.Align.CENTER);
            paint.setTextSize(dp(11));
            canvas.drawText(initials, half, half - (paint.ascent() + paint.descent()) / 2, paint);
        }
        return new BitmapDrawable(activity.getResources(), out);
    }

    private void loadPhoto(String url) {
        background.execute(() -> {
            try {
                HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(10000);
                byte[] data;
                try (InputStream in = connection.getInputStream()) {
                    data = readAll(in, 8 * 1024 * 1024);
                } finally {
                    connection.disconnect();
                }
                BitmapFactory.Options options = new BitmapFactory.Options();
                options.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(data, 0, data.length, options);
                options.inJustDecodeBounds = false;
                options.inSampleSize = Math.max(1, Math.min(options.outWidth, options.outHeight) / dp(52));
                Bitmap picture = BitmapFactory.decodeByteArray(data, 0, data.length, options);
                if (picture == null) return;
                activity.runOnUiThread(() -> {
                    if (!url.equals(photoUrl)) return;
                    photo = picture;
                    tabsKey = "";
                    run("window.dukaResend && window.dukaResend()");
                });
            } catch (IOException ignored) {
                photo = null;
            }
        });
    }

    private void sendBars() {
        JSONArray bars = new JSONArray();
        if (chrome.getVisibility() == View.VISIBLE) {
            if (bottom.getVisibility() == View.VISIBLE) {
                for (int i = 0; i < bottom.getChildCount(); i++) addBar(bars, bottom.getChildAt(i));
            }
            if (backHolder.getChildCount() > 0) addBar(bars, backHolder);
            for (int i = 0; i < actionRow.getChildCount(); i++) addBar(bars, actionRow.getChildAt(i));
        }
        String next = bars.toString();
        if (next.equals(sentBars)) return;
        sentBars = next;
        run("window.dukaBars && window.dukaBars(" + next + ")");
    }

    private void addBar(JSONArray bars, View view) {
        if (view.getWidth() == 0) return;
        int[] place = new int[2];
        int[] base = new int[2];
        view.getLocationInWindow(place);
        web.getLocationInWindow(base);
        bars.put(new JSONArray()
            .put(css(place[0] - base[0]))
            .put(css(place[1] - base[1]))
            .put(css(view.getWidth()))
            .put(css(view.getHeight())));
    }

    private void send(String id) {
        run("window.dukaShell && window.dukaShell(" + JSONObject.quote(id) + ")");
    }

    private void run(String script) {
        web.evaluateJavascript(script, null);
    }

    private int accent() {
        return eclipse ? 0xFFFFC44A : dark ? 0xFF5CE69C : 0xFF127A4C;
    }

    private int ink() {
        return dark ? Color.WHITE : 0xFF1C1C1E;
    }

    private int dp(float value) {
        return Math.round(value * density);
    }

    private int css(int pixels) {
        return (int) Math.ceil(pixels / density);
    }

    private String readAsset(String name) {
        try (InputStream in = activity.getAssets().open(name)) {
            return new String(readAll(in, 1024 * 1024), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] readAll(InputStream in, int most) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[16384];
        int count;
        while ((count = in.read(buffer)) > 0) {
            out.write(buffer, 0, count);
            if (out.size() > most) throw new IOException("Too large");
        }
        return out.toByteArray();
    }

    private void open(Intent intent, String title) {
        activity.runOnUiThread(() -> activity.startActivity(Intent.createChooser(intent, title)));
    }

    private final class Host {

        @JavascriptInterface
        public String insets() {
            return safeText;
        }

        @JavascriptInterface
        public void post(String message) {
            activity.runOnUiThread(() -> {
                if (refresher == null) return;
                try {
                    apply(new JSONObject(message));
                } catch (JSONException ignored) {
                    ready = true;
                }
            });
        }

        @JavascriptInterface
        public void barsReset() {
            activity.runOnUiThread(() -> {
                sentBars = "";
                if (chrome != null) sendBars();
            });
        }

        @JavascriptInterface
        public void share(String title, String text) {
            Intent intent = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
            if (!title.isEmpty()) intent.putExtra(Intent.EXTRA_SUBJECT, title);
            open(intent, title.isEmpty() ? null : title);
        }

        @JavascriptInterface
        public void shareFile(String name, String type, String data) {
            String clean = name.replaceAll("[^A-Za-z0-9._ -]", "_").replaceAll("^\\.+", "");
            File folder = new File(activity.getCacheDir(), "shared");
            if (!folder.isDirectory() && !folder.mkdirs()) return;
            File file = new File(folder, clean.isEmpty() ? "duka" : clean);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(Base64.decode(data, Base64.DEFAULT));
            } catch (IOException e) {
                return;
            }
            Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", file);
            Intent intent = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.setClipData(ClipData.newRawUri(clean, uri));
            open(intent, clean);
        }
    }
}
