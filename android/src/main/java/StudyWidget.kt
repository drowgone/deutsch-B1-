package uz.deutschb1.mobile

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.time.LocalDate

class DailyWidget : StudyWidget()
class FlashcardsWidget : StudyWidget()
class ArticlesWidget : StudyWidget()
class MatchWidget : StudyWidget()
class SpellWidget : StudyWidget()
class QuizWidget : StudyWidget()
class SrsWidget : StudyWidget()
class BuilderWidget : StudyWidget()

internal enum class Game(val title: String, val hint: String, val receiver: Class<out StudyWidget>) {
    daily("Kun so‘zi","Har kuni yangi so‘z va tarjima",DailyWidget::class.java),
    flashcards("Fleshkartalar","Kartani ag‘darib, javobni tekshiring",FlashcardsWidget::class.java),
    articles("Artikllar","To‘g‘ri artiklni tanlang",ArticlesWidget::class.java),
    match("Juftlik topish","Nemischa juftini toping",MatchWidget::class.java),
    spell("Yozib yodlash","Tushib qolgan harfni toping",SpellWidget::class.java),
    quiz("Tezkor test","To‘g‘ri tarjimani tanlang",QuizWidget::class.java),
    srs("SRS takrorlash","Navbati kelgan kartalarni ko‘ring",SrsWidget::class.java),
    builder("Gap konstruktori","Gapdagi bo‘sh joyni to‘ldiring",BuilderWidget::class.java);

    val shortTitle get() = when(this){
        flashcards -> "Karta"
        match -> "Juftlik"
        spell -> "Yozish"
        quiz -> "Test"
        builder -> "Gap"
        srs -> "SRS"
        else -> title
    }
    fun ids(c: Context) = AppWidgetManager.getInstance(c).getAppWidgetIds(ComponentName(c,receiver))
}

internal data class WidgetPrefs(val theme: String = "", val level: String = "",
                                val difficulty: String = "", val translation: Boolean = true)

internal object StudyCards {
    const val OPEN = "uz.deutschb1.mobile.OPEN_WIDGET"
    const val TAP = "uz.deutschb1.mobile.WIDGET."
    private const val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    private val buttons = listOf(R.id.w_one,R.id.w_two,R.id.w_three)
    private var parsed: Map<String,List<Entry>>? = null

    private fun prefs(c: Context) = c.getSharedPreferences("study_widgets",0)
    private fun library(c: Context) = c.getSharedPreferences("widget_library",0)
    fun game(c: Context,id: Int): Game? {
        val component = AppWidgetManager.getInstance(c).getAppWidgetInfo(id)?.provider
        return Game.entries.find { ComponentName(c,it.receiver) == component }
    }
    fun sync(c: Context, snapshot: String) {
        val p = library(c)
        if (snapshot == p.getString("snapshot",null)) return
        val obj = JSONObject(snapshot)
        p.edit().putString("snapshot",snapshot).putString("theme",obj.optString("theme")).apply()
        parsed = null
        Game.entries.forEach { g -> g.ids(c).forEach { update(c,g,it) } }
    }
    fun items(c: Context,g: Game): List<Entry> {
        if (parsed == null) {
            val data = JSONObject(library(c).getString("snapshot","{}")!!)
            parsed = listOf("words","sentences").associateWith { key ->
                val rows = data.optJSONArray(key)
                List(rows?.length() ?: 0) { i ->
                    val row = rows!!.getJSONArray(i)
                    Entry(row.optString(0),row.optString(1),row.optString(2),row.optString(3),
                        row.optString(4),row.optString(5),row.optString(6))
                }
            }
        }
        return parsed!!.getValue(if (g == Game.builder) "sentences" else "words")
    }
    fun settings(c: Context,id: Int): WidgetPrefs {
        val s = JSONObject(prefs(c).getString("settings$id","{}")!!)
        return WidgetPrefs(s.optString("theme"),s.optString("level"),s.optString("difficulty"),s.optBoolean("translation",true))
    }
    fun save(c: Context,id: Int,s: WidgetPrefs) {
        val value = JSONObject().put("theme",s.theme).put("level",s.level)
            .put("difficulty",s.difficulty).put("translation",s.translation)
        prefs(c).edit().putString("settings$id",value.toString()).apply()
    }
    fun delete(c: Context,id: Int) { prefs(c).edit().remove("settings$id").remove("round$id").apply() }
    fun dark(c: Context,theme: String = "") = when (theme.ifEmpty { library(c).getString("theme","system")!! }) {
        "light" -> false
        "dark" -> true
        else -> c.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    }

