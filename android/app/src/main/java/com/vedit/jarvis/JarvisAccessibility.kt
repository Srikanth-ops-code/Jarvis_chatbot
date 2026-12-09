package com.vedit.jarvis

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * JARVIS auto-send.
 *
 * Only active right after you said "yes" to sending a WhatsApp message. It waits for WhatsApp
 * to open the chat with your message already typed, checks the text box holds exactly that
 * message, and presses Send once. It ignores every other app and does nothing otherwise.
 */
class JarvisAccessibility : AccessibilityService() {

    data class PendingSend(val message: String, val expiresAt: Long)

    companion object {
        @Volatile var instance: JarvisAccessibility? = null
        @Volatile var pending: PendingSend? = null
        @Volatile var onResult: ((Boolean, String) -> Unit)? = null

        fun isOn(): Boolean = instance != null

        fun finish(ok: Boolean, reason: String) {
            if (pending == null) return
            pending = null
            onResult?.invoke(ok, reason)
        }
    }

    override fun onServiceConnected() {
        instance = this
    }

    override fun onUnbind(intent: Intent?): Boolean {
        instance = null
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        instance = null
        super.onDestroy()
    }

    override fun onInterrupt() {}

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val job = pending ?: return
        if (System.currentTimeMillis() > job.expiresAt) {
            finish(false, "timeout")
            return
        }
        val pkg = event?.packageName?.toString() ?: return
        if (!pkg.startsWith("com.whatsapp")) return
        val root = rootInActiveWindow ?: return

        // Only send if the box holds exactly the message you approved.
        val entry = root.findAccessibilityNodeInfosByViewId("$pkg:id/entry").firstOrNull()
        if (entry != null) {
            val typed = entry.text?.toString()?.trim() ?: ""
            if (normalize(typed) != normalize(job.message)) return
        }
        val send = root.findAccessibilityNodeInfosByViewId("$pkg:id/send").firstOrNull()
            ?: findByDescription(root, "send")
            ?: return
        val button = clickableParent(send) ?: return
        if (button.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            finish(true, "sent")
        }
    }

    private fun normalize(s: String): String = s.replace(Regex("\\s+"), " ").trim()

    private fun clickableParent(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        var n = node
        var hops = 0
        while (n != null && !n.isClickable && hops < 5) {
            n = n.parent
            hops++
        }
        return if (n != null && n.isClickable) n else null
    }

    private fun findByDescription(node: AccessibilityNodeInfo?, want: String, depth: Int = 0): AccessibilityNodeInfo? {
        if (node == null || depth > 30) return null
        if (node.contentDescription?.toString()?.equals(want, ignoreCase = true) == true) return node
        for (i in 0 until node.childCount) {
            findByDescription(node.getChild(i), want, depth + 1)?.let { return it }
        }
        return null
    }
}
