package app.aibusinessmanager.ledger

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import android.os.Handler
import android.os.Looper
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.util.UUID

class PaymentAlerts : NotificationListenerService() {
    companion object {
        const val EXTRA = "review_id"
        private const val CHANNEL = "incoming_payment_review"
        private const val TTL = 15 * 60 * 1000L
        private val sources = setOf(
            "com.phonepe.app", "com.phonepe.app.business", "net.one97.paytm", "com.paytm.business",
            "com.google.android.apps.nbu.paisa.user", "com.google.android.apps.nbu.paisa.merchant"
        )
        private val incoming = Regex(
            """(?:payment\s+)?received\s+(?:₹|INR|Rs\.?)\s*[\d,]+(?:\.\d{1,2})?\s+from\s+[\p{L}\p{M} .'’-]{1,100}(?:\s+\(?\+?\d{10,15}\)?)?(?:\s+(?:UTR|ref)[: ]+[a-z0-9_-]{6,64})?\.?""",
            RegexOption.IGNORE_CASE
        )
        private data class Alert(val owner: String, val text: String, val created: Long)
        private val pending = linkedMapOf<String, Alert>()
        private fun prefs(context: Context) = context.getSharedPreferences("payment_review", Context.MODE_PRIVATE)
        fun owner(context: Context) = prefs(context).getString("owner", null)

        @Synchronized fun configure(context: Context, owner: String?) {
            pending.clear()
            prefs(context).edit().putString("owner", owner).apply()
            context.getSystemService(NotificationManager::class.java).cancelAll()
        }

        @Synchronized fun take(id: String, owner: String): String? {
            val alert = pending[id] ?: return null
            if (alert.owner != owner || SystemClock.elapsedRealtime() - alert.created > TTL) return null
            pending.remove(id)
            return alert.text
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        if (sbn.packageName !in sources || sbn.isOngoing) return
        val owner = owner(this) ?: return
        val manager = getSystemService(NotificationManager::class.java)
        if (!manager.areNotificationsEnabled()) return
        val extras = sbn.notification.extras
        val text = listOf(Notification.EXTRA_TITLE, Notification.EXTRA_TEXT)
            .mapNotNull { extras.getCharSequence(it)?.toString()?.trim() }
            .firstOrNull { it.length <= 300 && incoming.matches(it) } ?: return
        val id = UUID.randomUUID().toString()
        synchronized(Companion) {
            val now = SystemClock.elapsedRealtime()
            pending.entries.removeAll { now - it.value.created > TTL }
            if (pending.values.any { it.text == text && now - it.created < 30_000 }) return
            if (pending.size >= 25) pending.remove(pending.keys.first())
            pending[id] = Alert(owner, text, now)
        }
        Handler(Looper.getMainLooper()).postDelayed({
            synchronized(Companion) { pending.remove(id) }
        }, TTL)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Payment review", NotificationManager.IMPORTANCE_DEFAULT))
        val open = Intent(this, MainActivity::class.java).setAction(id).putExtra(EXTRA, id)
        val tap = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT)
        val notification = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.mark)
            .setContentTitle("Review a possible payment")
            .setContentText("Open your ledger to verify the credit and choose an invoice.")
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setTimeoutAfter(TTL)
            .setAutoCancel(true)
            .setContentIntent(tap)
            .build()
        manager.notify(id, 1, notification)
    }
}
