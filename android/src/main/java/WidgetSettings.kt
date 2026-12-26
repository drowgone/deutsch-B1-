package uz.deutschb1.mobile

import android.app.Activity
import android.app.AlertDialog
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.*

abstract class WidgetScreen : Activity() {
    protected lateinit var page: LinearLayout
    protected val slate = 0xff0f172a.toInt()
    protected val amber = 0xfffbbf24.toInt()
    private val night by lazy { StudyCards.dark(this) }
    protected val ink get() = if(night) Color.WHITE else slate
    protected val hint get() = if(night) 0xffcbd5e1.toInt() else 0xff475569.toInt()
    protected val paper get() = if(night) slate else Color.WHITE
    protected fun dp(n:Int) = (resources.displayMetrics.density*n+.5f).toInt()
    protected fun surface(color:Int) = RippleDrawable(ColorStateList.valueOf(0x4094a3b8),GradientDrawable().apply {
        cornerRadius=dp(16).toFloat()
        setColor(color)
    },null)
    protected fun label(title:String,size:Int=16,color:Int=ink) = TextView(this).apply {
        text=title
        textSize=size.toFloat()
        setTextColor(color)
        gravity=Gravity.CENTER_VERTICAL
        typeface=Typeface.create(if(size>=16) "sans-serif-medium" else "sans-serif",Typeface.NORMAL)
    }
    protected fun space(n:Int=10) { page.addView(Space(this),1,dp(n)) }
    protected fun row() = LinearLayout(this).apply {
        gravity=Gravity.CENTER_VERTICAL
        background=surface(paper)
        setPadding(dp(16),dp(10),dp(14),dp(10))
        minimumHeight=dp(54)
        page.addView(this,-1,-2)
        space(8)
    }
    protected fun screen(title:String,subtitle:String) {
        val bg=if(night) 0xff020617.toInt() else 0xfff1f5f9.toInt()
        window.statusBarColor=bg
        window.navigationBarColor=bg
        window.decorView.systemUiVisibility=if(night) 0 else View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        val scroll=ScrollView(this)
        scroll.setBackgroundColor(bg)
        page=LinearLayout(this).apply {
            orientation=LinearLayout.VERTICAL
            setPadding(dp(16),dp(10),dp(16),dp(24))
        }
        scroll.addView(page)
        setContentView(scroll)
        val head=LinearLayout(this).apply { gravity=Gravity.CENTER_VERTICAL }
        head.addView(label("‹",30).apply { contentDescription="Orqaga";setOnClickListener { finish() } },dp(44),dp(48))
        head.addView(label(title,23))
        page.addView(head)
        space()
        page.addView(label(subtitle,14,hint))
        space(16)
    }
    override fun onCreate(savedInstanceState:Bundle?) {
        setTheme(if(night) R.style.WidgetNight else R.style.WidgetDay)
        super.onCreate(savedInstanceState)
    }
}

class WidgetGallery : WidgetScreen() {
    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        screen("Vidjetlar","Ko‘rinishini tekshirish uchun vidjet nomini bosing. + orqali bosh ekranga qo‘shing.")
        val manager=AppWidgetManager.getInstance(this)
        for(g in Game.entries) {
            val card=row()
            val accent=g.design.accent(StudyCards.dark(this))
            card.addView(label(g.design.symbol,19,accent).apply {
                gravity=Gravity.CENTER
                background=surface(if(StudyCards.dark(this@WidgetGallery)) 0xff1e293b.toInt() else 0xfff1f5f9.toInt())
            },dp(38),dp(38))
            val text=LinearLayout(this).apply {
                setPadding(dp(11),0,dp(8),0)
                orientation=LinearLayout.VERTICAL
                addView(label(g.title))
                addView(label(g.hint,13,hint))
            }
            card.addView(text,LinearLayout.LayoutParams(0,-2,1f))
            fun requestPin() {
                val extras=Bundle().apply {
                    putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW,StudyCards.draw(this@WidgetGallery,g,0,WidgetPrefs()))
                }
                if (!manager.isRequestPinAppWidgetSupported ||
                    !manager.requestPinAppWidget(ComponentName(this,g.receiver),extras,null)) {
                    AlertDialog.Builder(this).setTitle(g.title)
                        .setMessage("Bosh ekrandagi bo‘sh joyni bosib turing. Vidjetlar → Deutsch B1 → ${g.title} ni tanlang.")
                        .setPositiveButton("Tushunarli",null).show()
                }
            }
            card.addView(label("+",22,slate).apply {
                background=surface(amber);gravity=Gravity.CENTER;contentDescription="${g.title} vidjetini qo‘shish"
                setOnClickListener { requestPin() }
            },dp(44),dp(44))
            card.setOnClickListener {
                val frame=FrameLayout(this)
                frame.setPadding(dp(10),dp(8),dp(10),0)
                val views=StudyCards.draw(this,g,0,WidgetPrefs())
                frame.addView(views.apply(this,frame),FrameLayout.LayoutParams(-1,dp(if(g.taller)242 else 177)))
                AlertDialog.Builder(this).setTitle(g.title).setView(frame)
                    .setPositiveButton("Bosh ekranga qo‘shish") { _,_ -> requestPin() }
                    .setNegativeButton("Yopish",null).show()
            }
        }
        page.addView(label("Vidjetdagi qisqa mashqlar ilova baholarini o‘zgartirmaydi. To‘liq mashqni ochish uchun vidjet sarlavhasini bosing.",14,hint))
    }
}

