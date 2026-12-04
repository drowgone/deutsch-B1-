package uz.deutschb1.mobile

import android.app.*
import android.content.*
import android.os.Build

/** Android owns the deadline even if WebView timers are suspended. */
class BreakAlarm : BroadcastReceiver() {
    companion object {
        var foreground = false
        private const val ID = 25
        private fun prefs(c: Context) = c.getSharedPreferences("break-alarm", Context.MODE_PRIVATE)
        private fun manager(c: Context) = c.getSystemService(NotificationManager::class.java)
        fun clear(c: Context) = manager(c).cancel(ID)

        fun schedule(c: Context, end: Long, last: Boolean, enabled: Boolean) {
            val p = prefs(c)
            val previous = p.getLong("end",0)
            val alarm = c.getSystemService(AlarmManager::class.java)
            val intent = PendingIntent.getBroadcast(c,ID,Intent(c,BreakAlarm::class.java),PendingIntent.FLAG_IMMUTABLE)
            if (!enabled || end<=0) {
                if(enabled && previous>0 && previous<=System.currentTimeMillis()) deliver(c)
                if(!enabled || foreground)clear(c)
                p.edit().remove("end").apply()
                alarm.cancel(intent)
                return
            }
            if(p.getLong("delivered",0)==end)return
            p.edit().putLong("end",end).putBoolean("last",last).apply()
            if(end<=System.currentTimeMillis()){deliver(c);return}
            clear(c)
            try {
                if(Build.VERSION.SDK_INT<31 || alarm.canScheduleExactAlarms()){
                    alarm.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,end,intent)
                    return
                }
            } catch (_: SecurityException) {}
            alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,end,intent)
        }

        private fun deliver(c:Context){
            val p=prefs(c)
            val end=p.getLong("end",0)
            if(end<=0 || end>System.currentTimeMillis() || end==p.getLong("delivered",0))return
            p.edit().putLong("delivered",end).apply()
            val nm=manager(c)
            if(foreground || !nm.areNotificationsEnabled())return
            nm.createNotificationChannel(NotificationChannel("focus","Dars taymeri",NotificationManager.IMPORTANCE_HIGH))
            val open=PendingIntent.getActivity(c,ID,Intent(c,MainActivity::class.java),PendingIntent.FLAG_IMMUTABLE)
            val text=if(p.getBoolean("last",false)) "Barcha sikllar yakunlandi." else "Ilovaga qayting va keyingi siklni boshlash uchun ekranga teging."
            nm.notify(ID,Notification.Builder(c,"focus").setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setVisibility(Notification.VISIBILITY_PRIVATE).setContentTitle("Pomodoro · Tanaffus tugadi")
                .setContentText(text).setStyle(Notification.BigTextStyle().bigText(text))
                .setContentIntent(open).setAutoCancel(true).build())
        }
    }
    override fun onReceive(context:Context,intent:Intent){ deliver(context) }
}
