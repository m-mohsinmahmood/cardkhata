package com.mohsin.cardkhata;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.mohsin.cardkhata.sms.CardKhataPlugin;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Local plugins must be registered before the bridge starts.
        registerPlugin(CardKhataPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
