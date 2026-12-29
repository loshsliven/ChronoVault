package com.chronovault.desktop

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/**
 * Keeps ChronoVault's Rust photo-indexing, hashing, and thumbnail threads running
 * at full speed when the user minimizes the app or turns off the screen on Android.
 */
class IndexingForegroundService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null
  private var lastUpdateMs: Long = 0L
  private val mainHandler = Handler(Looper.getMainLooper())
  private val autoStopRunnable = Runnable { stopSelfCleanly() }

  private fun stopSelfCleanly() {
    mainHandler.removeCallbacks(autoStopRunnable)
    releaseWakeLock()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
    stopSelf()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    createNotificationChannel()
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    stopSelfCleanly()
    super.onTaskRemoved(rootIntent)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_STOP -> {
        stopSelfCleanly()
        return START_NOT_STICKY
      }
      ACTION_UPDATE -> {
        mainHandler.removeCallbacks(autoStopRunnable)
        val current = intent.getIntExtra(EXTRA_CURRENT, 0)
        val total = intent.getIntExtra(EXTRA_TOTAL, 0)
        val now = System.currentTimeMillis()
        if (now - lastUpdateMs >= 450L || (total > 0 && current >= total)) {
          lastUpdateMs = now
          val title = intent.getStringExtra(EXTRA_TITLE) ?: "ChronoVault Indexing"
          val detail = intent.getStringExtra(EXTRA_DETAIL) ?: "Analyzing photos in background…"
          val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
          nm.notify(NOTIFICATION_ID, buildNotification(title, detail, current, total))
        }
        if (total > 0 && current >= total) {
          mainHandler.postDelayed(autoStopRunnable, 2000L)
        }
        return START_STICKY
      }
      else -> {
        mainHandler.removeCallbacks(autoStopRunnable)
        val title = intent?.getStringExtra(EXTRA_TITLE) ?: "ChronoVault Indexing"
        val detail = intent?.getStringExtra(EXTRA_DETAIL) ?: "Analyzing & indexing photos in background…"
        acquireWakeLock()
        val notification = buildNotification(title, detail, 0, 0)
        try {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
              NOTIFICATION_ID,
              notification,
              ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
            )
          } else {
            startForeground(NOTIFICATION_ID, notification)
          }
        } catch (_: Exception) {
          // Graceful fallback if OS restricts foreground start
        }
        return START_STICKY
      }
    }
  }

  override fun onDestroy() {
    mainHandler.removeCallbacks(autoStopRunnable)
    releaseWakeLock()
    super.onDestroy()
  }

  private fun acquireWakeLock() {
    if (wakeLock?.isHeld == true) return
    try {
      val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
      wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ChronoVault::IndexingWakeLock").apply {
        setReferenceCounted(false)
        // 2-hour safety cap so WakeLock can never leak indefinitely
        acquire(2L * 60L * 60L * 1000L)
      }
    } catch (_: Exception) {
      // Ignore if device blocks wake locks
    }
  }

  private fun releaseWakeLock() {
    try {
      if (wakeLock?.isHeld == true) {
        wakeLock?.release()
      }
    } catch (_: Exception) {
      // Ignore
    }
    wakeLock = null
  }

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Background Photo Indexing",
        NotificationManager.IMPORTANCE_LOW,
      ).apply {
        description = "Shows progress while ChronoVault indexes or thumbnails photos in the background."
        setShowBadge(false)
      }
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.createNotificationChannel(channel)
    }
  }

  private fun buildNotification(title: String, detail: String, current: Int, total: Int): Notification {
    val openIntent = Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val pendingIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags)

    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle(title)
      .setContentText(detail)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setContentIntent(pendingIntent)
      .setPriority(NotificationCompat.PRIORITY_LOW)

    if (total > 0) {
      builder.setProgress(total, current.coerceIn(0, total), false)
    } else {
      builder.setProgress(0, 0, true)
    }
    return builder.build()
  }

  companion object {
    private const val CHANNEL_ID = "chronovault_indexing"
    private const val NOTIFICATION_ID = 4091
    const val ACTION_START = "com.chronovault.desktop.action.INDEX_START"
    const val ACTION_UPDATE = "com.chronovault.desktop.action.INDEX_UPDATE"
    const val ACTION_STOP = "com.chronovault.desktop.action.INDEX_STOP"
    const val EXTRA_TITLE = "title"
    const val EXTRA_DETAIL = "detail"
    const val EXTRA_CURRENT = "current"
    const val EXTRA_TOTAL = "total"

    fun start(context: Context, title: String, detail: String) {
      try {
        val intent = Intent(context, IndexingForegroundService::class.java).apply {
          action = ACTION_START
          putExtra(EXTRA_TITLE, title)
          putExtra(EXTRA_DETAIL, detail)
        }
        ContextCompat.startForegroundService(context, intent)
      } catch (_: Exception) {
        // Ignore if OS denies foreground service start
      }
    }

    fun update(context: Context, title: String, detail: String, current: Int, total: Int) {
      try {
        val intent = Intent(context, IndexingForegroundService::class.java).apply {
          action = ACTION_UPDATE
          putExtra(EXTRA_TITLE, title)
          putExtra(EXTRA_DETAIL, detail)
          putExtra(EXTRA_CURRENT, current)
          putExtra(EXTRA_TOTAL, total)
        }
        context.startService(intent)
      } catch (_: Exception) {
        // Ignore
      }
    }

    fun stop(context: Context) {
      try {
        val intent = Intent(context, IndexingForegroundService::class.java).apply {
          action = ACTION_STOP
        }
        context.startService(intent)
      } catch (_: Exception) {
        // Ignore
      }
    }
  }
}
