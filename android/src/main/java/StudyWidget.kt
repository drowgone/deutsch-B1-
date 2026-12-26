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
import org.json.JSONArray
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
    srs("SRS takrorlash","Navbatni ko‘ring va bugun ko‘rilgan kartalarni belgilang",SrsWidget::class.java),
    builder("Gap konstruktori","Gapdagi bo‘sh joyni to‘ldiring",BuilderWidget::class.java);

    val design: WidgetDesign get() = when(this) {
        daily -> WidgetDesign.DAILY
        flashcards -> WidgetDesign.FLASH
        articles -> WidgetDesign.ARTICLE
        match -> WidgetDesign.MATCH
        spell -> WidgetDesign.SPELL
        quiz -> WidgetDesign.QUIZ
        srs -> WidgetDesign.SRS
        builder -> WidgetDesign.BUILDER
    }
    val taller get() = this == match || this == quiz
    fun layout(compact: Boolean) = when(this) {
        daily -> R.layout.widget_daily
        flashcards -> R.layout.widget_flash
        articles -> R.layout.widget_article
        match -> if(compact) R.layout.widget_match_compact else R.layout.widget_match
        spell -> R.layout.widget_spell
        quiz -> if(compact) R.layout.widget_quiz_compact else R.layout.widget_quiz
        srs -> R.layout.widget_srs
        builder -> R.layout.widget_builder
    }
    fun background(night: Boolean, translucent: Boolean): Int = if (translucent) when(this) {
        daily -> if(night) R.drawable.widget_daily_dark_glass else R.drawable.widget_daily_light_glass
        flashcards -> if(night) R.drawable.widget_flash_dark_glass else R.drawable.widget_flash_light_glass
        articles -> if(night) R.drawable.widget_article_dark_glass else R.drawable.widget_article_light_glass
        match -> if(night) R.drawable.widget_match_dark_glass else R.drawable.widget_match_light_glass
        spell -> if(night) R.drawable.widget_spell_dark_glass else R.drawable.widget_spell_light_glass
        quiz -> if(night) R.drawable.widget_quiz_dark_glass else R.drawable.widget_quiz_light_glass
        srs -> if(night) R.drawable.widget_srs_dark_glass else R.drawable.widget_srs_light_glass
        builder -> if(night) R.drawable.widget_builder_dark_glass else R.drawable.widget_builder_light_glass
    } else when(this) {
        daily -> if(night) R.drawable.widget_daily_dark else R.drawable.widget_daily_light
        flashcards -> if(night) R.drawable.widget_flash_dark else R.drawable.widget_flash_light
        articles -> if(night) R.drawable.widget_article_dark else R.drawable.widget_article_light
        match -> if(night) R.drawable.widget_match_dark else R.drawable.widget_match_light
        spell -> if(night) R.drawable.widget_spell_dark else R.drawable.widget_spell_light
        quiz -> if(night) R.drawable.widget_quiz_dark else R.drawable.widget_quiz_light
        srs -> if(night) R.drawable.widget_srs_dark else R.drawable.widget_srs_light
        builder -> if(night) R.drawable.widget_builder_dark else R.drawable.widget_builder_light
    }
    fun ids(c: Context) = AppWidgetManager.getInstance(c).getAppWidgetIds(ComponentName(c,receiver))
}

