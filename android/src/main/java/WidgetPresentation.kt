package uz.deutschb1.mobile

/** Visual and behavioral text for one native widget, independent of launcher state. */
internal enum class WidgetDesign(val symbol: String, val title: String, val instruction: String,
                                 val dayAccent: Long, val nightAccent: Long) {
    DAILY("DE","Kun so‘zi","Nemischa · o‘zbekcha",0xff92400e,0xfffde68a),
    FLASH("↕","Fleshkartalar","Avval javobni eslang",0xff075985,0xff7dd3fc),
    ARTICLE("A","Artikllar","der, die yoki das?",0xff9f1239,0xfffecdd3),
    MATCH("⇄","Juftlik","Nemischa juftini toping",0xff155e75,0xffa5f3fc),
    SPELL("Ä","Yozish","Tushgan harfni tanlang",0xff6b21a8,0xffe9d5ff),
    QUIZ("?","Tezkor test","O‘zbekcha tarjimani tanlang",0xff3730a3,0xffc7d2fe),
    SRS("↻","SRS takrorlash","Navbati kelgan kartalar",0xff065f46,0xffa7f3d0),
    BUILDER("…","Gap konstruktori","Bo‘sh joyga mos so‘zni tanlang",0xff9a3412,0xfffed7aa);

    fun accent(night: Boolean): Int = (if (night) nightAccent else dayAccent).toInt()

    fun feedback(result: String, r: Round, word: Entry) = when (result) {
        "✓" -> "To‘g‘ri · " + r.solution
        "✕" -> "Javob: " + (r.answer.ifEmpty { word.full }) + " · " + word.uz
        "show" -> r.solution
        else -> r.clue
    }
}

internal fun visibleChoices(r: Round, limit: Int): List<String> {
    if (r.options.size <= limit) return r.options
    if (limit < 2 || r.answer !in r.options) return emptyList()
    val alternatives = r.options.filter { it != r.answer }.take(limit - 1)
    return r.options.filter { it == r.answer || it in alternatives }
}

internal data class WidgetScore(val correct: Int = 0, val answered: Int = 0) {
    fun answer(ok: Boolean) = WidgetScore(correct + if (ok) 1 else 0, answered + 1)
}
