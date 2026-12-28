package com.executor.videostudio;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.executor.pro.WhisperLocalPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GpuExportPlugin.class);
        registerPlugin(WhisperLocalPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
