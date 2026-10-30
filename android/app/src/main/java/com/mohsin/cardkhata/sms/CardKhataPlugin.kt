package com.mohsin.cardkhata.sms

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.lang.ref.WeakReference

/**
 * The one native plugin CardKhata owns (PLAN.md "Tech stack"): SMS capture and
 * the Android settings the app needs. Registered in MainActivity.
 */
@CapacitorPlugin(
    name = "CardKhata",
    permissions = [
        Permission(alias = "sms", strings = [Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS]),
        Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS]),
    ],
)
class CardKhataPlugin : Plugin() {
    private val queue by lazy { SmsQueue(SharedPrefsStore(context)) }
    private val config by lazy { NativeConfig(context) }

    override fun load() {
        current = WeakReference(this)
        Notifications.createChannels(context)
        DailyScanWorker.schedule(context)
        ReminderWorker.schedule(context)
    }

    /** Settings the receiver and workers need when the app isn't running. */
    @PluginMethod
    fun configure(call: PluginCall) {
        call.getString("keyword")?.takeIf { it.isNotBlank() }?.let { config.keyword = it }
        call.getInt("reminderWeekday")?.let { config.reminderWeekday = it }
        call.getInt("reminderHour")?.let { config.reminderHour = it }
        call.getBoolean("remindersEnabled")?.let { config.remindersEnabled = it }
        call.getString("dbFileName")?.let { config.dbFileName = it }
        DailyScanWorker.schedule(context)
        ReminderWorker.schedule(context)
        call.resolve()
    }

    /** Bank messages in the inbox received at or after `since` (ms), multipart-joined. */
    @PluginMethod
    fun scanInbox(call: PluginCall) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            call.reject("SMS permission not granted", "NO_PERMISSION")
            return
        }
        val since = call.getLong("since") ?: 0L
        try {
            val found = InboxScanner.scan(context, since, config.keyword)
            config.lastScanAt = System.currentTimeMillis()
            call.resolve(JSObject().put("messages", toJs(found)))
        } catch (e: Exception) {
            call.reject("Inbox scan failed: ${e.message}", "SCAN_FAILED", e)
        }
    }

    /** Messages captured while the app was closed (or by the daily worker). */
    @PluginMethod
    fun getQueue(call: PluginCall) {
        call.resolve(JSObject().put("messages", toJs(queue.all())))
    }

    @PluginMethod
    fun ackQueue(call: PluginCall) {
        val keys = call.getArray("keys")?.toList<String>() ?: emptyList()
        queue.ack(keys)
        call.resolve()
    }

    @PluginMethod
    fun requestSms(call: PluginCall) {
        if (getPermissionState("sms") == PermissionState.GRANTED) {
            call.resolve(permissionResult())
        } else {
            requestPermissionForAlias("sms", call, "permissionsDone")
        }
    }

    @PluginMethod
    fun requestNotifications(call: PluginCall) {
        if (android.os.Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(permissionResult())
        } else {
            requestPermissionForAlias("notifications", call, "permissionsDone")
        }
    }

    @PermissionCallback
    private fun permissionsDone(call: PluginCall) {
        call.resolve(permissionResult())
    }

    /** SMS, notifications and the battery exemption in one call (Settings health check). */
    @PluginMethod
    fun status(call: PluginCall) {
        call.resolve(permissionResult())
    }

    private fun permissionResult(): JSObject {
        val pm = context.getSystemService(PowerManager::class.java)
        val notifications = if (android.os.Build.VERSION.SDK_INT < 33) "granted" else getPermissionState("notifications").toString()
        return JSObject()
            .put("sms", getPermissionState("sms").toString())
            .put("notifications", notifications)
            .put("batteryExempt", pm?.isIgnoringBatteryOptimizations(context.packageName) == true)
            .put("queueSize", queue.all().size)
    }

    /** App info screen: where "Allow restricted settings" and the SMS permission live. */
    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        call.resolve()
    }

    /** System dialog asking to exempt CardKhata from battery optimisation. */
    @SuppressLint("BatteryLife")
    @PluginMethod
    fun requestBatteryExemption(call: PluginCall) {
        val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(intent)
        } catch (e: Exception) {
            context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        call.resolve()
    }

    /** Opens the Splitwise app, or splitwise.com when it isn't installed. */
    @PluginMethod
    fun openSplitwise(call: PluginCall) {
        val launch = context.packageManager.getLaunchIntentForPackage(SPLITWISE_PACKAGE)
        val intent = launch ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://secure.splitwise.com/"))
        try {
            context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            call.resolve(JSObject().put("opened", true).put("app", launch != null))
        } catch (e: Exception) {
            call.resolve(JSObject().put("opened", false).put("app", false))
        }
    }

    private fun authenticators(): Int =
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        } else {
            BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        }

    /** True when the phone has a fingerprint or a screen-lock PIN/pattern to check against. */
    @PluginMethod
    fun canAuthenticate(call: PluginCall) {
        val result = BiometricManager.from(context).canAuthenticate(authenticators())
        call.resolve(JSObject().put("available", result == BiometricManager.BIOMETRIC_SUCCESS))
    }

    /** App lock: fingerprint, or the phone's PIN / pattern as a fallback. */
    @PluginMethod
    fun authenticate(call: PluginCall) {
        val act = activity as? FragmentActivity
        if (act == null) {
            call.reject("No activity to show the prompt", "NO_ACTIVITY")
            return
        }
        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Unlock CardKhata")
            .setSubtitle(call.getString("reason") ?: "Your card spending stays private")
            .setAllowedAuthenticators(authenticators())
            .build()
        act.runOnUiThread {
            val prompt = BiometricPrompt(
                act,
                ContextCompat.getMainExecutor(context),
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        call.resolve(JSObject().put("success", true))
                    }

                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                        call.resolve(JSObject().put("success", false).put("error", errString.toString()))
                    }
                },
            )
            prompt.authenticate(info)
        }
    }

    private fun toJs(list: List<CapturedSms>): JSArray = JSArray().also { arr ->
        list.forEach { arr.put(JSObject.fromJSONObject(it.toJson())) }
    }

    internal fun emitLiveCapture() {
        notifyListeners("smsCaptured", JSObject().put("queueSize", queue.all().size), true)
    }

    companion object {
        const val SPLITWISE_PACKAGE = "com.Splitwise.SplitwiseMobile"
        private var current: WeakReference<CardKhataPlugin>? = null

        /** Called by the receiver: if the app is open, tell it to drain the queue now. */
        fun onLiveCapture() {
            current?.get()?.emitLiveCapture()
        }
    }
}