    fun target(c: Context,id: Int): String? {
        val mode = game(c,id) ?: return null
        val key = JSONObject(prefs(c).getString("round$id","{}")!!).optString("key")
        return JSONObject().put("mode",mode.name).put("key",key).toString()
    }
    fun update(c: Context,g: Game,id: Int,tap: String = "") {
        val widget = draw(c,g,id,settings(c,id),tap)
        AppWidgetManager.getInstance(c).updateAppWidget(id,widget)
    }

    // A null tap renders a read-only preview without changing this instance.
    fun draw(c: Context,g: Game,id: Int,s: WidgetPrefs,tap: String? = null): RemoteViews {
        val v = RemoteViews(c.packageName,R.layout.study_widget)
        val p = prefs(c)
        val old = JSONObject(p.getString("round$id","{}")!!)
        val day = LocalDate.now()
        val all = items(c,g)
        val pool = eligible(all,g.name,s.level,s.difficulty,day)
        val daily = g == Game.daily
        val advance = if (daily) old.optString("day") != day.toString() else tap == "next"
        val word = pick(pool,old.optString("key"),day.plusDays(g.ordinal*17L),advance)
        val compact = tap != null && AppWidgetManager.getInstance(c).getAppWidgetOptions(id)
            .getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH,300) < 255
        val night = dark(c,s.theme)
        val ink = if (night) Color.WHITE else 0xff0f172a.toInt()
        val faint = if (night) 0xffcbd5e1.toInt() else 0xff475569.toInt()
        v.setInt(android.R.id.background,"setBackgroundResource",if(night) R.drawable.widget_paper_dark else R.drawable.widget_paper_light)
        v.setTextColor(R.id.w_title,faint)
        v.setTextColor(R.id.w_setup,faint)
        v.setTextColor(R.id.w_prompt,ink)
        v.setTextViewText(R.id.w_title,if(compact) g.shortTitle else g.title)
        v.setContentDescription(R.id.w_title,g.title + " · Ilovada ochish")
        v.setTextViewText(R.id.w_badge,word?.level?.substringBefore('.')?.takeIf { it.length == 2 } ?: "DE")
        fun open(view: Int, setup: Boolean = false) {
            if (tap == null) return
            val intent = if (setup) Intent(c,WidgetSettings::class.java) else Intent(c,MainActivity::class.java).setAction(OPEN)
            v.setOnClickPendingIntent(view,PendingIntent.getActivity(c,id,
                intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id),flags))
        }
        fun click(view: Int,action: String) {
            if (tap == null) return
            val intent = Intent(c,g.receiver).setAction(TAP + action).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id)
            v.setOnClickPendingIntent(view,PendingIntent.getBroadcast(c,id,intent,flags))
        }
        open(R.id.w_setup,true)
        open(R.id.w_title)
        open(R.id.w_badge)
        open(R.id.w_prompt)
        v.setViewVisibility(R.id.w_row,if (word == null) View.GONE else View.VISIBLE)
        if (word == null) {
            v.setTextViewText(R.id.w_prompt, when {
                all.isEmpty() -> "Lug‘atni yuklash uchun ilovani oching"
                g == Game.srs -> "Takrorlash uchun karta yo‘q"
                else -> "Mos mashq yo‘q. Filtrni o‘zgartiring."
            })
            if (all.isNotEmpty()) open(R.id.w_prompt,true)
            return v
        }
        val r = round(g.name,word,pool)
        val same = !advance && old.optString("key") == word.id && old.optInt("hash") == r.hashCode()
        var result = if (same && tap != null && tap != "reset") old.optString("result") else ""
        if (same && tap == "flip") result = if (result.isEmpty()) "show" else ""
        val answer = tap?.toIntOrNull()?.let { r.options.getOrNull(it) }
        if (same && result.isEmpty() && answer != null) result = if (answer == r.answer) "✓" else "✕"
        if (tap != null) {
            val value = JSONObject().put("key",word.id).put("day",day.toString())
                .put("result",result).put("hash",r.hashCode()).toString()
            if (value != old.toString()) p.edit().putString("round$id",value).apply()
        }
        val revealed = result.isNotEmpty()
        val options = when {
            daily -> listOf(if (s.translation != revealed) word.uz else "Tarjimasi")
            result == "✓" -> listOf("✓  To‘g‘ri")
            result == "✕" -> listOf("✕  Xato")
            revealed -> listOf("Savolga qaytish")
            r.options.isEmpty() -> listOf("Javobni ko‘rish")
            else -> r.options
        }
        val prompt = when {
            g == Game.builder && revealed -> word.de
            g == Game.builder && compact && "___" in r.question -> r.question.split(' ').let {
                val gap = it.indexOf("___")
                it.drop((gap-2).coerceAtLeast(0)).take(5).joinToString(" ")
            }
            !daily && revealed -> r.solution
            else -> r.question
        }
        v.setTextViewText(R.id.w_prompt,prompt)
        if (r.options.isEmpty()) click(R.id.w_prompt,"flip")
        buttons.forEachIndexed { i,view ->
            v.setViewVisibility(view,if (i < options.size) View.VISIBLE else View.GONE)
            if (i < options.size) {
                v.setInt(view,"setBackgroundResource",if(night) R.drawable.widget_chip_dark else R.drawable.widget_chip_light)
                v.setTextColor(view,when(result){
                    "✓" -> if(night) 0xff6ee7b7.toInt() else 0xff047857.toInt()
                    "✕" -> if(night) 0xfffda4af.toInt() else 0xffbe123c.toInt()
                    else -> ink
                })
                v.setTextViewText(view,options[i])
                click(view,if (revealed || r.options.isEmpty()) "flip" else i.toString())
            }
        }
        v.setContentDescription(R.id.w_next,if(daily) "So‘zni ilovada ochish" else "Keyingi mashq")
        v.setTextViewText(R.id.w_next,if(daily) "↗" else "→")
        if (daily) open(R.id.w_next) else click(R.id.w_next,"next")
        return v
    }
}

abstract class StudyWidget : AppWidgetProvider() {
    private val mode get() = Game.entries.first { it.receiver == javaClass }
    override fun onUpdate(c: Context,m: AppWidgetManager,ids: IntArray) {
        ids.forEach { StudyCards.update(c,mode,it) }
    }
    override fun onDeleted(c: Context,ids: IntArray) { ids.forEach { StudyCards.delete(c,it) } }
    override fun onAppWidgetOptionsChanged(c: Context,m: AppWidgetManager,id: Int,options: Bundle) {
        StudyCards.update(c,mode,id)
    }
    override fun onReceive(c: Context,intent: Intent) {
        val action = intent.action.orEmpty()
        when {
            action.startsWith(StudyCards.TAP) -> {
                val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,0)
                if (StudyCards.game(c,id) == mode) StudyCards.update(c,mode,id,action.removePrefix(StudyCards.TAP))
            }
            action == Intent.ACTION_TIME_CHANGED || action == Intent.ACTION_TIMEZONE_CHANGED ->
                onUpdate(c,AppWidgetManager.getInstance(c),mode.ids(c))
            else -> super.onReceive(c,intent)
        }
    }
}
