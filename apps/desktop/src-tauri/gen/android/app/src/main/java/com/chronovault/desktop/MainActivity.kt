package com.chronovault.desktop

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class AndroidBackgroundBridge(private val appContext: Context) {
  @JavascriptInterface
  fun start(title: String, detail: String) {
    IndexingForegroundService.start(appContext, title, detail)
  }

  @JavascriptInterface
  fun update(title: String, detail: String, current: Int, total: Int) {
    IndexingForegroundService.update(appContext, title, detail, current, total)
  }

  @JavascriptInterface
  fun stop() {
    IndexingForegroundService.stop(appContext)
  }

  @JavascriptInterface
  fun openUrl(url: String) {
    try {
      val trimmed = url.trim()
      if (!trimmed.startsWith("https://")) return
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse(trimmed)).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      appContext.startActivity(intent)
    } catch (_: Exception) {
    }
  }
}

class MainActivity : TauriActivity() {
  private var requestedStorageOnce = false
  private var requestedNotifOnce = false

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    val rootView = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(rootView) { view, windowInsets ->
      val bars = windowInsets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      windowInsets
    }
    ensureStoragePermissions()
    ensureNotificationPermission()
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(AndroidBackgroundBridge(applicationContext), "ChronoVaultAndroidBg")

    // LIFO callback runs before WryActivity's default back handler so Android edge-swipe
    // and hardware Back cleanly close modals, drawers, Loupe, or selections instead of exiting.
    val backCallback = object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        webView.evaluateJavascript(
          "(function(){try{return !!(window.__chronovaultHandleBack && window.__chronovaultHandleBack());}catch(e){return false;}})()"
        ) { result ->
          if (result != "true") {
            runOnUiThread {
              moveTaskToBack(true)
            }
          }
        }
      }
    }
    onBackPressedDispatcher.addCallback(this, backCallback)
  }

  private fun ensureNotificationPermission() {
    if (requestedNotifOnce) return
    requestedNotifOnce = true
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
        ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1002)
      }
    }
  }

  private fun ensureStoragePermissions() {
    if (requestedStorageOnce) return
    requestedStorageOnce = true

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      if (!Environment.isExternalStorageManager()) {
        try {
          val intent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION).apply {
            data = Uri.parse("package:$packageName")
          }
          startActivity(intent)
        } catch (_: Exception) {
          try {
            startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
          } catch (_: Exception) {
            // Fall back to app-private storage if the device restricts settings intents
          }
        }
      }
    } else {
      val needed = arrayOf(
        Manifest.permission.READ_EXTERNAL_STORAGE,
        Manifest.permission.WRITE_EXTERNAL_STORAGE
      ).filter {
        ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
      }
      if (needed.isNotEmpty()) {
        ActivityCompat.requestPermissions(this, needed.toTypedArray(), 1001)
      }
    }
  }
}
