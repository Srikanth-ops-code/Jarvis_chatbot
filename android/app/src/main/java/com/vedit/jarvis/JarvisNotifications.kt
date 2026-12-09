package com.vedit.jarvis

import android.app.Notification
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject

/**
 * JARVIS message reader.
 *
 * Keeps the most recent message notifications from WhatsApp, Instagram, Telegram and SMS
 * (only on the phone, only in memory) so you can ask "read my WhatsApp messages" or
 * "who sent me reels". Nothing is stored on disk or sent anywhere except to you.
 */
class JarvisNotifications : NotificationListenerService() {

    companion object {
        @Volatile var instance: JarvisNotifications? = null

        val WATCH = mapOf(
            "com.whatsapp" to "whatsapp", "com.whatsapp.w4b" to "whatsapp",
            "com.instagram.android" to "instagram", "org.telegram.messenger" to "telegram",
            "com.samsung.android.messaging" to "sms", "com.google.android.apps.messaging" to "sms",
        )

        private val recent = ArrayList<JSONObject>()

        @Synchronized
        fun remember(items: List<JSONObject>) {
            for (item in items) {
                recent.removeAll { it.optString("id") == item.optString("id") }
                recent.add(0, item)
            }
            while (recent.size > 80) recent.removeAt(recent.size - 1)
        }

        /** Newest first; app = whatsapp|instagram|telegram|sms|all; filter = word the text must contain. */
        @Synchronized
        fun snapshot(app: String, filter: String): JSONArray {
            instance?.let { svc ->
                try {
                    svc.activeNotifications?.forEach { remember(svc.parse(it)) }
                } catch (e: Exception) {
                    // the system may refuse while rebinding; use what we have
                }
            }
            val out = JSONArray()
            recent.filter { (app == "all" || it.optString("app") == app) &&
                    (filter.isBlank() || it.optString("text").contains(filter, ignoreCase = true)) }
                .sortedByDescending { it.optLong("time") }
                .take(12)
                .forEach { out.put(it) }
            return out
        }
    }

    override fun onListenerConnected() {
        instance = this
        try {
            activeNotifications?.forEach { remember(parse(it)) }
        } catch (e: Exception) {
            // ignore
        }
    }

    override fun onListenerDisconnected() {
        instance = null
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn != null) remember(parse(sbn))
    }

    private fun item(app: String, chat: String, sender: String, text: String, time: Long): JSONObject =
        JSONObject().put("app", app).put("chat", chat).put("sender", sender).put("text", text).put("time", time)
            .put("id", "$app|$chat|$sender|$time|$text".hashCode().toString())

    fun parse(sbn: StatusBarNotification): List<JSONObject> {
        val app = WATCH[sbn.packageName] ?: return emptyList()
        val n = sbn.notification ?: return emptyList()
        if ((n.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return emptyList()
        val ex: Bundle = n.extras ?: return emptyList()
        val title = (ex.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)
            ?: ex.getCharSequence(Notification.EXTRA_TITLE))?.toString() ?: ""
        val out = ArrayList<JSONObject>()

        @Suppress("DEPRECATION")
        val messages = ex.getParcelableArray(Notification.EXTRA_MESSAGES)
        if (messages != null && messages.isNotEmpty()) {
            for (m in messages.takeLast(6)) {
                val b = m as? Bundle ?: continue
                val text = b.getCharSequence("text")?.toString() ?: continue
                val sender = b.getCharSequence("sender")?.toString() ?: title
                out.add(item(app, title, sender, text, b.getLong("time", sbn.postTime)))
            }
        } else {
            val text = (ex.getCharSequence(Notification.EXTRA_BIG_TEXT)
                ?: ex.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: return emptyList()
            if (text.isBlank()) return emptyList()
            out.add(item(app, title, title, text, sbn.postTime))
        }
        return out
    }
}
