package com.dukashoppers.app;

import android.os.Bundle;
import android.os.SystemClock;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final long LONGEST_SPLASH = 8000;

    private DukaShell shell;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        long started = SystemClock.elapsedRealtime();
        SplashScreen.installSplashScreen(this).setKeepOnScreenCondition(() ->
            (shell == null || !shell.isReady()) && SystemClock.elapsedRealtime() - started < LONGEST_SPLASH
        );
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (bridge != null) shell.attach();
    }

    @Override
    protected void load() {
        shell = new DukaShell(this);
        shell.prepare(findViewById(com.getcapacitor.android.R.id.webview));
        super.load();
    }
}