internal data class WidgetPrefs(val theme: String = "", val level: String = "",
                                val difficulty: String = "", val translation: Boolean = true,
                                val reverse: Boolean = false, val translucent: Boolean = false)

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
        return WidgetPrefs(s.optString("theme"),s.optString("level"),s.optString("difficulty"),s.optBoolean("translation",true),s.optBoolean("reverse",false),s.optBoolean("translucent",false))
    }
    fun save(c: Context,id: Int,s: WidgetPrefs) {
        val value = JSONObject().put("theme",s.theme).put("level",s.level)
            .put("difficulty",s.difficulty).put("translation",s.translation).put("reverse",s.reverse).put("translucent",s.translucent)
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

    private fun previewWords(g: Game): List<Entry> = if (g == Game.builder) listOf(
        Entry("demo1","Heute lerne ich Deutsch.","Bugun nemis tilini o‘rganaman.","","A1","oson",""),
        Entry("demo2","Wir lesen das Buch.","Biz kitobni o‘qiymiz.","","A1","oson","")
    ) else listOf(
        Entry("demo1","Haus","uy","das","A1","oson",""),
        Entry("demo2","Reise","sayohat","die","A1","oson",""),
        Entry("demo3","Bahnhof","vokzal","der","A1","oson","")
    )

    // A null tap renders a read-only preview without changing this instance.
    fun draw(c: Context,g: Game,id: Int,s: WidgetPrefs,tap: String? = null): RemoteViews {
        val preview = tap == null
        val size = if (preview) Bundle.EMPTY else AppWidgetManager.getInstance(c).getAppWidgetOptions(id)
        val compact = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 275) < 220 ||
            size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, if(g.taller) 220 else 155) < 205
        val short = !preview && size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 275) < 230
        val v = RemoteViews(c.packageName,g.layout(compact))
        val p = prefs(c)
        val old = if (preview) JSONObject() else JSONObject(p.getString("round$id","{}")!!)
        val day = LocalDate.now()
        val sameDay = old.optString("day") == day.toString()
        val all = items(c,g).ifEmpty { if(preview) previewWords(g) else emptyList() }
        val eligible = eligible(all,g.name,s.level,s.difficulty,day)
        val daily = g == Game.daily
        val reviewed = linkedSetOf<String>()
        if (g == Game.srs && sameDay) old.optJSONArray("reviewed")?.let { arr ->
            repeat(arr.length().coerceAtMost(5000)) { i -> arr.optString(i).takeIf { it.isNotEmpty() }?.let(reviewed::add) }
        }
        var pool = if (g == Game.srs) eligible.filterNot { it.id in reviewed } else eligible
        val advance = if (daily) !sameDay else tap == "next"
        val selectionDay = day.plusDays(g.ordinal*17L)
        var word = pick(pool,old.optString("key"),selectionDay,advance)
        fun selection(entry: Entry) = round(g.name,entry,pool,s.reverse)
        var r = word?.let(::selection)
        val same = !advance && old.optString("key") == word?.id && old.optInt("hash") == r?.hashCode()
        var result = if (same && tap != "reset") old.optString("result") else ""
        var selected = if (same && tap != "reset") old.optString("chosen") else ""
        var score = if(g == Game.quiz && sameDay) WidgetScore(old.optInt("correct"),old.optInt("answered")) else WidgetScore()
        var options = r?.let { visibleChoices(it,if(g.taller && compact) 2 else 3) }.orEmpty()
        if (same && tap == "flip" && options.isEmpty()) result = if (result.isEmpty()) "show" else ""
        val answer = tap?.toIntOrNull()?.let { options.getOrNull(it) }
        if (same && result.isEmpty() && answer != null && r != null) {
            selected = answer
            val ok = answer == r.answer
            result = if(ok) "✓" else "✕"
            if (g == Game.quiz) score = score.answer(ok)
        }
        if (g == Game.srs && same && tap == "reviewed" && result == "show" && word != null) {
            reviewed.add(word.id)
            pool = eligible.filterNot { it.id in reviewed }
            word = pick(pool,"",selectionDay,false)
            r = word?.let(::selection)
            result = ""
            selected = ""
            options = emptyList()
        }
        if (!preview) {
            val value = JSONObject().put("key",word?.id.orEmpty()).put("day",day.toString())
                .put("result",result).put("chosen",selected).put("hash",r?.hashCode() ?: 0)
            if (g == Game.quiz) value.put("correct",score.correct).put("answered",score.answered)
            if (g == Game.srs) value.put("reviewed",JSONArray(reviewed.toList()))
            if (value.toString() != old.toString()) p.edit().putString("round$id",value.toString()).apply()
        }

        val night = dark(c,s.theme)
        val ink = if (night) Color.WHITE else 0xff0f172a.toInt()
        val faint = if (night) 0xffcbd5e1.toInt() else 0xff475569.toInt()
        val green = if (night) 0xff86efac.toInt() else 0xff166534.toInt()
        val red = if (night) 0xfffda4af.toInt() else 0xff9f1239.toInt()
        val accent = g.design.accent(night)
        val chip = if(night) R.drawable.widget_chip_dark else R.drawable.widget_chip_light
        v.setInt(android.R.id.background,"setBackgroundResource",g.background(night,s.translucent))
        if (g == Game.flashcards || g == Game.builder) {
            val inner = if (s.translucent) {
                if(night) R.drawable.widget_panel_dark_glass else R.drawable.widget_panel_light_glass
            } else if(night) R.drawable.widget_chip_dark else R.drawable.widget_paper_light
            v.setInt(R.id.w_canvas,"setBackgroundResource",inner)
        }
        if (g == Game.quiz) v.setInt(R.id.w_meta,"setBackgroundResource",chip)
        if (g == Game.srs) v.setInt(R.id.w_rail,"setBackgroundResource",chip)
        v.setInt(R.id.w_mark,"setBackgroundResource",chip)
        v.setTextColor(R.id.w_mark,accent)
        v.setTextColor(R.id.w_title,ink)
        v.setTextColor(R.id.w_badge,accent)
        v.setTextColor(R.id.w_setup,faint)
        v.setTextColor(R.id.w_prompt,ink)
        v.setTextColor(R.id.w_detail,when(result){"✓"->green;"✕"->red;else->faint})
        v.setTextColor(R.id.w_meta,faint)
        v.setTextColor(R.id.w_next,accent)
        v.setTextViewText(R.id.w_mark,g.design.symbol)
        v.setTextViewText(R.id.w_title,if(short) g.design.title else g.title)
        v.setContentDescription(R.id.w_title,g.title + " · Ilovada ochish")
        v.setTextViewText(R.id.w_badge,word?.level?.substringBefore('.')?.takeIf { it.length == 2 } ?: "DE")
        fun open(view: Int, setup: Boolean = false) {
            if (preview) return
            val intent = if (setup) Intent(c,WidgetSettings::class.java) else Intent(c,MainActivity::class.java).setAction(OPEN)
            v.setOnClickPendingIntent(view,PendingIntent.getActivity(c,id,
                intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id),flags))
        }
        fun click(view: Int,action: String) {
            if (preview) return
            val intent = Intent(c,g.receiver).setAction(TAP + action).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id)
            v.setOnClickPendingIntent(view,PendingIntent.getBroadcast(c,id,intent,flags))
        }
        open(R.id.w_setup,true)
        listOf(R.id.w_title,R.id.w_mark,R.id.w_badge).forEach { open(it) }
        val meta = when(g) {
            Game.daily -> "KUNLIK LUG‘AT"
            Game.flashcards -> if(s.reverse) "O‘zbekcha → nemischa" else "Nemischa → o‘zbekcha"
            Game.articles -> "Otning artikli"
            Game.match -> "O‘zbekcha → nemischa"
            Game.spell -> "Nemischa imlo"
            Game.quiz -> "${score.correct} / ${score.answered}"
            Game.srs -> pool.size.toString()
            Game.builder -> "Jumlani to‘ldiring"
        }
        v.setTextViewText(R.id.w_meta,meta)
        if(g == Game.quiz || g == Game.srs) {
            v.setTextColor(R.id.w_meta,accent)
            v.setContentDescription(R.id.w_meta, if(g == Game.quiz)
                "${score.correct} ta to‘g‘ri javob, jami ${score.answered} ta" else "${pool.size} ta karta navbatda")
        }
        v.setViewVisibility(R.id.w_row,if (word == null) View.GONE else View.VISIBLE)
        if (word == null || r == null) {
            v.setTextViewText(R.id.w_prompt,when {
                all.isEmpty() -> "Lug‘atni yuklash uchun ilovani oching"
                g == Game.srs -> "Bugun bu vidjetda navbat tugadi"
                else -> "Mos mashq yo‘q"
            })
            v.setTextViewText(R.id.w_detail,if(all.isEmpty()) "Ilovadan dars va so‘zlar keladi." else
                if(g == Game.srs) "To‘liq takrorlash jadvali ilovada." else "Filtrlarni o‘zgartirib ko‘ring.")
            v.setTextViewText(R.id.w_next,"Ochish ↗")
            open(R.id.w_prompt,all.isNotEmpty() && g != Game.srs)
            open(R.id.w_next)
            return v
        }

        val revealed = result.isNotEmpty()
        val prompt = when {
            (g == Game.flashcards || g == Game.srs) && revealed -> r.solution
            g == Game.builder && revealed -> word.de
            else -> r.question
        }
        val detail = when {
            daily -> if (s.translation != revealed) word.uz else "Tarjima yashirilgan"
            (g == Game.flashcards || g == Game.srs) && revealed -> r.question
            g == Game.builder && revealed -> word.uz
            else -> g.design.feedback(result,r,word).ifBlank { g.design.instruction }
        }
        v.setTextViewText(R.id.w_prompt,prompt)
        v.setTextViewText(R.id.w_detail,detail)
        if (options.isEmpty()) click(R.id.w_prompt,"flip") else open(R.id.w_prompt)
        val captions = when {
            daily -> listOf(if (s.translation != revealed) "Yashirish" else "Tarjimani ko‘rish")
            g == Game.srs && revealed -> listOf("Ko‘rib chiqildi")
            (g == Game.flashcards || g == Game.srs) && !revealed -> listOf(if(g==Game.flashcards)"Ag‘darish" else "Javobni ko‘rish")
            g == Game.flashcards && revealed -> listOf("Savolga qaytish")
            options.isEmpty() -> listOf(if(revealed) "Savolga qaytish" else "Javobni ko‘rish")
            else -> options
        }
        buttons.forEachIndexed { index,view ->
            val option=captions.getOrNull(index)
            v.setViewVisibility(view,if(option==null) View.GONE else View.VISIBLE)
            if(option!=null) {
                val correct = options.isNotEmpty() && revealed && option == r.answer
                val incorrect = result == "✕" && option == selected
                val prefix = when { correct -> "✓ "; incorrect -> "✕ "; else -> "" }
                v.setInt(view,"setBackgroundResource",chip)
                v.setTextColor(view,when {
                    correct -> green
                    incorrect -> red
                    g == Game.articles -> when(option) {
                        "der" -> if(night) 0xff93c5fd.toInt() else 0xff1e40af.toInt()
                        "die" -> if(night) 0xfffda4af.toInt() else 0xff9f1239.toInt()
                        else -> green
                    }
                    options.isEmpty() -> accent
                    else -> ink
                })
                v.setTextViewText(view,prefix+option)
                v.setContentDescription(view,if(correct) "To‘g‘ri javob: $option" else
                    if(incorrect) "Noto‘g‘ri javob: $option" else option)
                click(view,when {
                    g == Game.srs && revealed -> "reviewed"
                    options.isEmpty() -> "flip"
                    revealed -> "noop"
                    else -> index.toString()
                })
            }
        }
        val nextLabel = when {
            daily -> "Ochish ↗"
            g == Game.srs -> "O‘tkazish →"
            else -> "Keyingi →"
        }
        v.setTextViewText(R.id.w_next,nextLabel)
        v.setContentDescription(R.id.w_next,if(daily) "So‘zni ilovada ochish" else if(g==Game.srs) "Kartani o‘tkazish" else "Keyingi mashq")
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
            action in setOf(Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED, Intent.ACTION_MY_PACKAGE_REPLACED) ->
                onUpdate(c,AppWidgetManager.getInstance(c),mode.ids(c))
            else -> super.onReceive(c,intent)
        }
    }
}
