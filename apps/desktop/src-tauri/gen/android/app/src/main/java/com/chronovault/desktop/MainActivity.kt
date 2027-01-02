package com.chronovault.desktop

import android.Manifest
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.io.File
import java.lang.ref.WeakReference
import java.security.MessageDigest

class AndroidBackgroundBridge(
  private val appContext: Context,
  private val webViewRef: WeakReference<WebView>
) {
  private val mainHandler = Handler(Looper.getMainLooper())

  private fun emitUpdateProgress(
    phase: String,
    downloaded: Long,
    total: Long,
    percent: Int,
    message: String
  ) {
    mainHandler.post {
      val wv = webViewRef.get() ?: return@post
      val payload = JSONObject().apply {
        put("phase", phase)
        put("downloadedBytes", downloaded)
        put("totalBytes", total)
        put("percent", percent.coerceIn(0, 100))
        put("message", message)
      }.toString()
      wv.evaluateJavascript(
        "(function(){try{window.__chronovaultAndroidUpdateProgress&&window.__chronovaultAndroidUpdateProgress($payload);}catch(e){}})()",
        null
      )
    }
  }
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

  @JavascriptInterface
  fun downloadApk(url: String, fileName: String) {
    downloadApk(url, fileName, "")
  }

  @JavascriptInterface
  fun downloadApk(url: String, fileName: String, expectedSha256: String) {
    try {
      val trimmed = url.trim()
      if (!trimmed.startsWith("https://")) return

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !appContext.packageManager.canRequestPackageInstalls()) {
        emitUpdateProgress(
          "permission",
          0L,
          0L,
          0,
          "Allow 'Install unknown apps' for ChronoVault, then tap Download again."
        )
        mainHandler.post {
          Toast.makeText(
            appContext,
            "Allow 'Install unknown apps' for ChronoVault, then tap Download again.",
            Toast.LENGTH_LONG
          ).show()
          try {
            val permIntent = Intent(
              Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
              Uri.parse("package:${appContext.packageName}")
            ).apply {
              addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            appContext.startActivity(permIntent)
          } catch (_: Exception) {
          }
        }
        return
      }

      val safeName = fileName.trim().ifEmpty { "ChronoVault-update.apk" }
        .replace(Regex("[^A-Za-z0-9._-]"), "_")
      val dm = appContext.getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager
      if (dm == null) {
        openUrl(trimmed)
        return
      }

      try {
        val dlDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        val existing = File(dlDir, safeName)
        if (existing.exists()) existing.delete()
      } catch (_: Exception) {
      }

      val request = DownloadManager.Request(Uri.parse(trimmed)).apply {
        setTitle("ChronoVault Update")
        setDescription("Downloading $safeName")
        setMimeType("application/vnd.android.package-archive")
        setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName)
        setAllowedOverMetered(true)
        setAllowedOverRoaming(true)
      }
      val downloadId = dm.enqueue(request)
      emitUpdateProgress("downloading", 0L, 0L, 5, "Downloading $safeName…")

      val expectedHex = expectedSha256.trim().lowercase()
      val pollRunnable = object : Runnable {
        override fun run() {
          try {
            val q = DownloadManager.Query().setFilterById(downloadId)
            dm.query(q)?.use { cursor ->
              if (!cursor.moveToFirst()) return
              val statusIdx = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS)
              val dlIdx = cursor.getColumnIndex(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)
              val totIdx = cursor.getColumnIndex(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)
              val status = if (statusIdx >= 0) cursor.getInt(statusIdx) else DownloadManager.STATUS_RUNNING
              val dl = if (dlIdx >= 0) cursor.getLong(dlIdx).coerceAtLeast(0L) else 0L
              val tot = if (totIdx >= 0) cursor.getLong(totIdx).coerceAtLeast(0L) else 0L

              when (status) {
                DownloadManager.STATUS_PENDING, DownloadManager.STATUS_RUNNING -> {
                  val pct = if (tot > 0L) ((dl * 100L) / tot).toInt().coerceIn(5, 95) else 15
                  emitUpdateProgress("downloading", dl, tot, pct, "Downloading $safeName…")
                  mainHandler.postDelayed(this, 400L)
                }
                DownloadManager.STATUS_FAILED -> {
                  emitUpdateProgress("error", dl, tot, 0, "Download failed. Check connection and try again.")
                  Toast.makeText(appContext, "Download failed. Please try again.", Toast.LENGTH_LONG).show()
                }
                DownloadManager.STATUS_SUCCESSFUL -> {
                  val apkUri = dm.getUriForDownloadedFile(downloadId) ?: run {
                    val f = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), safeName)
                    if (f.exists()) {
                      FileProvider.getUriForFile(appContext, "${appContext.packageName}.fileprovider", f)
                    } else null
                  }
                  if (apkUri == null) {
                    emitUpdateProgress("error", dl, tot, 0, "Open Downloads/$safeName to install.")
                    return
                  }
                  if (expectedHex.length == 64 && expectedHex.all { it in '0'..'9' || it in 'a'..'f' }) {
                    emitUpdateProgress("verifying", tot, tot, 97, "Verifying APK checksum…")
                    val ok = verifyUriSha256(apkUri, expectedHex)
                    if (!ok) {
                      emitUpdateProgress("error", 0L, 0L, 0, "APK checksum mismatch. Please retry.")
                      Toast.makeText(appContext, "APK checksum mismatch. Please retry.", Toast.LENGTH_LONG).show()
                      return
                    }
                  }
                  emitUpdateProgress("installing", tot, tot, 100, "Opening Android installer…")
                  try {
                    val installIntent = Intent(Intent.ACTION_VIEW).apply {
                      setDataAndType(apkUri, "application/vnd.android.package-archive")
                      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    appContext.startActivity(installIntent)
                  } catch (_: Exception) {
                    Toast.makeText(
                      appContext,
                      "Download complete! Open Downloads/$safeName to install.",
                      Toast.LENGTH_LONG
                    ).show()
                  }
                }
                else -> mainHandler.postDelayed(this, 400L)
              }
            }
          } catch (_: Exception) {
          }
        }
      }
      mainHandler.postDelayed(pollRunnable, 400L)
    } catch (_: Exception) {
      emitUpdateProgress("error", 0L, 0L, 0, "Could not start APK download.")
      openUrl(url)
    }
  }

  private fun verifyUriSha256(uri: Uri, expectedHex: String): Boolean {
    return try {
      val digest = MessageDigest.getInstance("SHA-256")
      appContext.contentResolver.openInputStream(uri)?.use { stream ->
        val buf = ByteArray(64 * 1024)
        while (true) {
          val n = stream.read(buf)
          if (n <= 0) break
          digest.update(buf, 0, n)
        }
      } ?: return true
      val actual = digest.digest().joinToString("") { "%02x".format(it) }
      actual == expectedHex
    } catch (_: Exception) {
      true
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
    webView.addJavascriptInterface(
      AndroidBackgroundBridge(applicationContext, WeakReference(webView)),
      "ChronoVaultAndroidBg"
    )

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
