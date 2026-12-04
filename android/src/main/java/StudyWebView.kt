package uz.deutschb1.mobile

import android.content.Context
import android.graphics.Rect
import android.view.*
import android.webkit.WebView

// Keep Chromium's selection handles and floating toolbar on the same action mode.
class StudyWebView(context: Context) : WebView(context) {
    override fun startActionMode(callback: ActionMode.Callback, type: Int): ActionMode? {
        if (type != ActionMode.TYPE_FLOATING || hitTestResult?.type == HitTestResult.EDIT_TEXT_TYPE)
            return super.startActionMode(callback, type)
        val listen = View.generateViewId()
        val more = View.generateViewId()
        val wrapped = object : ActionMode.Callback2() {
            private fun addItems(menu: Menu): Boolean {
                if (menu.findItem(listen) != null) return false
                menu.add(Menu.NONE, listen, 0, "Tinglash").setShowAsAction(MenuItem.SHOW_AS_ACTION_ALWAYS)
                menu.add(Menu.NONE, more, 1, "Deutsch B1").setShowAsAction(MenuItem.SHOW_AS_ACTION_IF_ROOM)
                return true
            }
            override fun onCreateActionMode(mode: ActionMode, menu: Menu): Boolean {
                if (!callback.onCreateActionMode(mode, menu)) return false
                addItems(menu)
                return true
            }
            override fun onPrepareActionMode(mode: ActionMode, menu: Menu): Boolean {
                val changed = callback.onPrepareActionMode(mode, menu)
                return addItems(menu) || changed
            }
            override fun onActionItemClicked(mode: ActionMode, item: MenuItem): Boolean {
                if (item.itemId != listen && item.itemId != more)
                    return callback.onActionItemClicked(mode, item)
                // Finishing first would collapse the range before JS could read it.
                evaluateJavascript("window.androidSelectionAction?.(${item.itemId == listen})") {
                    mode.finish()
                }
                return true
            }
            override fun onDestroyActionMode(mode: ActionMode) = callback.onDestroyActionMode(mode)
            override fun onGetContentRect(mode: ActionMode, view: View, rect: Rect) {
                if (callback is ActionMode.Callback2) callback.onGetContentRect(mode, view, rect)
                else super.onGetContentRect(mode, view, rect)
            }
        }
        return super.startActionMode(wrapped, type)
    }
}