class WidgetSettings : WidgetScreen() {
    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        val id=intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,0)
        val g=StudyCards.game(this,id) ?: run { finish();return }
        val reply=Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id)
        setResult(RESULT_CANCELED,reply)
        val original=StudyCards.settings(this,id)
        var s=original
        screen(g.title,"Bu sozlamalar faqat shu vidjetga tegishli.")
        val preview=FrameLayout(this).apply {
            setPadding(dp(5),dp(5),dp(5),dp(5))
        }
        page.addView(preview,-1,dp(if(g.taller)248 else 177))
        fun show() {
            val night=StudyCards.dark(this,s.theme)
            preview.background=GradientDrawable(GradientDrawable.Orientation.TL_BR,
                if(night) intArrayOf(0xff553c61.toInt(),0xff193e47.toInt())
                else intArrayOf(0xffe5c9d6.toInt(),0xff9dc1d5.toInt())).apply { cornerRadius=dp(18).toFloat() }
            preview.removeAllViews()
            preview.addView(StudyCards.draw(this,g,id,s).apply(this,preview),-1,-1)
        }
        show()
        space(20)
        fun select(name:String,options:Map<String,String>,value:String,change:(String)->Unit){
            val card=row()
            val choices=options.keys.toList()
            var current=choices.indexOf(value).coerceAtLeast(0)
            card.addView(label(name),LinearLayout.LayoutParams(0,-2,1f))
            val choice=label(options[value].orEmpty()+"  ›",14,hint)
            card.addView(choice)
            card.setOnClickListener {
                AlertDialog.Builder(this).setTitle(name).setSingleChoiceItems(options.values.toTypedArray(),current){ dialog,index ->
                    current=index
                    choice.text=options[choices[index]]+"  ›"
                    change(choices[index])
                    show()
                    dialog.dismiss()
                }.show()
            }
        }
        select("Rang rejimi",mapOf("" to "Ilovadek","light" to "Yorug‘","dark" to "Qorong‘i"),s.theme){s=s.copy(theme=it)}
        row().addView(Switch(this).apply {
            text="Shaffof fon"
            textSize=16f
            setTextColor(ink)
            isChecked=s.translucent
            setOnCheckedChangeListener { _, checked -> s=s.copy(translucent=checked);show() }
        },-1,-2)
        val levels=(StudyCards.items(this,g).map { it.level } + s.level).filter { it.isNotBlank() }
        val groups=(levels+levels.map { it.substringBefore('.') }).distinct().sorted()
        select("Til darajasi",mapOf("" to "Barchasi")+groups.associateWith { it },s.level){s=s.copy(level=it)}
        select("Qiyinlik",mapOf("" to "Barchasi","oson" to "Oson","o'rta" to "O‘rta","qiyin" to "Qiyin"),s.difficulty){s=s.copy(difficulty=it)}
        if (g == Game.daily) {
            row().addView(Switch(this).apply {
                text="Tarjimani ko‘rsatish"
                textSize=16f
                setTextColor(ink)
                isChecked=s.translation
                setOnCheckedChangeListener { _,checked -> s=s.copy(translation=checked);show() }
            },-1,-2)
        }
        if (g == Game.flashcards) {
            row().addView(Switch(this).apply {
                text="Avval o‘zbekcha tomon"
                textSize=16f
                setTextColor(ink)
                isChecked=s.reverse
                setOnCheckedChangeListener { _,checked -> s=s.copy(reverse=checked);show() }
            },-1,-2)
        }
        space()
        page.addView(label("Saqlash",16,slate).apply {
            gravity=Gravity.CENTER
            background=surface(amber)
            setOnClickListener {
                StudyCards.save(this@WidgetSettings,id,s)
                val cardChanged = s.level != original.level || s.difficulty != original.difficulty ||
                    s.reverse != original.reverse || s.translation != original.translation
                StudyCards.update(this@WidgetSettings,g,id,if(cardChanged) "reset" else "")
                setResult(RESULT_OK,reply)
                finish()
            }
        },-1,dp(50))
    }
}
