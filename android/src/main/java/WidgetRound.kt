package uz.deutschb1.mobile

import java.time.LocalDate
import kotlin.random.Random

internal data class Entry(val id: String, val de: String, val uz: String, val article: String,
                          val level: String, val difficulty: String, val due: String) {
    val full get() = if (article.isEmpty()) de else "$article $de"
}

internal data class Round(val question: String, val solution: String, val options: List<String> = emptyList(),
                          val answer: String = "")

internal fun eligible(items: List<Entry>, mode: String, level: String, difficulty: String, today: LocalDate) =
    items.filter {
        (level.isEmpty() || it.level.equals(level, true) || it.level.startsWith("$level.", true)) &&
        (difficulty.isEmpty() || it.difficulty == difficulty) &&
        (mode != "articles" || it.article.isNotEmpty()) &&
        (mode != "srs" || it.due <= today.toString())
    }

// Keep a word on screen through restarts, sync and resize. Advance one entry on the next day.
internal fun pick(items: List<Entry>, id: String, day: LocalDate, advance: Boolean): Entry? {
    if (items.isEmpty()) return null
    val pos = items.indexOfFirst { it.id == id }
    val index = if (pos < 0) Math.floorMod(day.toEpochDay(), items.size.toLong()).toInt()
        else if (advance) (pos + 1) % items.size else pos
    return items[index]
}

internal fun round(mode: String, e: Entry, items: List<Entry>): Round {
    val rng = Random(e.id.hashCode())
    val both = e.full + " · " + e.uz
    fun choose(question: String, answer: String, others: List<String>, n: Int = 1): Round {
        val choices = others.distinct().filter { !it.equals(answer,true) }.shuffled(rng).take(n)
        return if (choices.isEmpty()) Round(question,both)
        else Round(question,both,(choices + answer).shuffled(rng),answer)
    }
    return when (mode) {
        "articles" -> Round(e.de,both,listOf("der","die","das"),e.article)
        "spell" -> {
            val i = e.de.indices.filter { e.de[it].isLetter() }.randomOrNull(rng)
            if (i == null) Round(e.uz,e.full) else {
                val ch = e.de[i]
                val letters = if (ch.lowercaseChar() in "aeiouäöü") "aeiouäöü" else "bcdfghjklmnpqrstvwxyzß"
                choose(e.de.replaceRange(i,i+1,"_") + " · " + e.uz, ch.toString(),
                    letters.map { if (ch.isUpperCase()) it.uppercase() else it.toString() },2)
            }
        }
        "builder" -> {
            val words = e.de.split(" ")
            val i = if (words.size > 2) rng.nextInt(1, words.lastIndex) else 0
            val question = words.mapIndexed { j,w -> if (j == i) "___" else w }.joinToString(" ")
            choose(question,words[i],words.filter { it.lastOrNull()?.isLetter() == true })
        }
        "quiz","match" -> {
            val reverse = mode == "match"
            fun prompt(w: Entry) = if (reverse) w.uz else w.full
            fun value(w: Entry) = if (reverse) w.full else w.uz
            val valid = items.filter { prompt(it).equals(prompt(e),true) }.map { value(it).lowercase() }.toSet()
            choose(prompt(e),value(e),items.map(::value).filter { it.lowercase() !in valid })
        }
        else -> Round(e.full,both)
    }
}
